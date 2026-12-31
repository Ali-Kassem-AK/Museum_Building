-- Our Museum D1 (SQLite) relational schema (Free tier, $0/mo, shared project storage budget)

CREATE TABLE IF NOT EXISTS museums (
  id TEXT PRIMARY KEY,
  owner_token_hash TEXT NOT NULL,
  document_json TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleting_at TEXT
);

CREATE TABLE IF NOT EXISTS media_objects (
  upload_id TEXT PRIMARY KEY,
  museum_id TEXT NOT NULL,
  media_id TEXT NOT NULL,
  variant TEXT NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  width INTEGER,
  height INTEGER,
  sha256 TEXT,
  exif_stripped INTEGER NOT NULL DEFAULT 0,
  metadata_sanitized INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  expires_at_ms INTEGER NOT NULL,
  claim_expires_at_ms INTEGER,
  claim_id TEXT,
  staging_object_key TEXT,
  chunk_index INTEGER NOT NULL DEFAULT 0,
  total_chunks INTEGER NOT NULL DEFAULT 1,
  total_size_bytes INTEGER,
  r2_upload_id TEXT,
  part_etag TEXT,
  storage_provider TEXT NOT NULL DEFAULT 'kv'
);

CREATE INDEX IF NOT EXISTS idx_media_museum ON media_objects (museum_id);
CREATE INDEX IF NOT EXISTS idx_media_museum_media ON media_objects (museum_id, media_id);
CREATE INDEX IF NOT EXISTS idx_media_museum_media_var ON media_objects (museum_id, media_id, variant, chunk_index);
CREATE INDEX IF NOT EXISTS idx_media_status_exp ON media_objects (status, expires_at_ms);

CREATE TABLE IF NOT EXISTS share_links (
  id TEXT PRIMARY KEY,
  museum_id TEXT NOT NULL UNIQUE,
  share_token_hash TEXT NOT NULL UNIQUE,
  passcode_hash TEXT,
  expires_at TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_share_token_hash ON share_links (share_token_hash);

CREATE TABLE IF NOT EXISTS rate_limits (
  bucket_key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  reset_at_ms INTEGER NOT NULL
);

-- Durable deletion outbox so storage deletion failures NEVER orphan private objects OR falsely free budget early
CREATE TABLE IF NOT EXISTS pending_object_deletions (
  object_key TEXT PRIMARY KEY,
  museum_id TEXT,
  media_id TEXT,
  reason TEXT NOT NULL,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pending_del_created ON pending_object_deletions (attempts, created_at);
CREATE INDEX IF NOT EXISTS idx_pending_del_museum ON pending_object_deletions (museum_id);
