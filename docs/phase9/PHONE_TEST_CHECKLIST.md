# Phase 9 — Physical Phone Verification Checklist (`docs/phase9/PHONE_TEST_CHECKLIST.md`)

> **Honesty notice:** Automated Phase 9 checks ran in headless Chromium/Playwright (emulated mobile viewports + 4× CPU / Slow 4G Lighthouse throttling). Physical iOS Safari and mid-range Android Chrome checks remain **NOT TESTED** until verified on real handsets using this checklist.

## Target Devices
- [ ] **Mid-range Android Chrome** (4 GB RAM or less, cellular 4G/5G)
- [ ] **iPhone iOS Safari** (current iOS, cellular 4G/5G, silent switch both on and off)

## 1. First Load & Performance Tiers
- [ ] Open `https://aliiis-museum-web.static.hf.space` over mobile data — interactive in `< 6 s`, zero layout jump.
- [ ] Enter a 40-photo museum (`#create` -> `Walk it in 3D` or `#visit/<token>`) and open Menu -> **Graphics**:
  - [ ] Verify **Auto** selects smooth low-tier DPR/Lambert settings on `<= 4 GB` Android and stays `>= 30 FPS`.
  - [ ] Switch between **Smooth** and **Detailed** — scene updates cleanly without WebGL context loss.
  - [ ] Rotate phone between **Portrait** and **Landscape** — museum stays walkable in both orientations without clipping or stuck joystick.

## 2. All 16 Themes (Look Step, 3D Preview, 360° Stability & Walk)
- [ ] In **Step 03 · Look**, scroll all 16 theme cards (including **Turkish Palace / القصر التركي**) in **English** and **Arabic (RTL)**:
  - [ ] Previews match the actual 3D room entered (hero statue/fountain, columns, architecture, and artworks visible).
  - [ ] Search bar (EN & AR, e.g. `turkey` / `تركيا`), category tabs (`All / Classic / Modern / Cultural / Dreamy`), and empty-search reset work cleanly with one thumb.
- [ ] Tap **Preview in 3D** — full-screen preview opens cleanly; prev/next arrows crossfade through the `#F7F4EE` veil; tapping **Use this theme** preserves photos, captions, and wall texts.
- [ ] Inside a museum, spin 360° forward and back, look up/down, walk through all rooms, and return to the entrance — confirm **zero vanishing statues, props, frames, or architecture** and tap a sculpture to verify its EN/AR `"inspired by"` placard & close-up orbit.
- [ ] Verify the **2026-12-27 layout & movement polish** on at least Moroccan Riad and Egyptian Temple:
  - [ ] At spawn, you face a clear `~2 m` corridor toward framed artworks with no objects blocking the walkway or hiding any photo.
  - [ ] Walk directly across center floor rugs (e.g. Moroccan Riad) and through every doorway — zero invisible blocks, smooth sliding along wall/prop edges, and wall mirrors/doors sit flush against bare walls.
  - [ ] Walk up to the Egyptian Temple guardian colossi, sphinx, and seated scribe — verify clean heads/faces with no clipping geometry.
- [ ] Switch across 10+ themes consecutively — zero crash, zero WebGL context loss, flat memory.
- [ ] Tap into the museum and confirm ambient WebAudio starts only after tap, respects the Menu volume slider & mute switch, ducks when speaking on voice chat, and pauses when switching apps/tabs.

## 3. Avatars (Creator & Guest)
- [ ] Open **Your character** from Step 07 Share and from Walk **Menu**:
  - [ ] 3D turntable occupies ~45% of phone height; dragging rotates smoothly without scrolling the page.
  - [ ] Tapping **Skin** and **Hair** zooms to head over ~300 ms; **Presets** and **Outfit** pull back to full body.
  - [ ] Test **Male** & **Female** bases, all 6 presets, skin/hair/outfit swatches, and **Hijab (`f-hijab`)** with custom hijab color picker.
- [ ] Publish and open `#visit/<token>` on the **second physical phone**:
  - [ ] Guest unwraps invitation -> lands on Character screen with a preset pre-selected -> one tap on **Enter the museum** enters immediately.
  - [ ] Both phones see the exact same theme and each other's customized avatar & name.
  - [ ] Toggle Airplane Mode off/on on Guest phone -> reconnects automatically and keeps customized avatar.

## 4. Emotes & Hold Hands (Two Physical Phones)
- [ ] Open **Reactions** from Menu (and test long-press Menu shortcut):
  - [ ] Bottom sheet stays compact (`<= 40%` height) with 3×2 grid of `72 px` tiles.
  - [ ] Trigger **Wave**, **Heart** (verify 3 rising 3D oxblood hearts, zero emoji), **Happy**, **Dance**, and **Sit** (test within 0.6 m of a bench AND on open floor; verify walking triggers smooth 350 ms stand-up).
- [ ] Test **Hold hands**:
  - [ ] Farther than 1.6 m -> Hold hands tile disabled with `"Move closer"` / `"اقترب أكثر"`.
  - [ ] Move within 1.6 m -> Request -> Requester sees `"Waiting for {name}"` + Cancel; Receiver sees non-blocking bottom card with 15 s hairline countdown + `Accept` / `Not now`.
  - [ ] Test **Not now** decline toast, then **Accept** -> arms reach toward shared midpoint while walking together -> walk `> 2.2 m` apart for `> 0.8 s` -> auto-releases gently; test **Let go** chip.

## 5. Arabic (RTL) & Voice Coexistence
- [ ] Switch to **العربية** — every Phase 9 label matches Section 9 glossary, digits remain Western (`0-9`), zero emoji, zero `!`, RTL mirrors cleanly.
- [ ] Join live voice chat while holding hands and triggering emotes — audio remains clear, theme music ducks to 30%, zero console errors.
