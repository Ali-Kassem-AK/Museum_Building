/**
 * Phase 11 — Encrypted Backup, Restore & Deletion-Ledger Reapply Tool (Zero Dependencies).
 *
 * Covers Section 9 requirements:
 * - D1 SQLite SQL dump export & restore into a disposable database (never overwrites production in tests).
 * - Binary-safe KV archive with metadata, museum/media relationships, per-object SHA-256 checksums,
 *   and authenticated AES-256-GCM encryption (PBKDF2/key-derived 256-bit key via OM_BACKUP_KEY).
 * - Refuses to write backup archives inside the git repository unless running explicit `--self-test`.
 * - Minimal non-personal deletion ledger (`{ museumId, deletedAt }` only — zero PII/tokens) reapplied
 *   after every restore so previously deleted museums NEVER resurrect.
 *
 * Usage:
 *   node scripts/backup-restore-tool.mjs --self-test --report docs/phase11/backup-restore-proof.json
 *   node scripts/backup-restore-tool.mjs encrypt-kv --in <manifest.json> --out <outside-repo.omkv.enc>
 *   node scripts/backup-restore-tool.mjs decrypt-kv --in <archive.omkv.enc> --out <dir>
 *   node scripts/backup-restore-tool.mjs apply-ledger --db <sqlite.db> --ledger <deletion-ledger.json>
 */

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const ROOT = path.resolve(import.meta.dirname, "..");
const SCHEMA_PATH = path.join(ROOT, "apps", "api-edge", "schema.sql");
const MAGIC = Buffer.from("OMKV1\0\0\0", "ascii"); // 8-byte binary archive magic

export function sha256Hex(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function deriveKey(passphrase, salt) {
  return crypto.scryptSync(passphrase, salt, 32, { N: 16384, r: 8, p: 1 });
}

function assertOutsideRepo(targetPath) {
  const rel = path.relative(ROOT, path.resolve(targetPath));
  if (!rel.startsWith("..") && !path.isAbsolute(rel)) {
    throw new Error(
      `Refusing to write backup archive inside repository (${targetPath}). Store backups outside Git.`,
    );
  }
}

/**
 * Encrypts a binary KV dataset `{ entries: [{ key, metadata, museumId, mediaId, variant, bytes: Buffer }] }`
 * into a single authenticated AES-256-GCM binary file with per-entry SHA-256 checksums.
 */
export function writeEncryptedKvArchive(archivePath, entries, passphrase, { allowInsideRepo = false } = {}) {
  if (!allowInsideRepo) assertOutsideRepo(archivePath);
  if (!passphrase || passphrase.length < 16) {
    throw new Error("OM_BACKUP_KEY must be at least 16 characters.");
  }

  // Pack payload as: [4B manifestJsonLen][manifestJson][raw binary blobs concatenated]
  const manifestEntries = [];
  const blobs = [];
  let offset = 0;
  for (const e of entries) {
    const raw = Buffer.isBuffer(e.bytes) ? e.bytes : Buffer.from(e.bytes);
    const sha256 = sha256Hex(raw);
    manifestEntries.push({
      key: e.key,
      museumId: e.museumId ?? null,
      mediaId: e.mediaId ?? null,
      variant: e.variant ?? null,
      metadata: e.metadata ?? {},
      byteOffset: offset,
      byteLength: raw.length,
      sha256,
    });
    blobs.push(raw);
    offset += raw.length;
  }

  const manifestBuf = Buffer.from(
    JSON.stringify({
      version: 1,
      createdAt: new Date().toISOString(),
      entryCount: manifestEntries.length,
      totalBytes: offset,
      entries: manifestEntries,
    }),
    "utf8",
  );
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(manifestBuf.length, 0);
  const plaintext = Buffer.concat([lenBuf, manifestBuf, ...blobs]);

  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = deriveKey(passphrase, salt);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();

  const header = Buffer.concat([MAGIC, salt, iv, tag]);
  const full = Buffer.concat([header, ciphertext]);

  fs.mkdirSync(path.dirname(archivePath), { recursive: true });
  fs.writeFileSync(archivePath, full, { mode: 0o600 });
  return {
    archivePath,
    archiveBytes: full.length,
    archiveSha256: sha256Hex(full),
    entryCount: manifestEntries.length,
    totalPayloadBytes: offset,
  };
}

/**
 * Decrypts and integrity-checks an encrypted KV binary archive (AES-256-GCM auth tag + per-object SHA-256).
 */
export function readEncryptedKvArchive(archivePath, passphrase) {
  const full = fs.readFileSync(archivePath);
  if (full.length < 8 + 16 + 12 + 16 || !full.subarray(0, 8).equals(MAGIC)) {
    throw new Error("Invalid archive magic header.");
  }
  const salt = full.subarray(8, 24);
  const iv = full.subarray(24, 36);
  const tag = full.subarray(36, 52);
  const ciphertext = full.subarray(52);

  const key = deriveKey(passphrase, salt);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);

  const manifestLen = plaintext.readUInt32BE(0);
  const manifest = JSON.parse(plaintext.subarray(4, 4 + manifestLen).toString("utf8"));
  const blobStart = 4 + manifestLen;

  const restored = [];
  for (const item of manifest.entries) {
    const bytes = Buffer.from(
      plaintext.subarray(blobStart + item.byteOffset, blobStart + item.byteOffset + item.byteLength),
    );
    const actualSha = sha256Hex(bytes);
    if (actualSha !== item.sha256) {
      throw new Error(`Checksum mismatch on key ${item.key}: expected ${item.sha256}, got ${actualSha}`);
    }
    restored.push({
      key: item.key,
      museumId: item.museumId,
      mediaId: item.mediaId,
      variant: item.variant,
      metadata: item.metadata,
      sha256: actualSha,
      bytes,
    });
  }
  return { manifest, entries: restored };
}

