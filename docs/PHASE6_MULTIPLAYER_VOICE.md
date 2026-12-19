# Phase 6 — Multiplayer & Voice Architecture, Setup & Verification Runbook

## 1. Architecture Overview ($0/Month, Zero-Card Stack)

Phase 6 extends the existing zero-cost production architecture (see `D28` in `DECISIONS.md`):

- **Frontend (`apps/web`, Hugging Face Static Space `AliiiS/museum-web`):**
  - `apps/web/src/multiplayer/realtimeClient.ts` — auth-first WebSocket client, fresh ticket per reconnect, exponential backoff + jitter, ~13.3 Hz pose transmission (`MUSEUM_RT_SEND_INTERVAL_MS = 75 ms`), RTT ping, ephemeral chat, emotes, quick hearts, Follow-Me, and Point-at-Artwork.
  - `apps/web/src/multiplayer/remotePlayerInterpolator.ts` & `RemotePartnerRig.tsx` — frame-rate-independent remote avatar smoothing (with stale `seq` protection and >6 m teleport snap), canvas-textured floating Name + View-Mode tag (`Her · 1P` / `Him · 3P`), emote limb animations, and floating reaction particles.
  - `apps/web/src/multiplayer/ArtworkPointerMarker.tsx` — animated 3D frame glow + pulsing beacon highlighting the artwork pointed to by either visitor.
  - `apps/web/src/multiplayer/voiceClient.ts` — dynamic `import("livekit-client")` (separate lazy chunk, never loaded until a visitor taps Join Voice), muted-by-default mic, Mute/Unmute, Push-to-Talk, mobile speaker-unlock (`startAudio()`), and graceful fallback to text chat.
  - `apps/web/src/multiplayer/selfieCapture.ts` — dual-character WebGL PNG keepsake capture (forcing local avatar visible even in 1P mode, framing both visitors with museum title & date), stored strictly locally in browser IndexedDB (`CreatorStorageAdapter`) with Web Share / PNG download and zero remote uploads.
  - `apps/web/src/multiplayer/MultiplayerHud.tsx` — compact mobile-first EN + AR (RTL) floating HUD (`>= 44 px` touch targets) integrated into `WalkDemo.tsx`.
- **Museum API & Ticket/Voice Authority (`apps/api-edge` -> `our-museum-api`):**
  - `POST /api/museums/:museumId/realtime/ticket` — validates 256-bit owner Bearer token, derives museum bounds/spawn/artwork IDs from D1, mints a 60 s single-use HMAC-SHA256 room ticket (`role: "host"`).
  - `POST /api/share/realtime-ticket` — validates 160-bit guest share token (and passcode if set), verifies share is active/not expired/not revoked, mints a 60 s single-use ticket (`role: "guest"`).
  - `POST /api/museums/:museumId/voice/ticket` & `POST /api/share/voice-ticket` — same auth checks, enforces `max_participants: 2` via LiveKit Twirp `RoomService.CreateRoom`, and mints minimal audio-only HS256 LiveKit participant JWTs (`canPublishSources: ["microphone"]`, `canPublishData: false`, 10-minute / 600 s TTL; internal admin Twirp JWTs use a 60 s TTL).
  - Service Binding `REALTIME_SERVICE` -> `our-museum-realtime` + timestamped HMAC `X-Internal-Auth` header triggers immediate guest eviction on **Stop Sharing** (`revokeGuest` + LiveKit `RemoveParticipant`) and full room closure on **Delete Everything** (`closeRoom` + LiveKit `DeleteRoom`).
- **Production Realtime Room Authority (`apps/realtime-edge` -> `our-museum-realtime`):**
  - Isolated per-museum Durable Object (`museum:<museumId>`) using Cloudflare SQLite storage + Hibernatable WebSockets (`apps/realtime-edge/src/museumRoom.ts`).
  - Legacy Phase 0 Spike B (`/ws`) remains untouched in its own DO namespace.
  - `apps/realtime` (Colyseus) is retained strictly as a local reference (not deployed to cloud).

---

## 2. Security, Room Isolation & Reconnect Guarantees

