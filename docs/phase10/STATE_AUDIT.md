# Phase 10 — Complete State Audit (`docs/phase10/STATE_AUDIT.md`)

Every loading, empty, error, offline, waking, and interactive state across Landing, Creator, Guest, and Walk audited against Section 4 rules:
- One title, one sentence, at most one primary action
- Zero raw status codes, zero stack traces, zero invented percentages
- Drafts preserved across errors and offline transitions
- Zero textless spinners
- After `10 s`, slow waits surface `"This is taking longer than usual."` / `"يستغرق هذا وقتًا أطول من المعتاد."` with `Try again` whenever retry is real

---

## 1. Landing (`apps/web/src/landing/LandingView.tsx`, `App.tsx`)

| State | Component | Behavior | EN / AR Copy | Verified By |
|---|---|---|---|---|
| Startup / Initial Load | `LandingView` + `AppShell` | Static first paint, 0 B Three.js, lazy `<picture>` AVIF/WebP | `landing.headlineLine1..3` | `check-budgets.mjs`, `redesign.spec.ts` |
| Draft Check | `LandingView` async IndexedDB check | Non-blocking post-mount check; never blocks CTA | — | `redesign.spec.ts` |
| Resume Draft | `Card` (`landing-draft-card`) | Shows title/untitled, relative edit time, step N/7, Continue (primary) + Start over (secondary) | `landing.draftContinue` / `landing.draftStartOver` | `redesign.spec.ts` |
| No Draft | `LandingView` hero actions | Sole primary `Create a museum` + text link `I have an invitation link` | `landing.ctaCreate` / `landing.ctaInvite` | `redesign.spec.ts` |
| Offline | `AppShell` `InlineAlert` (`global-offline-alert`) | Appears top of main on `offline` event; draft stays safe; `"Back online."` toast on `online` | `"You're offline. Changes are saved on this device."` / `"أنت غير متصل. التغييرات محفوظة على هذا الجهاز."` | `phase10_ux_polish.spec.ts` |
| Backend Unavailable / Waking | `GuestVisitView` / `StepShare` | Landing stays 100% static/usable without backend; waking appears when opening link or publishing | `"Opening the museum…"` / `"جارٍ فتح المتحف…"` | `GuestVisitView.tsx` |
| Empty / Invalid Invitation Input | `LandingView` `Dialog` (`landing-invite-dialog`) | Inline field error below `TextField`, keeps dialog open for edit | `landing.inviteDialogError` | `redesign.spec.ts` |
| Lookup Failure | `GuestVisitView` (`guest-error-invalid` / `guest-error-offline`) | Calm error card with `Try again` (offline) or `Go to Our Museum` | `"This link doesn't open a museum. Check it and try again."` | `GuestVisitView.tsx` |

---

## 2. Creator (`CreatorWizard.tsx`, Steps 1–7, `AiSuggestionsSheet.tsx`)

