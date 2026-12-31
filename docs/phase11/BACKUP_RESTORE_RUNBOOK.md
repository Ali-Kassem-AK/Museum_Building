# Phase 11 — Backup & Restore Runbook (`docs/phase11/BACKUP_RESTORE_RUNBOOK.md`)

**Last Verified:** 2026-12-28 against official Cloudflare D1 & Workers KV documentation and real CLI execution.

> **Critical Architecture Fact:** A Cloudflare D1 backup backs up **relational metadata only** (`museums`, `media_objects`, `share_links`, `rate_limits`, `pending_object_deletions`). It does **NOT** include private binary photo/video/audio blobs stored in Workers KV (`MUSEUM_MEDIA_KV`). Both must be backed up and coordinated with an external non-personal **Deletion Ledger**.

---

## 1. Official Cloudflare Free Plan Backup & Retention Limits (Verified 2026-12-28)

- **D1 Time Travel (Workers Free):** Always-on automatic bookmark history with **7-day retention** ($0 extra cost; max 10 restores per 10 minutes). Time Travel **restores in-place**, overwriting the live database — never run Time Travel restore just to test a backup!
- **D1 Remote Export (`wrangler d1 export --remote`):** Pulls a standalone SQLite SQL dump off-platform. **Caveat:** Cloudflare documents that `wrangler d1 export` **blocks incoming database requests** while executing, so schedule exports during off-peak hours (for our current 221 kB database, export completed in ~3 s).
- **Workers KV (`MUSEUM_MEDIA_KV`, Free):** Up to 1 GB total, 25 MiB/value, 100k reads/day, 1k writes/day, 1k deletes/day. Supports arbitrary binary bytes (`ArrayBuffer`). Standard text/JSON CLI bulk tools must NOT be assumed binary-safe; binary backups must fetch raw bytes via the Cloudflare API / Worker binary reader and verify per-object SHA-256 checksums.

---

## 2. Real Production Pre-Deploy D1 Backup Verification (2026-12-28)

