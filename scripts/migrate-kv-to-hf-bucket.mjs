#!/usr/bin/env node
/**
 * Safe, Checksum-Verified KV -> Hugging Face Storage Bucket Migration Tool.
 *
 * Strict safety invariants:
 * 1. NEVER deletes or overwrites legacy Cloudflare KV objects (preserves instant rollback!).
 * 2. Computes SHA-256 before upload AND verifies byte-for-byte integrity on the HF bucket
 *    before marking a `media_objects` row as `storage_provider = 'hf-bucket'`.
 * 3. Preserves museum IDs, media IDs, object keys, layouts, artwork positions, captions,
 *    frame styles, themes, and invitation share tokens verbatim.
 * 4. Creates a timestamped D1 SQL backup OUTSIDE the Git repository before `--execute`.
 * 5. Never logs secrets, tokens, signed URLs, or personal media contents.
 *
 * Modes:
 *   node scripts/migrate-kv-to-hf-bucket.mjs --self-test
 *   node scripts/migrate-kv-to-hf-bucket.mjs --inventory [--remote]
 *   node scripts/migrate-kv-to-hf-bucket.mjs --dry-run [--remote]
 *   node scripts/migrate-kv-to-hf-bucket.mjs --execute --remote --namespace AliiiS --bucket our-museum-media
 */

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";

const REPO_ROOT = resolve(import.meta.dirname, "..");
const API_EDGE_DIR = join(REPO_ROOT, "apps", "api-edge");
const SCHEMA_PATH = join(API_EDGE_DIR, "schema.sql");
const DEFAULT_BACKUP_DIR = join(homedir(), ".our-museum-backups");