| State | Component | Behavior | EN / AR Copy | Verified By |
|---|---|---|---|---|
| Story empty / short (`< 4` chars) | `StepStory` `TextArea` error | Inline error under Story field when requesting ideas | `ai.errorTooShort` | `phase8_ai_e2e.py` |
| AI loading & >10 s slow | `AiSuggestionsSheet` `Skeleton` + `InlineAlert` | 3 quiet skeleton rows + label; after 10 s adds `"This is taking longer than usual."` + real `Try again` | `ai.loading` + `status.takingLonger` | `AiSuggestionsSheet.tsx` |
| AI success / fallback | `AiSuggestionsSheet` hairline rows | Honest source caption (`Suggested by AI` vs `Suggested from your description`), never auto-applies | `ai.sourceAi` / `ai.sourceFallback` | `phase8_ai_e2e.py` |
| AI rate limit / unavailable / retry | `InlineAlert` (`ai-error-banner` / `ai-offline-alert`) | Real `Try again` action; offline automatically builds local fallback suggestions | `ai.errorRateLimited` / `ai.errorOffline` | `aiRecommendations.test.ts` |
| AI accepted / dismissed | `SuggestionRow` + `Toast` | Applied shows Check + `"Applied"` + Undo toast; Dismissed fades 150 ms + `"Suggestion dismissed."` Undo toast | `ai.acceptedBadge`, `ai.appliedToast`, `ai.dismissedToast` | `phase10_ux_polish.spec.ts` |
| Size empty / invalid / impossible | `StepSize` `TextField` error + `InlineAlert` | Disables `Continue` with explicit reason text; preserves last valid layout | `creator.err.invalidPhotoCount`, `creator.err.infeasibleLayout` | `creator.test.ts` |
| Size generating / valid | `StepSize` `FloorPlanThumbnail` | Synchronous deterministic layout + 1px ink floor-plan preview | `creator.sizeSummarySimple` / `creator.sizeSummaryWithCinema` | `layout.test.ts` |
| Theme metadata / preview / loading / corrupt / unknown (all 16) | `StepLook`, `ThemePreviewModal`, `loader.ts` | Skeleton while image loads, inline Retry on image error, 250 ms paper veil in 3D modal, automatic White Cube fallback + `InlineAlert` on corrupt/unknown ID | `creator.themePreviewError`, `walk.themeFallbackAlert` | `themeSystem.test.ts` |
| Photos empty / many / invalid / duplicate / oversized | `StepPhotos` `EmptyState`, `Toast`, queue tile | `"No pictures yet."` / `"لا صور بعد."`; windowed grid `> 60`; duplicate Toast; canonical `"This file type isn't supported."` / `"This file is too large."` / `"This picture didn't upload."` | `creator.uploadEmptyTitle`, `creator.uploadErr.*` | `creatorReliability.test.ts` |
| Photos compressing / progress / success / failure / retry / cancel | `StepPhotos` + `useCreatorUploads` | 2px bottom `ProgressBar`, fills green (`--om-success`) 600 ms on done then fades, Retry/Cancel/Remove per tile | `creator.uploadStatusProcessing`, `creator.uploadRetry` | `creatorReliability.test.ts` |
| Storage fallback / quota full | `CreatorWizard` `InlineAlert` + save status | Honest `"Saved on this device only"` + `storage-fallback-banner`; quota error exposes Retry without losing in-memory edits | `creator.storageFallbackNotice`, `creator.saveQuotaError` | `creatorReliability.test.ts` |
| Arrange empty / tray / no slots / incompatible / inspector empty | `StepArrange`, `ArtworkInspector` | Tap-to-place + drag + keyboard parity; incompatible slot inline alert; calm inspector empty message | `creator.slotIncompatible`, `creator.inspectorEmpty` | `creator.test.ts` |
| Words empty / EN & AR / 3D preview loading / font fallback / guestbook toggle | `StepWords`, `WallTextPreview3D` | Bilingual tabs never overwrite other language; lazy 3D preview pauses off-screen; font timeout falls back cleanly; guestbook Switch | `walls.previewLoading`, `walls.noFreeTextSlots` | `wallText.test.ts` |
| Share summary / publishing / waking / >10 s slow | `StepShare` + `usePublish` | Real count (`done` of `total`) with `ProgressBar` (never invented %); after 10 s shows `"This is taking longer than usual."` | `share.waking`, `share.publishing`, `status.takingLonger` | `StepShare.tsx` |
| Share success / copy failure / share cancel / publish failure | `StepShare` + `InvitationSeal` + `StatusLine` | `InvitationSeal` -> `AN INVITATION` -> Title -> Share/Copy; silent `AbortError`; honest `"Couldn't copy. Select the link and copy it."`; real Retry on publish error | `share.copiedToast`, `share.sharedDeviceToast`, `share.copyFailedMsg` | `sharingAndSeal.test.tsx` |
| Stop sharing / Delete everything | `StepShare` destructive `Dialog`s | Focuses `Cancel` initially; confirms before revoking/deleting; updates status banner | `share.stoppedMsg`, `share.deletedMsg` | `phase6_multiplayer_e2e.py` |

---

## 3. Guest (`apps/web/src/guest/GuestVisitView.tsx`)

