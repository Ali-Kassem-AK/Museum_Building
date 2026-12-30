# Phase 12 — Physical Device Manual Test Checklist (`MANUAL_TESTS.md`)

**Status of Physical Hardware Verification:** **`PENDING / NOT TESTED`**  
*(Automated Chromium, Firefox, WebKit, emulated mobile profiles, Slow 4G throttling, and 30-minute soak tests passed locally; real physical Android/iOS GPU, touch gesture, thermal, battery, and cellular handoff verification must be executed on real handsets by the supervisor.)*

**Live URL:** `https://aliiis-museum-web.static.hf.space/`

---

## 1. Devices Recommended for Verification

1. **Weak Android phone** (2–3 GB RAM, budget GPU, Android Chrome)
2. **Mid-range Android phone** (4–6 GB RAM, Snapdragon 6xx/7xx or Helio/Exynos mid-tier, Android Chrome — landscape & portrait)
3. **High-end Android phone** (8+ GB RAM, flagship Adreno/Mali GPU, Android Chrome)
4. **iPhone** (iOS Safari — recent iPhone SE / 12–16)

---

## 2. Step-by-Step Verification Checklist

### A. Upload & High-Resolution Pipeline (`#create`)
- [ ] **High-res camera photo upload:** Pick 5–10 real `12 MP` (`3024×4032`) portrait/group photos with faces, hair, and fine text (plus 1 transparent PNG if available). Confirm upload completes smoothly with no browser tab crash or freeze.
- [ ] **HEIC test on iPhone Safari vs Android Chrome:** On iPhone Safari, verify native photo library selection works seamlessly; on any browser without HEIC decoding, verify a calm, helpful message appears instead of a broken grey frame.
- [ ] **Step 5 (`Arrange`) — Honest Resolution & Replace Photo:** Tap an uploaded photo -> confirm the inspector displays its real pixel dimensions (e.g., `3,024×4,032`) with no fake `"HD"` or `"4K"` badges.
- [ ] **Legacy Museum Replace Photo:** Open an existing museum created before Phase 12 -> tap a legacy photo (`<= 1024 px`) -> verify the calm upgrade note appears -> tap **Replace photo** -> upload the original photo -> verify the caption, frame style, wall slot, and voice note stay untouched -> tap **Undo** and verify the previous photo restores cleanly.

### B. 3D Wall Sharpness, Colors & Angles (`#visit/<token>` or Walk Preview)
- [ ] **Mid-range Android (`4 GB` RAM) antialiasing & sharpness:** Walk in landscape AND portrait mode. Verify pillars, gold frames, and doorway arches are smooth (no jagged stair-stepping) and nearby portraits look crisp on faces, eyes, and clothing.
- [ ] **Oblique angle sharpness:** Stand 2–3 m from a wall and look down the corridor at a 45°–65° angle. Verify nearby wall photographs stay sharp without muddy oblique smear (`4×/8×/16×` anisotropic filtering).
- [ ] **Faithful colors across dark & bright themes:** Test at least **White Cube**, **Moroccan Riad**, **Starry Night**, and **Egyptian Temple**. Verify photographs do not look milky/fog-washed or darker than the close-up viewer.
- [ ] **No permanent blurry placeholders:** Walk into a new room and stop for 2–3 seconds. Verify visible nearby frames sharpen from BlurHash -> crisp wall texture (never stuck on BlurHash).
- [ ] **Weak Android smoothness:** On a 2–3 GB phone, walk through 5+ rooms in a 50-photo museum. Verify smooth movement (`~30 FPS` target), no thermal freeze, and no WebGL crash; verify focal straight-ahead photographs still look clean (`1024 px` wall).

### C. Close-Up Photo Viewer (`Look Closer`)
- [ ] **Progressive `large -> master` load:** Tap any high-res photograph on the wall. Verify it opens immediately with the wall version visible (zero blank flash), subtly upgrades to the full `3024×4032` master, and displays the honest pixel dimensions (`3,024×4,032`).
- [ ] **Mobile pinch-to-zoom & pan:** Pinch smoothly from `1×` to `4×` on iPhone Safari and Android Chrome. Drag to pan around faces/text; verify panning stays smoothly clamped to image bounds and the 3D museum behind does **not** move or scroll.
- [ ] **Double-tap & Reset zoom:** Double-tap to zoom in (`2.5×`), double-tap again (or tap **Reset zoom**) to return to `1×`. Verify swipe-down-to-close is disabled while zoomed (`> 1×`) and works cleanly at `1×`.
- [ ] **Orientation rotation:** Rotate phone from portrait to landscape (and back) while zoomed in Look Closer. Confirm the image stays centered/clamped with no clipping or stuck offsets.
- [ ] **Arabic RTL check:** Switch language to Arabic (`العربية`). Verify Look Closer buttons, zoom readout, and Replace Photo UI mirror cleanly with zero text truncation or overflow.

### D. Network, Multiplayer & Endurance
- [ ] **Cellular / Slow 4G test:** Switch off Wi-Fi (real 4G/3G cellular). Open a 50-photo museum. Confirm the gallery becomes walkable quickly without downloading 4K masters up front, and the focal photo ahead sharpens within a few seconds.
- [ ] **Wi-Fi -> Cellular handoff & Offline recovery:** Turn Airplane Mode ON while inside the museum -> tap a new photo in Look Closer -> verify a calm offline error with Retry appears (keeping any loaded image visible) -> turn Airplane Mode OFF -> tap Retry -> confirm photo loads cleanly.
- [ ] **Two-phone multiplayer + voice:** Walk together from two physical phones (Android + iPhone if available) with LiveKit voice active while opening/closing Look Closer and switching rooms. Confirm zero movement/voice regression.
- [ ] **30-minute physical endurance check:** Walk around a 50-photo museum and open/close 20+ photos over 30 minutes on a real phone. Record subjective FPS smoothness, phone warmth (cool / warm / hot), battery drop %, and any Safari Jetsam tab reload or WebGL context loss.

---

## 3. Recording Sheet (Fill After Physical Testing)

| Device Model & OS / Browser | Tier Detected | Subjective FPS (Walk) | Oblique Wall Sharpness | Look Closer Pinch/Pan & Master | Thermal / Battery (30 min) | Pass / Issues |
|---|---|---|---|---|---|---|
| Weak Android: | | | | | | |
| Mid-range Android: | | | | | | |
| High-end Android: | | | | | | |
| iPhone Safari: | | | | | | |
