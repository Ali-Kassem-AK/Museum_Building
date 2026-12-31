# Phase 12 — Backward Compatibility & Existing Museum Migration (`MIGRATION.md`)

**Core Honesty Statement:** Photographs uploaded under the Phase 11 pipeline (`<= 1024 px` JPEG `q=0.84`) had their higher-resolution source pixels permanently discarded at upload time. **Lost resolution cannot be recovered algorithmically without fabricating details** — and Our Museum strictly refuses to use generative AI upscalers on personal memories.

Instead, Phase 12 guarantees **100% seamless backward compatibility** for every existing museum AND provides a **non-destructive, zero-rebuilding Replace Photo flow** so museum owners can re-supply originals for any legacy photo while preserving its wall slot, caption, frame style, favorite status, voice note, layout, wall texts, guestbook, and share link.

---

## 1. Backward Compatibility Invariants (Zero Breaking Changes)

| Component | Phase 11 Museum Behavior on Phase 12 Code | Verified By |
|---|---|---|
| **Museum JSON & Zod Schema** (`packages/shared/src/museum.ts`, `museum.schema.json`) | Every new field (`variants[].key: "master"`, `mimeType`, `sizeBytes`, `masterWidth`, `masterHeight`, `hasAlpha`, `pipelineVersion`) is **strictly optional**. Legacy Phase 11 museum JSON validates without modification. | `apps/web/test/phase12ArtworkQuality.test.ts` (legacy doc validation test), `pnpm run validate` |
| **Cloudflare D1 Database** (`apps/api-edge`) | **Zero destructive or structural D1 migrations required.** Existing `museums`, `media_objects`, and `share_links` rows work identically. `requiredVariantsForMuseum()` requires `"master"` **only** when the artwork explicitly declares `"master"` in `media.variants`. | `apps/api/test/phase12MediaMaster.test.ts`, `apps/api-edge` 23/23 tests |
| **Existing Thumbnails & 1K Images** | Continue loading via signed `X-Media-Token` with full Phase 12 rendering fixes (`fog: false`, mipmaps, anisotropy, crisp MSAA on medium phones). | `apps/web/test/phase12ArtworkQuality.test.ts` |
| **Missing `master` Detection (`localMediaResolver.ts`, `LookCloserModal.tsx`)** | `mediaResolver.hasVariant(artwork, "master")` cleanly checks `artwork.media.variants`. When absent, Look Closer renders `large` directly with zero failed `404` network calls and displays its honest `naturalWidth × naturalHeight` (never claiming `"HD"` or `"4K"`). | `apps/web/test/phase12ArtworkQuality.test.ts`, Playwright `phase12-artwork-quality.spec.ts` |
| **Existing Share Links & Passcodes** | 100% preserved; share tokens, passcodes, expiry, and guestbook entries remain untouched. | `apps/api-edge` 23/23 tests |
| **Old Cached Clients** | An older client loading a Phase 12 museum ignores optional `"master"` / `pipelineVersion` fields and continues displaying `thumb` and `large` (`2048 px` WebP/JPEG decodes natively in all modern browsers). | Contract additive-only audit |

---

## 2. Non-Destructive "Replace Photo" Flow for Museum Owners

Owners who want to upgrade legacy `<= 1024 px` photographs (or swap any photograph) can upgrade individual memories in place without rebuilding the museum:

1. **Where Available:**
   - **Step 4 — Photos (`StepPhotos.tsx`):** Overflow menu -> `Replace photo`.
   - **Step 5 — Arrange (`ArtworkInspector.tsx`):** Direct `Replace photo` button + honest stored resolution readout (e.g., `768×1,024`) + calm, non-alarmist upgrade note whenever a photo was saved at `<= 1024 px` under the older pipeline (`"Saved at a smaller size earlier. Replace with the original file for sharper walls and zoom."`).
2. **Safe Atomic Execution (`uploadPipeline.ts` `executeReplaceArtworkJob` + `draftController.ts` `replaceArtworkMedia`):**
   - Processes the new original file through the full Phase 12 pipeline (`512 px` `thumb`, `2048 px` `large`, conditional `<= 4096 px` `master`, EXIF/GPS stripped).
   - Writes the new blobs under a **fresh `localBlobKey` first** — **never deleting the old working blobs before verification succeeds**.
   - Preserves **100% of existing artwork metadata**: `id`, `slotId` (exact wall placement), `caption`, `frameStyle`, `isFavorite`, `voiceNote`, room arrangement, wall texts, theme, and museum seed.
   - Updates `aspectRatio`, `width`, `height`, `masterWidth`, `masterHeight`, `hasAlpha`, `pipelineVersion: 2`, and `blurhash`.
3. **Rollback / Undo & Safe Quota Cleanup:**
   - Pushes cleanly onto `BoundedHistory`, so **Undo (`Ctrl/Cmd+Z`) restores the exact prior photo immediately** because old local blobs are retained until draft finalization/cleanup.
   - On republish (`PUT /api/museums/:id`), the existing atomic backend pruner (`apps/api/src/core/service.ts`) replaces the obsolete KV objects **only after the new `thumb`, `large`, and `master` objects are finalized and committed in D1**, avoiding duplicate storage while preserving rollback safety.
   - Idempotent and resumable: replacing a photo can be done one photo at a time or across multiple sessions via IndexedDB draft autosave.

---

## 3. Automated Verification

- **Unit (`apps/web/test/phase12ArtworkQuality.test.ts`):** Verifies legacy Phase 11 `MuseumSchema` acceptance, `hasVariant("master") === false`, non-destructive `replaceArtworkMedia()` preserving `slotId`/`caption`/`frameStyle`/`isFavorite`/`voiceNote`, and `Undo` restoring the previous photo cleanly.
- **Playwright E2E (`tests/playwright/phase12-artwork-quality.spec.ts`):** Walks through Creator Wizard upload -> `StepArrange` -> `ArtworkInspector` -> `Replace photo` -> verifies resolution updates cleanly while caption, frame style, and wall placement stay intact.
