-- Canonical Our Museum D1 (SQLite) relational schema (synced with migrations/0001_auth_and_sharing.sql)

CREATE TABLE IF NOT EXISTS user (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  emailVerified INTEGER NOT NULL DEFAULT 0,
  image TEXT,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS session (
  id TEXT PRIMARY KEY,
  expiresAt TEXT NOT NULL,
  token TEXT NOT NULL UNIQUE,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL,
  ipAddress TEXT,
  userAgent TEXT,
  userId TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_session_user ON session (userId);
CREATE INDEX IF NOT EXISTS idx_session_expires ON session (expiresAt);

CREATE TABLE IF NOT EXISTS account (
  id TEXT PRIMARY KEY,
  accountId TEXT NOT NULL,
  providerId TEXT NOT NULL,
  userId TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  accessToken TEXT,
  refreshToken TEXT,
  idToken TEXT,
  accessTokenExpiresAt TEXT,
  refreshTokenExpiresAt TEXT,
  scope TEXT,
  password TEXT,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL,
  UNIQUE (providerId, accountId)
);

CREATE INDEX IF NOT EXISTS idx_account_user ON account (userId);

CREATE TABLE IF NOT EXISTS verification (
  id TEXT PRIMARY KEY,
  identifier TEXT NOT NULL,
  value TEXT NOT NULL,
  expiresAt TEXT NOT NULL,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_verification_identifier ON verification (identifier);

CREATE TABLE IF NOT EXISTS museums (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT '',
  cover_media_key TEXT,
  document_json TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleting_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_museums_owner_updated ON museums (owner_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS media_objects (
  upload_id TEXT PRIMARY KEY,
  museum_id TEXT NOT NULL REFERENCES museums(id) ON DELETE CASCADE,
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
  storage_provider TEXT NOT NULL DEFAULT 'hf-bucket'
);

CREATE INDEX IF NOT EXISTS idx_media_museum ON media_objects (museum_id);
CREATE INDEX IF NOT EXISTS idx_media_museum_media ON media_objects (museum_id, media_id);
CREATE INDEX IF NOT EXISTS idx_media_museum_media_var ON media_objects (museum_id, media_id, variant, chunk_index);
CREATE INDEX IF NOT EXISTS idx_media_status_exp ON media_objects (status, expires_at_ms);

CREATE TABLE IF NOT EXISTS share_links (
  id TEXT PRIMARY KEY,
  museum_id TEXT NOT NULL REFERENCES museums(id) ON DELETE CASCADE,
  created_by_user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  share_token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_share_links_museum ON share_links (museum_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_share_token_hash ON share_links (share_token_hash);

CREATE TABLE IF NOT EXISTS museum_invitations (
  id TEXT PRIMARY KEY,
  museum_id TEXT NOT NULL REFERENCES museums(id) ON DELETE CASCADE,
  created_by_user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  accepted_by_user_id TEXT REFERENCES user(id) ON DELETE SET NULL,
  accepted_at TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_invitations_museum ON museum_invitations (museum_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_invitations_token_hash ON museum_invitations (token_hash);

CREATE TABLE IF NOT EXISTS museum_memberships (
  id TEXT PRIMARY KEY,
  museum_id TEXT NOT NULL REFERENCES museums(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'viewer' CHECK (role = 'viewer'),
  invitation_id TEXT REFERENCES museum_invitations(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  UNIQUE (museum_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_memberships_museum ON museum_memberships (museum_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_memberships_user ON museum_memberships (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS rate_limits (
  bucket_key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  reset_at_ms INTEGER NOT NULL
);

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

CREATE TABLE IF NOT EXISTS museum_songs (
  id TEXT PRIMARY KEY,
  museum_id TEXT NOT NULL REFERENCES museums(id) ON DELETE CASCADE,
  media_id TEXT NOT NULL,
  title TEXT NOT NULL,
  artist TEXT NOT NULL DEFAULT '',
  duration_sec REAL NOT NULL DEFAULT 0,
  size_bytes INTEGER NOT NULL,
  mime_type TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  has_cover INTEGER NOT NULL DEFAULT 0,
  audio_object_key TEXT NOT NULL,
  cover_object_key TEXT,
  position INTEGER NOT NULL DEFAULT 0,
  deleted_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_museum_songs_museum_pos
  ON museum_songs (museum_id, deleted_at, position ASC, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_museum_songs_museum_sha
  ON museum_songs (museum_id, sha256);

CREATE INDEX IF NOT EXISTS idx_museum_songs_deleted
  ON museum_songs (deleted_at);

CREATE TABLE IF NOT EXISTS museum_music_settings (
  museum_id TEXT PRIMARY KEY REFERENCES museums(id) ON DELETE CASCADE,
  start_on_enter INTEGER NOT NULL DEFAULT 1,
  allow_visitor_control INTEGER NOT NULL DEFAULT 0,
  first_song_id TEXT,
  default_visitor_volume INTEGER NOT NULL DEFAULT 60,
  revision INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