function sha256Hex(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function parseArgs(argv) {
  const args = {
    mode: "inventory",
    remote: false,
    namespace: process.env.HF_BUCKET_NAMESPACE || "AliiiS",
    bucket: process.env.HF_BUCKET_NAME || "our-museum-media",
    kvNamespaceId: "e2cfcc31530f4c6991aab3305c91c7c8",
    d1Database: "our-museum-db",
    backupDir: DEFAULT_BACKUP_DIR,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--self-test") args.mode = "self-test";
    else if (a === "--inventory") args.mode = "inventory";
    else if (a === "--dry-run") args.mode = "dry-run";
    else if (a === "--execute") args.mode = "execute";
    else if (a === "--remote") args.remote = true;
    else if (a === "--namespace" && argv[i + 1]) args.namespace = argv[++i];
    else if (a === "--bucket" && argv[i + 1]) args.bucket = argv[++i];
    else if (a === "--backup-dir" && argv[i + 1]) args.backupDir = argv[++i];
  }
  return args;
}

/**
 * Pure core migration engine (reused identically by `--self-test` and `--execute`).
 * Guarantees:
 * - Source KV entries are NEVER deleted or mutated.
 * - Target HF object is read back and SHA-256 verified against source bytes before
 *   updating `storage_provider = 'hf-bucket'`.
 * - Idempotent: objects already migrated with matching size + SHA-256 are skipped cleanly.
 */
export async function runMigrationPlan({
  listMediaRows,
  readKvObject,
  writeHfObject,
  readHfObject,
  markMigrated,
  dryRun = false,
}) {
  const rows = await listMediaRows();
  const report = {
    totalRows: rows.length,
    eligibleKvRows: 0,
    alreadyOnHfRows: 0,
    migratedRows: 0,
    verifiedBytes: 0,
    skippedRows: 0,
    failedRows: [],
    dryRun,
  };

  for (const row of rows) {
    if (row.status !== "ready") {
      report.skippedRows += 1;
      continue;
    }
    if (row.storageProvider === "hf-bucket") {
      report.alreadyOnHfRows += 1;
      continue;
    }
    report.eligibleKvRows += 1;

    const source = await readKvObject(row.objectKey);
    if (!source) {
      report.failedRows.push({
        uploadId: row.uploadId,
        objectKey: row.objectKey,
        reason: "SOURCE_KV_MISSING",
      });
      continue;
    }

    const sourceSha = sha256Hex(source.bytes);
    if (source.bytes.byteLength !== row.sizeBytes) {
      report.failedRows.push({
        uploadId: row.uploadId,
        objectKey: row.objectKey,
        reason: `SIZE_MISMATCH_DB_${row.sizeBytes}_KV_${source.bytes.byteLength}`,
      });
      continue;
    }

    if (dryRun) {
      report.verifiedBytes += source.bytes.byteLength;
      continue;
    }

    // Copy to HF bucket (source KV remains untouched for rollback!)
    await writeHfObject(row.objectKey, source.bytes, row.mimeType || source.mimeType);

    // Read back from HF bucket and verify exact byte length + SHA-256
    const copied = await readHfObject(row.objectKey);
    if (!copied) {
      report.failedRows.push({
        uploadId: row.uploadId,
        objectKey: row.objectKey,
        reason: "HF_READBACK_MISSING",
      });
      continue;
    }
    const copiedSha = sha256Hex(copied.bytes);
    if (copiedSha !== sourceSha || copied.bytes.byteLength !== source.bytes.byteLength) {
      report.failedRows.push({
        uploadId: row.uploadId,
        objectKey: row.objectKey,
        reason: "HF_CHECKSUM_MISMATCH",
      });
      continue;
    }

    await markMigrated(row.uploadId, "hf-bucket");
    report.migratedRows += 1;
    report.verifiedBytes += source.bytes.byteLength;
  }

  return report;
}

/**
 * Deterministic `--self-test` proving end-to-end migration + checksum verification +
 * zero KV deletion + instant rollback safety on an in-memory SQLite D1 copy of `schema.sql`.
 */
async function runSelfTest() {
  const schemaSql = readFileSync(SCHEMA_PATH, "utf8");
  const db = new DatabaseSync(":memory:");
  db.exec(schemaSql);

  const now = "2026-12-31T00:00:00.000Z";
  db.prepare(
    `INSERT INTO museums (id, owner_token_hash, document_json, revision, created_at, updated_at)
     VALUES (?, ?, ?, 1, ?, ?)`,
  ).run("mus_mig_1", "hash_owner", "{}", now, now);

  const kvStore = new Map();
  const hfStore = new Map();

  const sampleItems = [
    {
      uploadId: "upl_thumb_1",
      mediaId: "med_1",
      variant: "thumb",
      objectKey: "mus_mig_1/med_1/thumb/upl_thumb_1",
      mimeType: "image/jpeg",
      bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xd9, 1, 2, 3, 4]),
    },
    {
      uploadId: "upl_large_1",
      mediaId: "med_1",
      variant: "large",
      objectKey: "mus_mig_1/med_1/large/upl_large_1",
      mimeType: "image/jpeg",
      bytes: new Uint8Array([0xff, 0xd8, 10, 20, 30, 40, 50, 60, 0xff, 0xd9]),
    },
    {
      uploadId: "upl_master_1",
      mediaId: "med_1",
      variant: "master",
      objectKey: "mus_mig_1/med_1/master/upl_master_1",
      mimeType: "image/png",
      bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 99, 100, 101, 102]),
    },
    {
      uploadId: "upl_video_1",
      mediaId: "med_2",
      variant: "video",
      objectKey: "mus_mig_1/med_2/video/upl_video_1",
      mimeType: "video/mp4",
      bytes: new Uint8Array(64).fill(0x42),
    },
  ];

  for (const item of sampleItems) {
    kvStore.set(item.objectKey, { bytes: new Uint8Array(item.bytes), mimeType: item.mimeType });
    db.prepare(
      `INSERT INTO media_objects
        (upload_id, museum_id, media_id, variant, object_key, mime_type, size_bytes, status, created_at, expires_at_ms, storage_provider)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'ready', ?, 0, 'kv')`,
    ).run(
      item.uploadId,
      "mus_mig_1",
      item.mediaId,
      item.variant,
      item.objectKey,
      item.mimeType,
      item.bytes.byteLength,
      now,
    );
  }

  const listRows = () =>
    db
      .prepare(
        `SELECT upload_id AS uploadId, museum_id AS museumId, media_id AS mediaId, variant,
                object_key AS objectKey, mime_type AS mimeType, size_bytes AS sizeBytes,
                status, storage_provider AS storageProvider
         FROM media_objects ORDER BY created_at ASC`,
      )
      .all();

  const adapter = {
    listMediaRows: async () => listRows(),
    readKvObject: async (k) => kvStore.get(k) ?? null,
    writeHfObject: async (k, bytes, mimeType) => {
      hfStore.set(k, { bytes: new Uint8Array(bytes), mimeType });
    },
    readHfObject: async (k) => hfStore.get(k) ?? null,
    markMigrated: async (uploadId, provider) => {
      db.prepare(`UPDATE media_objects SET storage_provider = ? WHERE upload_id = ?`).run(
        provider,
        uploadId,
      );
    },
  };

  // 1) Dry-run checks integrity without mutating HF or D1
  const dry = await runMigrationPlan({ ...adapter, dryRun: true });
  if (dry.eligibleKvRows !== 4 || dry.migratedRows !== 0 || hfStore.size !== 0) {
    throw new Error(`Dry-run invariant failed: ${JSON.stringify(dry)}`);
  }

  // 2) Execute migrates all 4 objects with SHA-256 verification
  const exec = await runMigrationPlan({ ...adapter, dryRun: false });
  if (exec.migratedRows !== 4 || exec.failedRows.length !== 0) {
    throw new Error(`Execute failed: ${JSON.stringify(exec)}`);
  }

  // 3) Verify legacy KV objects were NEVER deleted (rollback preserved!)
  if (kvStore.size !== 4 || hfStore.size !== 4) {
    throw new Error(`Rollback invariant failed: kv=${kvStore.size}, hf=${hfStore.size}`);
  }

  // 4) Idempotency: re-running skips already-migrated rows
  const rerun = await runMigrationPlan({ ...adapter, dryRun: false });
  if (rerun.alreadyOnHfRows !== 4 || rerun.migratedRows !== 0) {
    throw new Error(`Idempotency failed: ${JSON.stringify(rerun)}`);
  }

  // 5) Checksum mismatch guard: corrupt write must NOT mark row as migrated
  db.prepare(
    `INSERT INTO media_objects
      (upload_id, museum_id, media_id, variant, object_key, mime_type, size_bytes, status, created_at, expires_at_ms, storage_provider)
     VALUES ('upl_corrupt', 'mus_mig_1', 'med_3', 'thumb', 'mus_mig_1/med_3/thumb/upl_corrupt', 'image/jpeg', 6, 'ready', ?, 0, 'kv')`,
  ).run(now);
  kvStore.set("mus_mig_1/med_3/thumb/upl_corrupt", {
    bytes: new Uint8Array([1, 2, 3, 4, 5, 6]),
    mimeType: "image/jpeg",
  });
  const corruptRun = await runMigrationPlan({
    ...adapter,
    writeHfObject: async (k, bytes, mimeType) => {
      const bad = new Uint8Array(bytes);
      bad[0] ^= 0xff;
      hfStore.set(k, { bytes: bad, mimeType });
    },
    dryRun: false,
  });
  const corruptRow = db
    .prepare(`SELECT storage_provider FROM media_objects WHERE upload_id = 'upl_corrupt'`)
    .get();
  if (
    corruptRun.failedRows.length !== 1 ||
    corruptRun.failedRows[0].reason !== "HF_CHECKSUM_MISMATCH" ||
    corruptRow.storage_provider !== "kv"
  ) {
    throw new Error(`Checksum guard failed: ${JSON.stringify({ corruptRun, corruptRow })}`);
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        mode: "self-test",
        dryRunEligible: dry.eligibleKvRows,
        migrated: exec.migratedRows,
        verifiedBytes: exec.verifiedBytes,
        kvPreservedForRollback: kvStore.size,
        idempotentAlreadyMigrated: rerun.alreadyOnHfRows,
        corruptChecksumRejected: true,
      },
      null,
      2,
    ),
  );
}

