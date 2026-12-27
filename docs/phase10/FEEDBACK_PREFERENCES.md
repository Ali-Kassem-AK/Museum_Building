# Phase 10 — Feedback, Sounds, Haptics & Micro-Interactions (`docs/phase10/FEEDBACK_PREFERENCES.md`)

## 1. Preferences (`om.feedback.v1`)
Stored locally in `localStorage` under `om.feedback.v1` (with in-memory fallback if storage is unavailable):
```json
{ "version": 1, "sounds": false, "volume": 0.5, "haptics": false }
```
- **Both Interface sounds and Vibration default strictly OFF.**
- Strictly separate from gallery ambient music, footsteps (`ThemeAudioEngine`), and LiveKit voice chat.
- Exposed via `FeedbackPreferencesSection` (`apps/web/src/components/FeedbackPreferencesSection.tsx`) with hairline rows inside both **Walk Menu Sheet** and **GuideSheet footer**:
  - Switch: `Interface sounds` / `أصوات الواجهة`
  - Range slider (44 px tall, shown only when sounds are ON): `Volume` / `مستوى الصوت`
  - Switch: `Vibration` / `الاهتزاز` (disabled with `Not available on this device` / `غير متاح على هذا الجهاز` when `navigator.vibrate` is unavailable)

## 2. Procedural Web Audio UI Sounds (`apps/web/src/lib/feedback.ts`)
- Soft, woody, short synthesis through a shared `3 kHz` low-pass `BiquadFilterNode` capped at **`-18 dBFS`** (`~0.1259` linear gain) multiplied by user volume.
- Strict lifecycle: `AudioContext` is created/resumed only inside a user gesture, suspended automatically when `document.hidden` becomes true, and closed cleanly via `disposeFeedbackAudio()` on unmount.
- `300 ms` global cooldown prevents repeats; batch uploads trigger `uploads_complete` once per batch.
- Zero sound on hover, ordinary navigation buttons, autosave, or typing.

| Event | Recipe |
|---|---|
| `photos_chosen` | Sine `523 Hz`, `60 ms` |
| `uploads_complete` | Triangle `523 Hz` (`70 ms`) then `659 Hz` (`70 ms`) |
| `artwork_placed` | Band-pass filtered woody noise tap, `30 ms` |
| `published` | Triangle `392`, `523`, `659 Hz`, `90 ms` each, `40 ms` apart |
| `link_shared` | Sine `659 Hz` (`50 ms`) then `784 Hz` (`50 ms`) |
| `action_failed` | Triangle `220 Hz`, `120 ms` |

## 3. Haptics (`apps/web/src/lib/feedback.ts`)
- Patterns (ms): `select: 10`, `place: 15`, `success: [15, 60, 15]`, `error: [30, 50, 30]`.
- Never fires when `document.hidden`, while walking, or while dragging.
- **Honesty note:** `navigator.vibrate()` returning `true` does not prove a physical motor vibrated; real-phone vibration hardware remains **NOT TESTED**.

## 4. Micro-Interactions & `StatusLine`
- Motion tokens locked to `enter: 200 ms`, `exit: 150 ms`, `press: 80 ms`, `cubic-bezier(0.2, 0, 0, 1)` (`opacity` and `transform` only; instant `0 ms` under `prefers-reduced-motion: reduce` and `html[data-low-end="true"]`).
- `Button` press: `translateY(1px)` + darker token over `80 ms`.
- Theme card selected: `MatFrame` image settles `1.01 -> 1`, check mark fades in over `150 ms`.
- Photo thumbnail: `img.decode()` then `180 ms` fade; completed upload fills 2 px line to `--om-success` for `600 ms` then fades.
- Arrange drag: `scale(1.04)` lift, `accent-soft` drop target, `150 ms` settle.
- Undo / Redo: quiet `StatusLine` (`aria-live="polite"`) displays `"Undone"` / `"تم التراجع"` (or `"Redone"` / `"تمت الإعادة"`) for `2 s`.
- AI suggestion: applied shows check + `"Applied"`; dismissed fades `150 ms` + `"Suggestion dismissed."` Toast with real `Undo` restore.
- Avatar change: `150 ms` preview crossfade on `.om-avatar-stage-inner`.
- Hold hands: `150 ms` chip fade + live `15 s` hairline countdown.
