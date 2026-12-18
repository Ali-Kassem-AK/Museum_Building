# DECISIONS.md

Log every decision with date, reason, and alternatives. Newest at the bottom.

## Locked at project start
| # | Decision | Reason |
|---|---|---|
| D1 | Web app (PWA), no native install | Opens from a link on any phone |
| D2 | TypeScript monorepo; Python only for AI/media | One language for most code, shared types |
| D3 | React Three Fiber + drei for 3D | Mature, declarative, good mobile support |
| D4 | Colyseus for realtime (2-player rooms) | Simple rooms/state sync over WebSocket |
| D5 | LiveKit for voice | HF Spaces cannot host WebRTC UDP media; LiveKit handles TURN |
| D6 | Cloudflare R2 or Supabase Storage for media | HF free disks are ephemeral; R2 has no egress fees |
| D7 | Original/CC0 low-poly avatars | Avoid dependence on third-party avatar services |
| D8 | EN + AR (RTL) from day one | Core audience needs Arabic |
| D9 | Layout generated once, stored, shared | Both phones must see identical geometry |
| D10 | Data-driven themes (JSON + asset packs) | Add many museum styles without code changes |
| D11 | AI is optional with rule-based fallback | App must never break if AI is down |
| D12 | Photos never sent to AI without explicit opt-in | Privacy |

## To fill in during Phase 0 (agent: verify against current docs, then record here)
- [ ] Test phones (model, OS, browser): Android ____  iPhone ____
- [ ] Hugging Face Spaces: current sleep policy, WebSocket support, free-tier limits, hardware pricing for always-on
- [ ] LiveKit: Cloud free tier limits vs self-host, region choice (user is in Egypt; partner location TBD)
- [ ] Storage choice: R2 vs Supabase (price, signed URL support, regions)
- [ ] Database choice: Supabase vs Turso
- [ ] Short-link domain (if any)
- [ ] App name and mascot concept
- [ ] Spike results: 20 frames FPS on phone = ____ ; 2-phone latency on HF Docker Space = ____ ms

## Decision log
<!-- Add entries below: ### D13 — Title (date) / Decision / Why / Alternatives / Impact -->