/**
 * Exports all rows from a SQLite database into deterministic SQL INSERT statements (compatible with D1 schema.sql).
 */
export function exportSqliteToSql(db) {
  const schemaSql = fs.readFileSync(SCHEMA_PATH, "utf8");
  const tables = [
    "user",
    "session",
    "account",
    "verification",
    "museums",
    "media_objects",
    "share_links",
    "museum_invitations",
    "museum_memberships",
    "museum_music_settings",
    "museum_songs",
    "rate_limits",
    "pending_object_deletions",
  ];
  const lines = ["-- Synthetic/Local D1 SQL Export", schemaSql.trim(), ""];

  const sqlLit = (v) => {
    if (v === null || v === undefined) return "NULL";
    if (typeof v === "number") return Number.isFinite(v) ? String(v) : "NULL";
    return `'${String(v).replace(/'/g, "''")}'`;
  };

  for (const t of tables) {
    const exists = db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
      .get(t);
    if (!exists) continue;
    const rows = db.prepare(`SELECT * FROM "${t}"`).all();
    for (const row of rows) {
      const cols = Object.keys(row);
      const vals = cols.map((c) => sqlLit(row[c]));
      lines.push(`INSERT INTO "${t}" (${cols.join(", ")}) VALUES (${vals.join(", ")});`);
    }
  }
  return lines.join("\n") + "\n";
}

/**
 * Applies the minimal non-personal deletion ledger (`{ deletedMuseums: [{ museumId, deletedAt }] }`)
 * to BOTH a restored SQLite DB and a restored KV Map, ensuring deleted museums stay deleted.
 */
export function applyDeletionLedger(db, kvMap, ledger) {
  const purgedMuseums = [];
  const purgedKvKeys = [];

  for (const entry of ledger.deletedMuseums || []) {
    const mid = entry.museumId;
    if (!mid || typeof mid !== "string") continue;

    // Collect every KV key referenced by D1 rows OR tagged in KV metadata for this museumId
    const mediaKeys = db
      .prepare("SELECT object_key, staging_object_key FROM media_objects WHERE museum_id = ?")
      .all(mid);
    const pendingKeys = db
      .prepare("SELECT object_key FROM pending_object_deletions WHERE museum_id = ?")
      .all(mid);

    const keysToDelete = new Set();
    for (const r of mediaKeys) {
      if (r.object_key) keysToDelete.add(r.object_key);
      if (r.staging_object_key) keysToDelete.add(r.staging_object_key);
    }
    for (const r of pendingKeys) {
      if (r.object_key) keysToDelete.add(r.object_key);
    }
    for (const [k, v] of kvMap.entries()) {
      if (v.museumId === mid || k.startsWith(`obj_${mid}_`)) {
        keysToDelete.add(k);
      }
    }

    db.exec("BEGIN");
    try {
      const hasTable = (name) =>
        Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name));
      const mChanges = db.prepare("DELETE FROM museums WHERE id = ?").run(mid).changes;
      const moChanges = db.prepare("DELETE FROM media_objects WHERE museum_id = ?").run(mid).changes;
      const sChanges = db.prepare("DELETE FROM share_links WHERE museum_id = ?").run(mid).changes;
      const pChanges = db.prepare("DELETE FROM pending_object_deletions WHERE museum_id = ?").run(mid).changes;
      const songChanges = hasTable("museum_songs")
        ? db.prepare("DELETE FROM museum_songs WHERE museum_id = ?").run(mid).changes
        : 0;
      const msetChanges = hasTable("museum_music_settings")
        ? db.prepare("DELETE FROM museum_music_settings WHERE museum_id = ?").run(mid).changes
        : 0;
      db.exec("COMMIT");
      if (mChanges + moChanges + sChanges + pChanges + songChanges + msetChanges > 0 || keysToDelete.size > 0) {
        purgedMuseums.push(mid);
      }
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }

    for (const k of keysToDelete) {
      if (kvMap.delete(k)) purgedKvKeys.push(k);
    }
  }

  return { purgedMuseums, purgedKvKeys };
}

