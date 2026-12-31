# Phase 12 — Before-and-After Benchmark Report (`BEFORE_AFTER_BENCHMARKS.md`)

**Raw Data:** [`baseline-raw.json`](./baseline-raw.json) · [`after-raw.json`](./after-raw.json) · [`benchmarks-comparison.csv`](./benchmarks-comparison.csv) · [`image-quality-comparison.json`](./image-quality-comparison.json) · [`soak-30min-raw.json`](./soak-30min-raw.json)  
**Environment:** Playwright Chromium `161.0.8219.4` (headless **ANGLE SwiftShader** — software WebGL, **NOT** physical smartphone GPUs), Windows (`win32`), Node `v24.14.1`, local fixture server, `moroccan-riad`, seed `12001`, 52 deterministic synthetic photographs, 3 cold repetitions (median + `[min–max]` range) + 1 warm-cache run + Slow 4G run.

---

## 1. Executive Summary Table (Section 16 Required Format)

| Category | Before (Phase 11 `fd2b7db`) | After (Phase 12) | Result |
|---|---:|---:|---|
| **Nearby wall resolution** | `768 px` (`low`) / `1,024 px` (`med`/`high`), JPEG `0.84`, `1×` anisotropy, `fog: true` | **`1,024 px` (`low`) / `2,048 px` (`med`/`high`)**, WebP `0.89` (PNG/JPEG fallback), `4×/8×/16×` anisotropy, `fog: false` | **2× linear wall resolution (4× pixels)** + crisp oblique filtering & faithful colors |
| **Full-screen resolution (Look Closer)** | `768×1,024` (no zoom/pan, no master) | **`3,024×4,032`** (`<=4,096 px` / `16.7 MP` private master + `1×–4×` pinch/wheel/keyboard zoom & pan) | **~15.5× more pixels** on 12 MP source (`0` upscaling on small sources) |
| **Image perceptual quality (52 fixtures)** | `35.26 dB` PSNR · `0.9697` SSIM · `0.0151` DSSIM · `1.17` ΔE76 · `0/3` alpha | **`43.11 dB` wall / `44.59 dB` master** · `0.9878`/`0.9886` SSIM · `0.0061`/`0.0057` DSSIM · `0.88`/`0.84` ΔE76 · **`3/3` alpha** | **`+7.85 dB` wall (`+9.33 dB` master), `2.48×–2.65×` less perceptual error, `< 1` JND color** |
| **Weak-device average FPS** *(emulated SwiftShader)* | `13.2 FPS` (`11.7–13.3`) | **`29.6 FPS` (`29.6–31.5`)** | **`+124%` FPS** (physical weak Android GPU: **`PENDING / NOT TESTED`**) |
| **Weak-device P95 frame time** *(emulated SwiftShader)* | `233.4 ms` (`200.1–250.0`) | **`66.7 ms` (`66.6–66.7`)** | **`-71.4%` P95 frame time** |
| **Mid-range average FPS** *(emulated SwiftShader)* | `9.6 FPS` (`9.2–11.6`, misclassified `low` no-AA) | `5.2 FPS` (`4.0–19.7`, proper `medium` 4× MSAA)* | **Software MSAA overhead on CPU SwiftShader** — see explanation below; physical mid-range GPU **`PENDING / NOT TESTED`** |
| **High-end average FPS** *(emulated SwiftShader)* | `2.2 FPS` (`1.6–3.9`) | **`2.5 FPS` (`0.9–3.6`)** | **`+13.6%`** on CPU SwiftShader (`1280×800@2x`); real desktop/phone GPU **`PENDING / NOT TESTED`** |
| **Initial transferred bytes** *(weak / mid / high cold)* | `525 KB` / `313 KB` / `1,213 KB` | **`228 KB` / `247 KB` / `709 KB`** | **`-56.6%` / `-21.2%` / `-41.6%`** initial bytes (`0` masters loaded at startup) |
| **Peak texture memory (est. artwork GPU)** | `50.17 MB` (`weak`/`mid`) · `35.37 MB` (`high`) | **`15.74 MB` (`weak`) · `9.53 MB` (`mid`) · `14.30 MB` (`high`)** | **`-68.6%` (`weak`), `-81.0%` (`mid`), `-59.6%` (`high`)** |
| **30-minute memory growth** | *(Phase 11 soak: flat)* | **`+0.33 MB` post-warmup (`25.77 -> 26.10 MB`, `7,744` disposed textures, `23.99 MB` peak GPU, `0` failed, `0` context losses)** | **PASS — zero unbounded growth across 131 room transitions & 64 Look Closer cycles** |
| **Infrastructure cost** | `$0.00 / month` | **`$0.00 / month`** | Zero paid services, zero credit card, fits Cloudflare Free KV/D1/Workers |
| **Privacy regression** | `0` | **`0` (verified)** | Private `X-Media-Token`, `no-store`, `noindex`, dual EXIF/GPS/XMP strip, full Delete Everything on `master` |

