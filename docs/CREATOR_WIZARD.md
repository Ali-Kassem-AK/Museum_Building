# Creator Wizard (Phase 4) — Run & Test Guide

## Overview

The Creator Wizard (`#create`) lets a non-technical creator build a themed 3D museum locally on their phone or desktop and walk through the real 3D museum with their uploaded photos, videos, frames, captions, and voice notes.

- **Local-only in Phase 4:** Drafts and processed media Blobs are saved privately in the browser's IndexedDB (`our-museum-creator-v1`). No media is sent to any server, logged, or placed in URLs. If IndexedDB is unavailable, blocked, or fails to open (`SecurityError` / `onblocked` / `onerror`), `ResilientCreatorStorage` automatically falls back to session-only in-memory storage and displays an honest localized notice rather than claiming persistent device saving.
- **Reliability & media lifecycle:**
  - `UploadSessionCoordinator` + `executeUploadJob()` (`apps/web/src/creator/uploadPipeline.ts`) use a monotonic session token and per-item `AbortController`s so `Start Fresh` or queue removal aborts in-flight work immediately and cleans up any partially written Blobs on cancel, obsolescence, storage failure, or late duplicate.
  - `CreatorDraftController` (`apps/web/src/creator/draftController.ts`) executes all draft, history, and upload-commit transitions synchronously outside React state updaters so React `<StrictMode>` double-invocation never causes duplicate history entries, double Undo/Redo, or stale async upload overwrites.
  - Reference-aware media GC (`apps/web/src/creator/mediaGc.ts`) preserves artwork and voice-note Blobs while reachable from the current draft or any retained `BoundedHistory` Undo/Redo snapshot, and reclaims unreachable Blobs once history evicts them, a redo branch is discarded, or the user starts fresh.
  - Voice-note and pre-3D-preview saves (`apps/web/src/creator/creatorPersistence.ts`) catch storage/quota errors cleanly without unhandled rejections, never attach voice metadata before the Blob write succeeds, and warn honestly if saving before 3D preview fails.
- **Phase 5 integration seam:** All persistence flows through `CreatorStorageAdapter` (`apps/web/src/creator/storageAdapter.ts`) and 3D playback flows through `ArtworkMediaResolver` (`apps/web/src/creator/localMediaResolver.ts`), allowing Phase 5 to plug in signed-URL uploads and remote museum saving without rewriting wizard screens.

## Running Locally

```bash
pnpm install
pnpm run build:packages
pnpm --filter @our-museum/web dev
```

Open `http://localhost:5173/#create` (or click **Build Your Own Museum ✨** from Home).

To test the production bundle locally:

```bash
pnpm run build
pnpm --filter @our-museum/web preview
```

Open `http://localhost:7860/#create`.

## Wizard Steps

1. **Story (`StepPurpose`):** Free-text museum story/occasion + optional title (EN + AR).
2. **Size (`StepSize`):** Free-typed exact photo count (`0–500`), Yes/No video toggle + exact video count (`1–100`). Zero preset buckets; live validation against `@our-museum/layout`.
3. **Theme (`StepTheme`):** 5 `ThemePackSchema`-validated themes with optional rule-based keyword suggestions derived from the story text.
4. **Memories (`StepUpload`):** Multi-select phone gallery/file picker + drag-drop, MIME/size/dimension validation, client-side 1K & 256px compression, guaranteed EXIF/GPS stripping, duplicate detection, progress hearts, cancel & retry.
5. **Arrange (`StepArrange` + `ArtworkInspector`):** Interactive top-down SVG floor plan on real Phase 2 `MuseumLayout.slots`, drag-and-drop + mobile-safe tap-to-place/swap, unassigned tray, 4 deterministic auto-arrange modes (`date`, `color`, `story`, `shuffle`) with confirmation preview, 6 frame styles, caption, favorite toggle, optional voice note (`<= 60 s`), and bounded Undo/Redo (`40` steps, `Ctrl/Cmd+Z` / `Ctrl/Cmd+Y`).
6. **Walk 3D (`StepPreview`):** Enters the real Phase 1 + Phase 2 + Phase 3 3D scene with the creator's uploaded memories, frames, captions, and voice notes; **Exit** returns cleanly to `#create` with the draft preserved.

## Running Automated Tests

```bash
pnpm run validate
pnpm run lint
pnpm run typecheck
pnpm run test
pnpm run build
```

Phase 4 test suites live in:
- `apps/web/test/creatorMedia.test.ts` (validation, EXIF/GPS binary stripping, dominant color, IndexedDB/memory storage, recovery)
- `apps/web/test/creatorArrange.test.ts` (slot placement/swapping/rejection, capacity, all 4 deterministic auto-arrange modes)
- `apps/web/test/creatorWizard.test.ts` (theme pack schema validation, bounded history, voice fallback, EN/AR rendering, real 3D preview handoff)
- `apps/web/test/creatorReliability.test.ts` (upload lifecycle races & partial-Blob cleanup, reference-aware Undo/Redo media GC, IndexedDB open-failure/blocked/quota fallback honesty, transactional voice-note & preview persistence failures)