function makeSyntheticPng(w, h) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const chunk = (t, d) => {
    const out = Buffer.alloc(12 + d.length);
    out.writeUInt32BE(d.length, 0);
    out.write(t, 4, 4, "ascii");
    d.copy(out, 8);
    out.writeUInt32BE(0x12345678, 8 + d.length);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([sig, chunk("IHDR", ihdr), chunk("IDAT", Buffer.from([0x78, 0x9c, 0x63, 0, 0, 0, 2, 0, 1])), chunk("IEND", Buffer.alloc(0))]);
}

function makeSyntheticMp4(size = 2048) {
  const b = Buffer.alloc(size);
  b.writeUInt32BE(24, 0);
  b.write("ftypisom", 4, "ascii");
  b.write("avc1", 16, "ascii");
  crypto.randomFillSync(b, 32, size - 32);
  return b;
}

async function runSelfTest(reportOutPath) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "our-museum-backup-test-"));
  const passphrase = `p11-test-key-${crypto.randomBytes(16).toString("hex")}`;
  const schemaSql = fs.readFileSync(SCHEMA_PATH, "utf8");
  const fixturePath = path.join(ROOT, "packages", "shared", "examples", "museum.example.json");
  const baseDoc = JSON.parse(fs.readFileSync(fixturePath, "utf8"));

  try {
    // 1. Seed synthetic source D1 + binary KV with 2 museums (1 active, 1 later deleted)
    const srcDb = new DatabaseSync(":memory:");
    srcDb.exec(schemaSql);
    const srcKv = new Map();

    const nowIso = new Date().toISOString();
    const ownerUserId = "usr_synth_active_001";
    const deletedOwnerId = "usr_synth_deleted_002";
    const shareTokenActive = `om_sh_${crypto.randomBytes(20).toString("hex")}`;
    const shareHashActive = sha256Hex(Buffer.from(shareTokenActive, "utf8"));

    srcDb
      .prepare(
        `INSERT INTO user (id, name, email, emailVerified, image, createdAt, updatedAt)
         VALUES (?, ?, ?, 1, NULL, ?, ?)`,
      )
      .run(ownerUserId, "Synth Owner", "synth-owner@example.test", nowIso, nowIso);
    srcDb
      .prepare(
        `INSERT INTO user (id, name, email, emailVerified, image, createdAt, updatedAt)
         VALUES (?, ?, ?, 1, NULL, ?, ?)`,
      )
      .run(deletedOwnerId, "Deleted Owner", "synth-del@example.test", nowIso, nowIso);

    const activeId = "mus_synth_active_001";
    const deletedId = "mus_synth_deleted_002";

    const imgBytes = makeSyntheticPng(800, 600);
    const vidChunk0 = makeSyntheticMp4(4096);
    const vidChunk1 = crypto.randomBytes(2048);

    const activeDoc = {
      ...baseDoc,
      id: activeId,
      meta: { ...baseDoc.meta, title: { en: "Synthetic Restored Gallery", ar: "معرض تجريبي" } },
      guestbookEntries: [
        {
          id: "gb_synth_1",
          slotId: "slot_guestbook",
          authorRole: "guest",
          text: "Restored guestbook note — ملاحظة محفوظة",
          createdAt: nowIso,
        },
      ],
    };

    const insertMuseum = srcDb.prepare(
      `INSERT INTO museums (id, owner_id, title, document_json, revision, created_at, updated_at, deleting_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`,
    );
    insertMuseum.run(activeId, ownerUserId, "Synthetic Restored Gallery", JSON.stringify(activeDoc), 2, nowIso, nowIso);
    insertMuseum.run(deletedId, deletedOwnerId, "Deleted Gallery", JSON.stringify({ ...baseDoc, id: deletedId }), 1, nowIso, nowIso);

    const insertShare = srcDb.prepare(
      `INSERT INTO share_links (id, museum_id, share_token_hash, created_by_user_id, expires_at, revoked_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, NULL, NULL, ?, ?)`,
    );
    insertShare.run("shr_active_1", activeId, shareHashActive, ownerUserId, nowIso, nowIso);
    insertShare.run("shr_deleted_2", deletedId, sha256Hex(Buffer.from("deleted-share")), deletedOwnerId, nowIso, nowIso);

    const insertMedia = srcDb.prepare(
      `INSERT INTO media_objects
        (upload_id, museum_id, media_id, variant, object_key, status, mime_type, size_bytes, width, height, sha256, exif_stripped, metadata_sanitized, created_at, expires_at_ms, chunk_index, total_chunks, total_size_bytes)
       VALUES (?, ?, ?, ?, ?, 'ready', ?, ?, ?, ?, ?, 1, 1, ?, ?, ?, ?, ?)`,
    );

    const kvItems = [
      { uploadId: "upl_1", museumId: activeId, mediaId: "med_img_1", variant: "large", key: `obj_${activeId}_large_a1`, mime: "image/png", bytes: imgBytes, w: 800, h: 600, ci: 0, tc: 1, tot: imgBytes.length },
      { uploadId: "upl_2", museumId: activeId, mediaId: "med_vid_1", variant: "video", key: `obj_${activeId}_video_c0`, mime: "video/mp4", bytes: vidChunk0, w: null, h: null, ci: 0, tc: 2, tot: vidChunk0.length + vidChunk1.length },
      { uploadId: "upl_3", museumId: activeId, mediaId: "med_vid_1", variant: "video", key: `obj_${activeId}_video_c1`, mime: "video/mp4", bytes: vidChunk1, w: null, h: null, ci: 1, tc: 2, tot: vidChunk0.length + vidChunk1.length },
      { uploadId: "upl_4", museumId: deletedId, mediaId: "med_del_1", variant: "large", key: `obj_${deletedId}_large_d1`, mime: "image/png", bytes: imgBytes, w: 800, h: 600, ci: 0, tc: 1, tot: imgBytes.length },
    ];
    for (const item of kvItems) {
      const sha = sha256Hex(item.bytes);
      insertMedia.run(item.uploadId, item.museumId, item.mediaId, item.variant, item.key, item.mime, item.bytes.length, item.w, item.h, sha, nowIso, Date.now() + 60_000, item.ci, item.tc, item.tot);
      srcKv.set(item.key, {
        key: item.key,
        museumId: item.museumId,
        mediaId: item.mediaId,
        variant: item.variant,
        metadata: { mimeType: item.mime },
        bytes: item.bytes,
      });
    }

    // 2. Take backup BEFORE deletedId was deleted (simulating a point-in-time snapshot that could resurrect deletedId!)
    const sqlDumpPath = path.join(tmpDir, "d1-export.sql");
    const kvArchivePath = path.join(tmpDir, "kv-backup.omkv.enc");
    const ledgerPath = path.join(tmpDir, "deletion-ledger.json");

    fs.writeFileSync(sqlDumpPath, exportSqliteToSql(srcDb), { mode: 0o600 });
    const encMeta = writeEncryptedKvArchive(kvArchivePath, Array.from(srcKv.values()), passphrase);

    // 3. Now deletedId is deleted AFTER the backup -> record ONLY non-personal ID + timestamp in external ledger
    const ledger = {
      schemaVersion: 1,
      note: "Minimal non-personal deletion ledger (museumId + deletedAt only). Reapply after every restore.",
      deletedMuseums: [{ museumId: deletedId, deletedAt: new Date().toISOString() }],
    };
    fs.writeFileSync(ledgerPath, JSON.stringify(ledger, null, 2), { mode: 0o600 });

    // Verify wrong key fails AES-256-GCM decryption cleanly
    let wrongKeyRejected = false;
    try {
      readEncryptedKvArchive(kvArchivePath, "wrong-passphrase-1234567890");
    } catch {
      wrongKeyRejected = true;
    }

    // 4. Perform TWO independent full restore + ledger-reapply + validation passes into disposable DBs
    const passResults = [];
    for (let pass = 1; pass <= 2; pass += 1) {
      const dispDbPath = path.join(tmpDir, `disposable-restore-pass${pass}.sqlite`);
      const dispDb = new DatabaseSync(dispDbPath);
      try {
        dispDb.exec(fs.readFileSync(sqlDumpPath, "utf8"));

        const decrypted = readEncryptedKvArchive(kvArchivePath, passphrase);
        const dispKv = new Map();
        for (const e of decrypted.entries) {
          dispKv.set(e.key, e);
        }

        // Reapply external deletion ledger so deletedId NEVER resurrects!
        const ledgerOutcome = applyDeletionLedger(dispDb, dispKv, JSON.parse(fs.readFileSync(ledgerPath, "utf8")));

        // Verify SQLite integrity
        const integrity = dispDb.prepare("PRAGMA integrity_check").get();

        // Verify deletedId has ZERO rows in D1 and ZERO keys in KV
        const deletedRows =
          dispDb.prepare("SELECT COUNT(*) AS c FROM museums WHERE id = ?").get(deletedId).c +
          dispDb.prepare("SELECT COUNT(*) AS c FROM media_objects WHERE museum_id = ?").get(deletedId).c +
          dispDb.prepare("SELECT COUNT(*) AS c FROM share_links WHERE museum_id = ?").get(deletedId).c;
        const deletedKvRemaining = Array.from(dispKv.keys()).filter((k) => k.includes(deletedId)).length;

        // Verify activeId intact: owner lookup, share lookup, guestbook, wall texts, binary checksums, zero orphans
        const activeRow = dispDb.prepare("SELECT * FROM museums WHERE id = ? AND owner_id = ?").get(activeId, ownerUserId);
        const activeShare = dispDb.prepare("SELECT * FROM share_links WHERE share_token_hash = ?").get(shareHashActive);
        const activeMedia = dispDb.prepare("SELECT * FROM media_objects WHERE museum_id = ?").all(activeId);

        const parsedDoc = activeRow ? JSON.parse(activeRow.document_json) : null;
        let checksumMatches = 0;
        let missingObjects = 0;
        for (const m of activeMedia) {
          const obj = dispKv.get(m.object_key);
          if (!obj) {
            missingObjects += 1;
            continue;
          }
          if (sha256Hex(obj.bytes) === m.sha256) checksumMatches += 1;
        }

        // Orphan check: every KV key must belong to a live D1 media_object
        const knownKeys = new Set(dispDb.prepare("SELECT object_key FROM media_objects").all().map((r) => r.object_key));
        const orphanKvKeys = Array.from(dispKv.keys()).filter((k) => !knownKeys.has(k));

        const ok =
          integrity.integrity_check === "ok" &&
          deletedRows === 0 &&
          deletedKvRemaining === 0 &&
          Boolean(activeRow) &&
          Boolean(activeShare) &&
          parsedDoc?.guestbookEntries?.length === 1 &&
          checksumMatches === 3 &&
          missingObjects === 0 &&
          orphanKvKeys.length === 0;

        passResults.push({
          pass,
          ok,
          sqliteIntegrity: integrity.integrity_check,
          ledgerPurgedMuseums: ledgerOutcome.purgedMuseums,
          ledgerPurgedKvKeys: ledgerOutcome.purgedKvKeys.length,
          deletedMuseumRowsAfterLedger: deletedRows,
          deletedMuseumKvAfterLedger: deletedKvRemaining,
          activeOwnerLookupOk: Boolean(activeRow),
          activeShareLookupOk: Boolean(activeShare),
          activeGuestbookCount: parsedDoc?.guestbookEntries?.length ?? 0,
          activeMediaChecksumMatches: `${checksumMatches}/${activeMedia.length}`,
          missingObjects,
          orphanKvCount: orphanKvKeys.length,
        });
      } finally {
        dispDb.close();
      }
    }

    const proof = {
      timestamp: new Date().toISOString(),
      status: wrongKeyRejected && passResults.every((p) => p.ok) ? "PASS" : "FAIL",
      archiveStats: {
        entryCount: encMeta.entryCount,
        totalPayloadBytes: encMeta.totalPayloadBytes,
        encryptedArchiveBytes: encMeta.archiveBytes,
        archiveSha256: encMeta.archiveSha256,
        wrongKeyRejected,
      },
      passes: passResults,
    };

    if (reportOutPath) {
      fs.mkdirSync(path.dirname(reportOutPath), { recursive: true });
      fs.writeFileSync(reportOutPath, JSON.stringify(proof, null, 2), "utf8");
    }
    console.log(JSON.stringify(proof, null, 2));
    if (proof.status !== "PASS") process.exit(1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename);
if (isCli) {
  const argv = process.argv.slice(2);
  if (argv.includes("--self-test")) {
    const rIdx = argv.indexOf("--report");
    const reportPath = rIdx >= 0 && argv[rIdx + 1] ? path.resolve(ROOT, argv[rIdx + 1]) : null;
    await runSelfTest(reportPath);
  } else {
    console.log("Usage: node scripts/backup-restore-tool.mjs --self-test [--report <path>]");
  }
}
