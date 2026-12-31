# Shared Music in the Museum (`D45`)

Server-enforced, real-time synchronized shared music built on uploaded audio files (MP3, M4A, AAC) using Our Museum's existing private Hugging Face Storage Bucket, Cloudflare D1 database, Better Auth / share-link permissions, and Cloudflare Durable Objects realtime rooms.

---

## 1. Server-Enforced Permissions

| Action | Owner | Invited Viewer / Share-Link Visitor |
|---|---|---|
| Add, rename, delete, restore, purge, reorder songs | Yes | Never (`404`) |
| Play, pause, skip, seek, choose song for everyone | Yes | Only when `allowVisitorControl` is enabled (`music_forbidden` otherwise) |
| Shuffle and repeat | Yes | Only when `allowVisitorControl` is enabled |
| Mute, volume, Pause for me / Rejoin on own device | Yes | Yes |
| Change music settings | Yes | Never (`404`) |

---

## 2. Database Migration (`0002_museum_music.sql`)

Strictly additive (`CREATE TABLE IF NOT EXISTS` + `CREATE INDEX IF NOT EXISTS`):
- `museum_songs`: song metadata (`title` max 80, `artist` max 60, `duration_sec`, `size_bytes`, `mime_type`, `sha256`, `has_cover`, `audio_object_key`, `cover_object_key`, `position`, `deleted_at` for 6-second Undo window), FK cascade on `museums(id)`.
- `museum_music_settings`: `start_on_enter` (default `1`), `allow_visitor_control` (default `0`), `first_song_id` (nullable), `default_visitor_volume` (default `60`), `revision`.

All audio binaries (`<= 30 MB`, max `50` songs/museum, real file-signature verified server-side) and browser-resized `256×256` JPEG covers reuse `media_objects` and private HF bucket `AliiiS/our-museum-media`. Deleting a museum or account deletes its songs and covers automatically.

---

## 3. Private Range Streaming & `om_share_media` Cookie

- Authenticated owners and invited viewers stream via `/api/media/object/:objectKey` using their Better Auth session cookie with full HTTP `Range 206` and `HEAD` support.
- Share-link visitors receive a scoped `om_share_media` cookie (`HttpOnly; Secure; SameSite=Lax; Path=/api/media/object; Max-Age=3600`, renewed every 45 min via `POST /api/share/media-cookie/renew`).
- Every HTTP `Range 206` / `HEAD` request re-validates the share link in D1 (`revoked_at IS NULL` and unexpired) and restricts reads to that single museum only. Revocation, expiry, or cross-museum access returns `404` on the very next Range request.

---

## 4. Realtime Sync & Playback Engine

- `apps/realtime-edge` (`MuseumRoom` DO) is the sole writer of `musicState` (`queueOrder`, `songId`, `playing`, `position`, `serverStartTime`, `shuffle`, `repeat`, `revision`). Stale revisions are ignored.
- `rt_music_state` writes to DO SQLite only on music mutations — preserving `0` SQLite reads/writes on movement and voice.
- Server-side Fisher-Yates shuffle keeps queue order identical across clients. Deleting the currently playing song immediately advances everyone to the next track.
- Client (`apps/web/src/music/musicPlayerController.ts`) uses a plain `<audio>` element + Media Session API, corrects drift only above `1.5 s`, preloads the next song in the final `20 s`, fades `300 ms` where browser allows volume, hides the volume slider on iOS/iPadOS (`"Use your phone's volume buttons."`), pauses theme ambient while keeping footsteps audible, ducks to `30%` during voice chat speech (restoring `1 s` after) with a one-time `"Use headphones to avoid echo."` hint, pauses/resumes for unmuted playing museum videos and voice notes (ignoring muted wall videos), and supports solo/offline fallback.

---

## 5. UI & Layout

- **Creator (`Library` mode):** 44×44 px Music icon button in the Creator sub-bar after Guide with a 16 px `#2438A6` song-count badge; unsaved museums keep draft songs/settings in IndexedDB and upload them under the single publish progress panel.
- **Viewer (`Player` mode):** First item in the Viewer Menu (`"Music"` / `"الموسيقى"`). Entering Join card appears at bottom center once the 3D scene is ready (clear of movement joystick), plus non-blocking 3 s top-center `"Now playing: {title}"` toast.
- **Always-dark `--mu-*` tokens** (`#1B1E21`, `#24282D`, `#232943`, `#ECEEEB`, `#A9AFB6`, `#8FA0F5`, `#10131F`, `#30353A`, `#6B727A`, `#F2918C`), Source Serif 4 + IBM Plex Sans (EN) and Amiri + IBM Plex Sans Arabic (AR), Lucide stroke `1.5` icons, portrait `70dvh`/`92dvh` draggable bottom sheet, `< 500 px` height `360 px` compact side panel, desktop `380 px` side panel, full RTL mirroring with LTR progress bar / times / transport icons.

---

## 6. Deployment & Rollback

- **Pre-`0002` D1 Time Travel bookmark:** `0000009a-00000000-00005152-5e640afa4b193bc1482b615b68a5082b`
- **Previous Worker versions (code rollback targets — do NOT restore D1 over live user data):**
  - `our-museum-realtime`: `7a23ee20-2653-441d-b35c-d497e6feb6b8`
  - `our-museum-api`: `de68bb27-510c-45e5-95fa-663a3e251120`
- **Deployed Worker versions (Shared Music live):**
  - `our-museum-realtime`: `b00cd01c-11f1-48c7-9ed1-0b90e356144b`
  - `our-museum-api`: `d7805c2f-c6b1-4862-86fd-c27965ce9509`
- **Code rollback commands:**
  ```bash
  pnpm --filter @our-museum/realtime-edge exec wrangler rollback 7a23ee20-2653-441d-b35c-d497e6feb6b8
  pnpm --filter @our-museum/api-edge exec wrangler rollback de68bb27-510c-45e5-95fa-663a3e251120
  ```