1. **Zero credentials in URLs:** WebSockets connect to `wss://<realtime>/ws/museum?m=<museumId>`. The signed ticket is transmitted exclusively inside the initial `{ "type": "auth", "ticket": "..." }` JSON frame.
2. **Pre-auth gate (`pending_auth`):** Sockets cannot receive any room state, partner poses, chat, or events prior to valid `auth`. Unauthenticated sockets are closed after `5 s` (`MUSEUM_RT_AUTH_TIMEOUT_MS`), and pending-auth sockets are capped at `4` per room (`4008 auth_flood`).
3. **Single-use replay protection:** Every ticket carries a unique `jti` persisted in DO SQLite `rt_used_tickets` until `exp`. Replaying a ticket returns `ticket_replayed` (`4003`).
4. **Strict 2-player cap & same-role replacement:** At most 1 `host` and 1 `guest` may occupy a room. A third party is rejected (`4001 room_full`). Reconnecting with the same role cleanly replaces the stale socket (`4005 replaced_by_reconnect`) without ghost duplicates.
5. **Hibernation-safe 60 s reconnect restore:** Unexpected drops persist the player's last pose, camera mode, character base, and display name in SQLite `rt_disconnected_players` for 60 s. Reconnecting with a fresh ticket restores the exact pose and resets any stale Follow-Me / artwork pointer cleanly.
6. **RFC 6455 close handshake & immediate drop recovery:** `MuseumMultiplayerController.handleClose` completes the Cloudflare Hibernatable WebSocket close handshake (`ws.close(safeCode, reason)`), and the client's `disconnect("network_drop")` schedules exponential-backoff reconnect with jitter immediately.
7. **Server-side validation & rate limits:**
   - Coordinates clamped to ticket-derived museum bounds; `artworkId` validated against ticket `artworkIds` allowlist (`invalid_artwork`).
   - Chat trimmed & control-char filtered (`<= 240` chars, rendered strictly as text nodes — never HTML), rate-limited to 10 messages / 10 s; emotes restricted to `wave | heart | happy | dance | sit` (1.5 s cooldown); hearts (1 s cooldown); pointers (0.5 s cooldown); move frames bounded (~25 Hz server cap, ~13.3 Hz client send).

---

## 3. LiveKit Cloud Free Build Plan Setup & Secrets

LiveKit Cloud's free **Build** plan is **\$0/month with no credit card required** and hard monthly usage limits (~5,000 WebRTC participant minutes + ~50 GB transfer — no automatic paid upgrades).

### Provisioning Voice (Supervisor Action Required)
1. Create a free Build-plan project at https://cloud.livekit.io (no billing/card needed; audio-only room usage, no AI agents/recording/telephony).
2. Copy the project WebSocket URL (`wss://<your-project>.livekit.cloud`), API Key, and API Secret.
3. Configure the three secrets strictly on the **`our-museum-api`** Cloudflare Worker (never in frontend env, source code, Git, or logs):
   ```powershell
   Set-Location apps/api-edge
   npx wrangler secret put LIVEKIT_URL
   npx wrangler secret put LIVEKIT_API_KEY
   npx wrangler secret put LIVEKIT_API_SECRET
   ```
4. Verify `GET https://our-museum-api.our-museum-realtime-edge.workers.dev/health` reports `"voiceConfigured": true`.
5. **Fallback behavior (tested live):** When secrets are absent (`VOICE_NOT_CONFIGURED`) or monthly Build quota is reached (`VOICE_QUOTA_EXCEEDED`), tapping Join Voice shows a warm bilingual notice (`"Voice isn't connected right now — text chat is ready below!"`) and keeps ephemeral text chat and all 3D multiplayer features 100% operational.

---

## 4. Deployment & Secrets Inventory

| Component | Target | Secrets Required |
|---|---|---|
| `apps/realtime-edge` | Cloudflare Worker `our-museum-realtime` | `REALTIME_TICKET_SECRET` (256-bit shared HMAC) |
| `apps/api-edge` | Cloudflare Worker `our-museum-api` (Service Binding `REALTIME_SERVICE -> our-museum-realtime`) | `API_SIGNING_SECRET`, `REALTIME_TICKET_SECRET`, optional `LIVEKIT_URL` / `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET` |
| `apps/web` | HF Static Space `AliiiS/museum-web` | Build-time public URLs only: `VITE_API_URL`, `VITE_REALTIME_URL` (zero secrets) |

---

## 5. Automated Test Commands

### Deterministic Offline CI Suites (Run in GitHub Actions)

```powershell
# Full workspace validation, lint, typecheck, unit/integration tests, and production build
pnpm run validate
pnpm run lint
pnpm run typecheck
pnpm run test
pnpm run build

# Focused Phase 6 suites
pnpm --filter @our-museum/realtime-edge run test
pnpm --filter @our-museum/api-edge run test
pnpm --filter @our-museum/web run test

# Python backend parity suites
pytest apps/ai
pytest apps/media
```