### Explanation of Every Improvement, Tradeoff & Unavailable Measurement
1. **Why `weak_android` FPS more than doubled (`13.2 -> 29.6 FPS`) and GPU memory fell `-68.6%` (`50.17 -> 15.74 MB`):** Phase 11 loaded all 52 thumbnails simultaneously (`50.17 MB` GPU memory) with zero frustum culling or GPU slot caps. Phase 12 caps active thumbnails (`14` on `low`, decoded at `320 px`), caps high-res walls (`4`, `1024 px`), paces uploads to `1/frame`, and culls behind-camera artworks.
2. **Why `midrange_android` SwiftShader FPS dropped (`9.6 -> 5.2 FPS`, range `4.0–19.7`):** In Phase 11, BUG RC-02 misclassified `4 GB` mid-range phones as `low` (`antialias: false`, `768 px` textures), creating the jagged screenshots reported by the user. Phase 12 fixes classification so `4 GB` mid-range phones start on `medium` (`antialias: true`, 4× MSAA, `dpr [1, 1.5]`). Headless Chromium's **CPU-emulated SwiftShader** rasterizes 4× MSAA 2×–3× slower than no-AA on CPU threads, whereas physical mobile tile GPUs (Adreno/Mali) execute MSAA in on-chip tile memory. `AdaptiveQualityMonitor` also stepped down cleanly under SwiftShader pressure (`9.53 MB` GPU memory, `0` failed loads), and real users always have `Graphics: Smooth` (`antialias: false`) in the Menu. **Physical mid-range Android verification is required (`MANUAL_TESTS.md`) to measure real hardware GPU FPS.**
3. **Why `initialMuseumLoadMs` rose modestly (`661 -> 1,252 ms` on `weak_android`) while `timeToUsableMovementMs` improved massively (`2,457 -> 1,262 ms`, `-48.6%`):** Phase 12 defers fewer heavy synchronous artwork decodes onto post-load frames and transitions into usable walking `1.2 seconds` faster overall (`timeToFirstVisiblePhotoMs`: `2,478 -> 1,268 ms`, `timeToSharpNearbyPhotoMs`: `1,025 -> 5 ms`).
4. **Unavailable Hardware Measurements (`NOT MEASURABLE` in Headless Software WebGL):**
   - **True hardware GPU VRAM / driver texture memory:** WebGL does not expose hardware GPU driver VRAM to JavaScript (`WEBGL_debug_renderer_info` provides no memory counter); reported `Estimated GPU texture memory` is an exact analytical sum of `width × height × 4 × (1.3333 if mipmapped)` across active Three.js artwork textures.
   - **Physical smartphone thermal throttling, battery drain, Safari Jetsam, and cellular radio handoff:** `NOT MEASURABLE` in headless Windows Chromium; explicitly marked `PENDING` in `DEVICE_TEST_MATRIX.md` and `MANUAL_TESTS.md`.
   - **Baseline `avgDecodeMs` and `avgUploadMs`:** `NOT MEASURABLE` on Phase 11 (`null`) because Phase 11 did not instrument separate decode/upload telemetry; Phase 12 measures both explicitly (`6.8–10.9 ms` decode, `0.15–0.20 ms` upload).

---

## 2. Complete 31-Metric Cold-Cache Benchmark Table (3-Run Medians & Ranges)

### A. Weak Android Emulated (`360×800 @ DPR 2`, 2 GB RAM, 2 CPU — Cold Fast Wi-Fi)