Executed strictly outside the Git repository (`C:\Users\alika\.our-museum-backups\`):
- **Time Travel Bookmark Captured:** `00000065-00000000-0000514f-0f6b86cf082044f91479de7aa8f98779`
- **Export Command:**
  ```powershell
  pnpm --filter @our-museum/api-edge exec wrangler d1 export our-museum-db --remote --output=C:\Users\alika\.our-museum-backups\d1-our-museum-db-2026-12-28-pre-phase11.sql
  ```
- **Disposable SQLite Restore Verification:** Loaded `131,407` bytes into an isolated in-memory SQLite instance (`node:sqlite`):
  - `PRAGMA integrity_check` = **`ok`**
  - Tables verified: `media_objects` (13), `museums` (9), `pending_object_deletions` (0), `rate_limits` (63), `share_links` (9)
  - Zero real user media was exported into the workspace; zero test data touched production.

---

## 3. Encrypted Binary KV Archive, Key Custody & Deletion Ledger

Tool: `scripts/backup-restore-tool.mjs` (zero external dependencies, Node 22+ `node:crypto` + `node:sqlite`).

### Encryption & Integrity
- **Cipher:** Authenticated **AES-256-GCM** (`scrypt` key derivation with random 16-byte salt + random 12-byte IV + 16-byte auth tag).
- **Binary Framing:** Length-prefixed JSON manifest (`key`, `museumId`, `mediaId`, `variant`, `metadata`, `byteOffset`, `byteLength`, `sha256`) followed by exact raw binary blobs — 100% binary-safe for PNG/JPEG/WebP/MP4/WebM/audio.
- **Safety Guard:** Refuses to write backup archives inside the Git repository directory (`assertOutsideRepo`) and writes with `0o600` owner-only permissions.
- **Key Custody & Recovery:**
  - The backup passphrase (`OM_BACKUP_KEY`, `>= 16` chars / 128+ bits random) MUST live **only** in the supervisor's password manager (e.g., Bitwarden/1Password/KeePassXC) and an offline printed recovery sheet — **never** in Git, `.env`, Cloudflare Worker vars, or the same storage directory as the `.omkv.enc` archive.
  - To recover: retrieve `OM_BACKUP_KEY` from the password manager, set `$env:OM_BACKUP_KEY`, and run the decrypt/restore step below.

### Keeping Deleted Data Deleted (Deletion Ledger)
- **Why:** Restoring an older D1 snapshot or Time Travel bookmark can resurrect a museum the user previously erased via **Delete Everything**.
- **Ledger Format (`deletion-ledger.json`, stored OUTSIDE D1 & KV, alongside backups):**
  ```json
  {
    "schemaVersion": 1,
    "deletedMuseums": [
      { "museumId": "mus_...", "deletedAt": "2026-12-28T00:45:00.000Z" }
    ]
  }
  ```
  Contains **zero personal data** (no titles, names, tokens, captions, or media).
- **Mandatory Post-Restore Step:** Immediately after restoring D1 and KV, run `applyDeletionLedger` so every `museumId` in the ledger is purged from `museums`, `media_objects`, `share_links`, `pending_object_deletions`, and KV before reopening traffic.

---

## 4. Synthetic 2-Pass End-to-End Restore Proof (`docs/phase11/backup-restore-proof.json`)

**Command:** `node scripts/backup-restore-tool.mjs --self-test --report docs/phase11/backup-restore-proof.json`  
**Fixture:** Two synthetic museums (`mus_synth_active_001` with PNG photo + 2-chunk MP4 video + bilingual wall texts + guestbook + share link; `mus_synth_deleted_002` deleted after snapshot and recorded in external `deletion-ledger.json`).

| Check | Pass 1 | Pass 2 | Status |
|---|---|---|---|
| Encrypted archive created outside repo (AES-256-GCM) | `7,486 B` (`4` binary objects) | Same archive | **PASS** |
| Wrong passphrase rejected (GCM auth tag) | `true` | `true` | **PASS** |
| Disposable SQLite `PRAGMA integrity_check` | `ok` | `ok` | **PASS** |
| Deletion ledger purged `mus_synth_deleted_002` | `0` D1 rows, `0` KV keys | `0` D1 rows, `0` KV keys | **PASS** |
| Active museum owner & share lookup intact | `true` / `true` | `true` / `true` | **PASS** |
| Active museum guestbook entries intact | `1` | `1` | **PASS** |
| Binary media SHA-256 checksum verification | `3/3` exact byte match | `3/3` exact byte match | **PASS** |
| Orphan KV objects remaining | `0` | `0` | **PASS** |

---

## 5. Operator Runbook (Emergency Recovery Procedures)

### A. Quick D1 Point-in-Time Restore (Last 7 Days, In-Place)
```powershell
# 1. Inspect available bookmarks / timestamps
pnpm --filter @our-museum/api-edge exec wrangler d1 time-travel info our-museum-db
# 2. Restore to known-good bookmark (OVERWRITES LIVE D1 IN PLACE)
pnpm --filter @our-museum/api-edge exec wrangler d1 time-travel restore our-museum-db --bookmark=<BOOKMARK>
# 3. IMMEDIATELY reapply deletion ledger against restored D1 & KV so deleted museums stay deleted!
```

### B. Full Restore From Off-Platform SQL Export Into a Disposable Verification DB
```powershell
# Verify SQL dump locally without touching production:
node -e "const fs=require('fs'),{DatabaseSync}=require('node:sqlite');const db=new DatabaseSync(':memory:');db.exec(fs.readFileSync('C:/Users/alika/.our-museum-backups/<file>.sql','utf8'));console.log(db.prepare('PRAGMA integrity_check').get());"
```

### C. What Is NOT Backed Up
- **Ephemeral Durable Object room state** (live player positions, active WebSocket connections, ephemeral text chat, active Hold hands state — transient by design).
- **LiveKit voice audio** (never recorded).
- **Creator's local unsaved IndexedDB drafts** (device-local until published).
- **Rate-limit counters** (transient sliding windows; safe to reset on restore).
