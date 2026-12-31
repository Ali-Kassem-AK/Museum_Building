-- Additive migration 0002: Shared music in the museum (museum_songs + museum_music_settings).
-- Strictly additive: never alters or deletes any existing table or data.
-- All music binaries (audio + 256x256 JPEG covers) reuse `media_objects` & private HF bucket storage.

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