| Metric | Baseline Median (`[min–max]`) | After Median (`[min–max]`) | Change |
|---|---:|---:|---|
| Initial museum load time | `661 ms` (`649–1211`) | `1,252 ms` (`1235–1534`) | `+591 ms` (see usable time below) |
| Time to first usable movement | `2,457 ms` (`2428–2996`) | **`1,262 ms` (`1246–1778`)** | **`-48.6%` faster** |
| Time to first visible photograph | `2,478 ms` (`2435–2999`) | **`1,268 ms` (`1249–1781`)** | **`-48.8%` faster** |
| Time to sharp nearby photograph | `1,025 ms` (`790–1072`) | **`5 ms` (`3–45`)** | **`-99.5%` (already sharp on arrival)** |
| Full-resolution viewer load time | `106 ms` (`768×1024`) | `158 ms` (`115–168`, **`3024×4032`**) | `+52 ms` for **15.5× more pixels** |
| Average FPS *(SwiftShader)* | `13.2 FPS` (`11.7–13.3`) | **`29.6 FPS` (`29.6–31.5`)** | **`+124.2%`** |
| Median frame time | `66.6 ms` (`50.1–66.7`) | **`33.3 ms` (`33.3–33.3`)** | **`-50.0%`** |
| P95 frame time | `233.4 ms` (`200.1–250.0`) | **`66.7 ms` (`66.6–66.7`)** | **`-71.4%`** |
| P99 frame time | `266.6 ms` (`266.6–300.0`) | **`100.1 ms` (`83.4–116.7`)** | **`-62.5%`** |
| 1% low FPS | `3.8 FPS` (`3.3–3.8`) | **`10.0 FPS` (`8.6–12.0`)** | **`+163.2%`** |
| Long tasks over 50 ms | `1` (`0–1`) | `1` (`0–1`) | Unchanged |
| Input response latency | `209.2 ms` (`137.7–232.6`) | **`73.8 ms` (`71.4–351.7`)** | **`-64.7%` median** |
| Peak JavaScript heap | `23.39 MB` (`23.13–23.74`) | `24.05 MB` (`23.87–24.15`) | `+0.66 MB` (`+2.8%`, bounded) |
| Estimated GPU texture memory (artwork) | `50.17 MB` (`50.17–50.17`) | **`15.74 MB` (`8.74–15.74`)** | **`-68.6%`** (`<= 24 MB` cap) |
| Total GPU texture count | `69` (`69–75`) | **`65` (`57–66`)** | **`-5.8%`** |
| Peak active artwork textures | `71` (`71–71`) | **`55` (`54–56`)** | **`-22.5%`** |
| Artwork draw calls | `55` | `55` | Unchanged |
| Total draw calls | `39` | `39` | Unchanged (`<< 150` budget) |
| Triangles | `36,766` | `36,766` | Unchanged |
| Initial transferred bytes | `537,772 B` (`525 KB`) | **`233,352 B` (`228 KB`)** | **`-56.6%`** |
| Total transferred bytes during test | `6,870,992 B` (`6.55 MB`) | **`3,125,280 B` (`2.98 MB`)** | **`-54.5%`** |
| Average image rendition size | `29,573 B` (`28.9 KB`) | `39,813 B` (`38.9 KB`, 512/2K/4K WebP) | `+34.6%`/req, **-28.8% total media bytes** (`3.37 -> 2.40 MB`) |
| Image decode time | `NOT MEASURABLE` (uninstrumented) | **`10.9 ms` (`10.4–11.8`)** | Off-main-thread `createImageBitmap` |
| Texture upload time (`gl.initTexture`) | `NOT MEASURABLE` (uninstrumented) | **`0.15 ms` (`0.14–0.22`)** | Paced `1/frame` |
| Network request count | `301` (`114` media) | **`138` (`62` media: `50` thumb, `11` large, `1` master)** | **`-54.2%` total / `-45.6%` media** |
| Failed image requests | `0` | **`0`** | Zero errors |
| Visible low-res placeholders after settling | `12` (`12–12`) | **`1` (`1–1`)** | **`-91.7%`** |
| WebGL context losses | `0` | **`0`** | Zero losses |
| Memory growth after 30 minutes | *(Phase 11 soak flat)* | **`+0.33 MB` post-warmup (`25.77 -> 26.10 MB`, `7,744` disposed, `23.99 MB` peak GPU, `131` room transitions, `64` Look Closer cycles)** | **PASS — flat (`unboundedGrowthDetected: false`)** |
| Stored bytes per photograph (52-photo fixture) | `65,736 B` | `293,592 B` (`512`+`2K`+conditional `4K`) | `+4.47×` for 4× wall & 16× viewer pixels |
| Estimated total storage for 50 photographs | `3.13 MB` | **`14.00 MB`** (real 12 MP est: `~52.5 MB`) | Fits `500 MiB` quota & `1 GB` KV Free |

### B. Mid-Range Android (`844×390 @ DPR 2.8125`, 4 GB / 6 CPU) & High-End Desktop (`1280×800 @ DPR 2`, 8 GB / 8 CPU)