### Live Deployed Dual-Context Browser E2E Suite (Manual / Pre-Release Only)

Separated from deterministic CI because it targets live deployed services (`AliiiS/museum-web` + Cloudflare Workers). See `tests/e2e/README.md` for one-time Playwright setup:

```powershell
# Default: exercises live multiplayer + graceful voice fallback (no LiveKit creds required)
pnpm run test:e2e:phase6

# Opt-in after LiveKit Cloud Build secrets are configured on our-museum-api:
python tests/e2e/phase6_multiplayer_e2e.py --voice-mode live
```

---

## 6. Real Two-Phone 30-Minute Soak Test Guide (Manual Acceptance Gate)

Phase 6 stays **OPEN** until the supervisor completes this physical-device soak test on **two different networks** (e.g., Android Chrome on mobile data + iOS Safari on Wi-Fi, or two countries):

1. **Prerequisites:** Configure the 3 LiveKit Cloud Build secrets on `our-museum-api` and confirm `/health` shows `"voiceConfigured": true`.
2. **Setup:** On Phone A (Creator), open `https://aliiis-museum-web.static.hf.space/#create`, publish a museum with 5+ photos (and optional passcode), and tap **Walk Together**. Send the `#visit/...` link to Phone B (Guest).
3. **Join:** On Phone B, open the link, enter passcode (if set), unwrap the gift box, choose the opposite character (`Her`/`Him`), and enter the 3D museum. Confirm both phones show the partner presence pill and smooth avatar movement.
4. **Voice check (both phones):** Tap **Voice** on both phones -> grant microphone permission -> confirm muted-by-default -> toggle Unmute and Push-to-Talk -> on iOS Safari / Android Chrome verify audio playback (tap speaker-unlock banner if prompted) -> confirm speaking indicator updates -> confirm voice cleanly survives switching 1st/3rd person and opening Look Closer.
5. **Interactive features check:** Test EN + Arabic RTL + emoji chat, Emote Wheel (`wave`, `dance`, `sit`, `heart`), Quick Heart, Follow-Me invite/accept/walk/stop, Point-at-Artwork (Look + Clear), and Selfie Together (verify both characters appear in the saved PNG keepsake and download/share works).
6. **Network resilience check:** Toggle Airplane Mode on Phone B for 10 s, restore network, confirm automatic reconnect with restored position and zero duplicate avatars; lock screen for 30 s and wake.
7. **30-minute sustained soak:** Walk and talk intermittently for 30 minutes. Open `#walk?debug=1` (or inspect `window.__WALK_DIAGNOSTICS__()` if remote debugging) to verify FPS >= 30 on mid-range hardware, no memory runaway, no audio drop, and no position desync.
8. **Revocation check:** On Phone A, exit 3D and tap **Stop Sharing** -> verify Phone B is immediately evicted from both the 3D room and LiveKit voice. Then tap **Delete Everything** -> verify reopening the share link fails cleanly.

---

## 7. Known Limitations & Items Currently NOT TESTED

- **LiveKit real voice audio (`NOT TESTED / BLOCKED`):** LiveKit Cloud free Build credentials (`LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`) are not yet provisioned on `our-museum-api`. Server-side JWT minting, `CreateRoom(max_participants: 2)`, `RemoveParticipant`, `DeleteRoom`, lazy SDK loading, muted-default/PTT state machine, and `VOICE_NOT_CONFIGURED` / `VOICE_QUOTA_EXCEEDED` fallback are unit-tested and fallback is verified live, but real WebRTC microphone/speaker audio across LiveKit Cloud has NOT been tested yet.
- **Physical Android Chrome + iOS Safari two-phone 30-minute soak test (`NOT TESTED`):** Only automated Vitest suites and dual-context headless Chromium desktop E2E against live production have been executed. Real phone hardware GPU FPS, thermal throttling, iOS Safari WebAudio/WebRTC unlock behavior, cellular-to-Wi-Fi handoff, and 30-minute sustained stability remain NOT TESTED.
- **Selfie Together in automated headless E2E:** Verified in desktop SwiftShader Chromium (112 KB PNG with both avatars clearly framed and saved locally in IndexedDB with 0 server uploads); real mobile Web Share sheet (`navigator.share`) requires physical Android/iOS testing.