| State | Component | Behavior | EN / AR Copy | Verified By |
|---|---|---|---|---|
| Waking & >10 s slow | `GuestVisitView` (`guest-waking-card`) | `OPENING` placard + `"Opening the museum…"` + `ProgressBar`; after 10 s switches to `"This is taking longer than usual."` + real `Try again` | `guest.wakingTitle`, `guest.wakingSlow` | `redesign.spec.ts` |
| Invalid / Expired / Revoked / Network error | `Card` (`guest-error-*`) | Single clear title + canonical sentence; `Try again` on offline | `"This link doesn't open a museum. Check it and try again."` / `"This invitation is no longer open. Ask for a new link."` | `phase6_multiplayer_e2e.py` |
| Passcode / Wrong / Rate limit | `Card` (`guest-passcode-form`) + `InlineAlert` | Shows `"That passcode isn't right."` (with remaining attempts when provided) or `"Too many tries. Wait a moment."`; plays `action_failed` / `error` haptic if enabled | `guest.passcodeWrong`, `guest.passcodeRateLimited` | `redesign.spec.ts` |
| Invitation Reveal | `om-invitation-card` + shared `InvitationSeal` | Same `InvitationSeal` as Creator Share card + `AN INVITATION` + Fraunces title + optional `From <name>` + `Enter the museum` | `guest.invitationPlacard`, `guest.giftOpenBtn` | `redesign.spec.ts`, `phase10_ux_polish.spec.ts` |
| Avatar loading / entering | `Suspense` + `CharacterCustomizer` | Quiet `ProgressBar` fallback; static WebP fallback if WebGL unavailable; 150 ms preview crossfade | `avatar.yourCharacter`, `avatar.fallbackNotice` | `avatarSystem.test.ts` |
| Media loading / unavailable | `TextureStreamManager` + `LookCloserModal` | BlurHash -> thumb -> 1K progressive stream; quiet unavailable fallback on failed media | `artwork.videoUnavailable`, `artwork.videoLoadFailed` | `artwork.test.ts` |
| Guestbook empty / failure | `GuestbookModal` | `"No messages yet. Write the first one."`; typed error alerts for disabled/full/rate-limited/invalid | `guestbook.empty`, `guestbook.err*` | `phase7_wall_texts_e2e.py` |
| Realtime connecting / reconnecting / unavailable | `MultiplayerHud` (`mp-connection-alert`) | Top-center `InlineAlert` with real `Reconnect` button; `"Reconnecting…"` | `mp.connecting`, `mp.reconnecting`, `mp.disconnectedOffline` | `phase6_multiplayer_e2e.py` |
| Voice unavailable / mic denied / failed | `MultiplayerHud` (`mp-voice-notice`) | `"Microphone access is off. You can still chat."`; text chat stays 100% open | `mp.voicePermDenied`, `mp.voiceQuota`, `mp.voiceUnavailable` | `phase6_multiplayer_e2e.py` |

---

## 4. Walk (`WalkDemo.tsx`, `MultiplayerHud.tsx`, `LookCloserModal.tsx`, `GuestbookModal.tsx`)

| State | Component | Behavior | EN / AR Copy | Verified By |
|---|---|---|---|---|
| Scene & theme loading | `om-walk-loading` overlay | Wordmark + `"Preparing the rooms"` + `ProgressBar`, fades 400 ms after first frame | `walk.preparingRooms` | `walk-stability-360.spec.ts` |
| Artwork streaming | `ArtworkLayer` + `TextureStreamManager` | BlurHash immediate -> thumb -> 1K near -> unload far | — | `artwork.test.ts` |
| Video loading / autoplay blocked / unsupported codec | `LookCloserModal` + `nearby-video-hud` | Muted `playsinline` start, explicit Play/Unmute/Retry, friendly unsupported-codec message | `artwork.videoPreparing`, `artwork.videoAutoplayBlocked`, `artwork.videoUnsupportedCodec` | `videoPipeline.test.ts` |
| Look Closer / Sculpture Closer | `LookCloserModal`, `SculptureCloserModal` | Pauses walk controls, Escape closes, returns focus cleanly | `artwork.placardNumber`, `walk.featurePlacard` | `allMapsWalkthrough.test.ts` |
| Partner left / reconnecting | `MultiplayerHud` partner chip & alert | Shows `"Waiting for your partner…"` or reconnect alert | `mp.waitingPartner`, `mp.partnerLeft` | `phase6_multiplayer_e2e.py` |
| Mic muted / live / denied | Top HUD Mic button + `mp-voice-notice` | Clear `MicOff` vs `Mic` icon + `aria-pressed`; denied shows `"Microphone access is off. You can still chat."` | `mp.voicePermDenied` | `phase6_multiplayer_e2e.py` |
| Hold hands incoming / waiting / holding / declined / expired | `MultiplayerHud` bottom chips & card | 150 ms chip fade + 15 s hairline countdown + gentle toasts (`declined`, `timeout`, `too_far`, `wall_blocked`, `rate_limited`) | `emote.incomingHold`, `emote.waitingFor`, `emote.holdingHands` | `emotesAndHoldHands.test.ts` |
| Revoked / Deleted mid-visit | `MultiplayerHud` `InlineAlert` (`danger`) | Clear danger alert with zero raw close codes (`4003`/`4004` translated to calm text) | `mp.disconnectedRevoked`, `mp.disconnectedDeleted` | `phase6_multiplayer_e2e.py` |