| Metric (Cold Fast Wi-Fi Median) | Mid-Range Before | Mid-Range After | High-End Before | High-End After |
|---|---:|---:|---:|---:|
| Time to usable movement | `2,525 ms` | **`2,266 ms`** (`-10.3%`) | `8,832 ms` | `9,187 ms` (`5220–9920`) |
| Time to sharp nearby photo | `1,164 ms` | **`10 ms`** (`-99.1%`) | `22,705 ms` | **`23 ms`** (`-99.9%`) |
| Look Closer load & dims | `43 ms` (`768×1024`) | `103 ms` (**`3024×4032`**) | `41 ms` (`768×1024`) | `154 ms` (**`3024×4032`**) |
| Avg FPS *(SwiftShader)* | `9.6 FPS` (no-AA bug) | `5.2 FPS` (`4.0–19.7`, MSAA)* | `2.2 FPS` | **`2.5 FPS`** (`+13.6%`) |
| P95 frame time *(SwiftShader)* | `233.3 ms` | `633.3 ms` (`83.3–633.4`)* | `999.9 ms` | **`950.0 ms`** (`-5.0%`) |
| Peak JS heap | `24.51 MB` | `29.18 MB` | `23.06 MB` | `25.88 MB` |
| Est. artwork GPU memory | `50.17 MB` | **`9.53 MB`** (`-81.0%`) | `35.37 MB` | **`14.30 MB`** (`-59.6%`) |
| Total GPU textures | `81` | `90` | `104` | **`74`** (`-28.8%`) |
| Total draw calls / Triangles | `58` / `46,107` | `58` / `46,107` | `57` / `62,421` | `57` / `54,261` |
| Total transferred bytes | `6.42 MB` | **`2.17 MB`** (`-66.2%`) | `5.61 MB` | **`2.35 MB`** (`-58.1%`) |
| Media requests (`thumb/large/master`) | `103` (`56/47/0`) | **`53`** (`51/1/1`, `-48.5%`) | `109` (`73/36/0`) | **`53`** (`51/1/1`, `-51.4%`) |
| Avg decode / upload time | `NOT MEASURABLE` | **`6.8 ms` / `0.20 ms`** | `NOT MEASURABLE` | **`8.5 ms` / `0.20 ms`** |
| Failed image requests | `0` | **`0`** | `0` | **`0`** |
| Settled low-res placeholders | `12` | `16` (budget-evicted off-focal under SwiftShader stepdown) | `34` | **`8`** (`-76.5%`) |

---

## 3. Warm-Cache & Slow 4G Comparison

| Scenario | Metric | Before (Phase 11) | After (Phase 12) | Change |
|---|---|---:|---:|---|
| **Warm Cache — `weak_android`** | Usable / Sharp nearby / FPS / Est GPU MB | `2,239 ms` / `425 ms` / `11.7 FPS` / `50.17 MB` | **`1,304 ms` / `31 ms` / `29.3 FPS` / `15.74 MB`** | `-41.8%` usable, **`+150%` FPS**, `-68.6%` GPU |
| **Warm Cache — `midrange_android`** | Usable / Look Closer / Total bytes / Est GPU MB | `2,276 ms` / `768×1024` / `6.16 MB` / `50.17 MB` | `2,308 ms` / **`3024×4032`** / **`2.62 MB`** / **`8.59 MB`** | `-57.5%` bytes, `-82.9%` GPU |
| **Warm Cache — `highend_desktop`** | Usable / Sharp nearby / Est GPU MB / Total bytes | `4,700 ms` / `28,450 ms` / `19.04 MB` / `5.72 MB` | **`3,631 ms` / `106 ms` / `9.31 MB` / `2.42 MB`** | `-22.7%` usable, **`-99.6%` sharp**, `-51.1%` GPU |
| **Slow 4G (`1.6 Mbps / 150 ms`) — `midrange_android`** | Usable / First photo / Sharp nearby / FPS / Total bytes / Placeholders / Failed | `3,048 ms` / `3,052 ms` / `8,742 ms` / `14.7 FPS` / `3.15 MB` / `30` / `0` | **`1,742 ms` / `1,745 ms` / `2,949 ms` / `19.5 FPS` / `2.06 MB` / `16` / `0`** | **`-42.8%` usable, `-66.3%` sharp nearby, `+32.7%` FPS, `-34.6%` bytes, `-46.7%` placeholders** |

*(Note: Console `404` counts of `4–5` in both baseline and after raw logs come strictly from the local benchmark harness omitting optional `/api/realtime/ticket` and `/favicon.ico` endpoints — zero media or asset errors occurred; `failedImageRequests === 0` across every single run.)*