function runWranglerJson(args) {
  const res = spawnSync("pnpm", ["exec", "wrangler", ...args], {
    cwd: API_EDGE_DIR,
    encoding: "utf8",
    shell: process.platform === "win32",
  });
  if (res.status !== 0) {
    throw new Error(`wrangler ${args.join(" ")} failed: ${res.stderr || res.stdout}`);
  }
  return res.stdout;
}

async function runInventoryOrRemote(args) {
  const remoteFlag = args.remote ? ["--remote"] : ["--local"];
  const sql = `SELECT upload_id, museum_id, media_id, variant, object_key, mime_type, size_bytes, status, storage_provider FROM media_objects ORDER BY created_at ASC;`;
  const raw = runWranglerJson(["d1", "execute", args.d1Database, ...remoteFlag, "--json", "--command", sql]);
  const parsed = JSON.parse(raw);
  const rows = parsed?.[0]?.results ?? [];

  const summary = {
    mode: args.mode,
    remote: args.remote,
    targetBucket: `${args.namespace}/${args.bucket}`,
    totalRows: rows.length,
    byProvider: {},
    byStatus: {},
    totalReadyBytes: 0,
  };
  for (const r of rows) {
    const p = r.storage_provider || "kv";
    const s = r.status || "unknown";
    summary.byProvider[p] = (summary.byProvider[p] || 0) + 1;
    summary.byStatus[s] = (summary.byStatus[s] || 0) + 1;
    if (s === "ready") summary.totalReadyBytes += Number(r.size_bytes || 0);
  }

  if (args.mode === "inventory" || args.mode === "dry-run") {
    console.log(JSON.stringify(summary, null, 2));
    return;
  }

  // `--execute`: require explicit HF S3 credentials (never use anonymous/public writes!)
  const accessKeyId = process.env.HF_S3_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.HF_S3_SECRET_ACCESS_KEY?.trim();
  if (!accessKeyId || !secretAccessKey) {
    throw new Error(
      "Missing HF_S3_ACCESS_KEY_ID / HF_S3_SECRET_ACCESS_KEY in environment. " +
        "Generate fine-grained S3 credentials in HF Settings first, then re-run --execute.",
    );
  }

  // Mandatory pre-migration D1 backup OUTSIDE Git repo
  if (!existsSync(args.backupDir)) mkdirSync(args.backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupPath = join(args.backupDir, `d1-${args.d1Database}-pre-hf-migration-${stamp}.sql`);
  runWranglerJson(["d1", "export", args.d1Database, ...remoteFlag, "--output", backupPath]);
  console.log(`Pre-migration D1 backup saved to: ${backupPath}`);

  // Dynamically import the production HfBucketPrivateObjectStore (uses the exact same SigV4 signer)
  const { HfBucketPrivateObjectStore } = await import("../apps/api-edge/src/hfBucketStore.ts");
  const hfStore = new HfBucketPrivateObjectStore({
    namespace: args.namespace,
    bucketName: args.bucket,
    accessKeyId,
    secretAccessKey,
  });

  const tempDir = join(args.backupDir, `kv-mig-tmp-${stamp}`);
  mkdirSync(tempDir, { recursive: true });

  const report = await runMigrationPlan({
    dryRun: false,
    listMediaRows: async () =>
      rows.map((r) => ({
        uploadId: r.upload_id,
        museumId: r.museum_id,
        mediaId: r.media_id,
        variant: r.variant,
        objectKey: r.object_key,
        mimeType: r.mime_type,
        sizeBytes: Number(r.size_bytes),
        status: r.status,
        storageProvider: r.storage_provider || "kv",
      })),
    readKvObject: async (objectKey) => {
      const tmpFile = join(tempDir, `${sha256Hex(Buffer.from(objectKey))}.bin`);
      const kvRes = spawnSync(
        "pnpm",
        [
          "exec",
          "wrangler",
          "kv",
          "key",
          "get",
          objectKey,
          "--namespace-id",
          args.kvNamespaceId,
          ...(args.remote ? ["--remote"] : ["--local"]),
          "--text=false",
        ],
        { cwd: API_EDGE_DIR, shell: process.platform === "win32", maxBuffer: 32 * 1024 * 1024 },
      );
      if (kvRes.status !== 0 || !kvRes.stdout) return null;
      const bytes = new Uint8Array(kvRes.stdout);
      writeFileSync(tmpFile, bytes);
      return { bytes, mimeType: "application/octet-stream" };
    },
    writeHfObject: async (objectKey, bytes, mimeType) => {
      await hfStore.putObject(objectKey, bytes, mimeType);
    },
    readHfObject: async (objectKey) => hfStore.getObject(objectKey),
    markMigrated: async (uploadId, provider) => {
      const safeUpload = uploadId.replace(/'/g, "''");
      const safeProvider = provider.replace(/'/g, "''");
      runWranglerJson([
        "d1",
        "execute",
        args.d1Database,
        ...remoteFlag,
        "--command",
        `UPDATE media_objects SET storage_provider = '${safeProvider}' WHERE upload_id = '${safeUpload}';`,
      ]);
    },
  });

  console.log(JSON.stringify({ ok: report.failedRows.length === 0, backupPath, report }, null, 2));
  if (report.failedRows.length > 0) process.exit(1);
}

const isMain =
  process.argv[1] &&
  resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));

if (isMain) {
  const args = parseArgs(process.argv.slice(2));
  if (args.mode === "self-test") {
    runSelfTest().catch((err) => {
      console.error(err);
      process.exit(1);
    });
  } else {
    runInventoryOrRemote(args).catch((err) => {
      console.error(err);
      process.exit(1);
    });
  }
}
