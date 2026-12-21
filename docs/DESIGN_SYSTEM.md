# Our Museum — Design System ("A Quiet Private Gallery")

This document is the canonical design specification for the Our Museum UI/UX redesign (authorized under `DECISIONS.md` D32). Every color, font, spacing step, component primitive, RTL rule, and copy pattern is token-driven and enforced in CI.

---

## 1. Core Principles

1. **The chrome steps back.** The app frames deeply personal photographs and messages. Warm paper neutrals (`#F7F4EE`), near-black ink (`#1D1B19`), hairline dividers (`1px`), and generous whitespace give the user's memories the stage.
2. **One confident accent.** Oxblood (`#8E2F2F`) is the sole brand color. It marks only the primary action, links, focus ring, active/selected item, progress fill, and active step. Semantic colors (`success`, `warning`, `danger`) appear strictly for real status.
3. **One recognizable signature: the museum placard and archival mat.** Wall-label typography (`LABEL` + `24px` hairline + subtitle) and thin archival mat frames (`1px line` outer, `12px surface` padding, `1px line` inner) anchor the brand without decoration.
4. **Phone-first by default.** Every screen is designed at `360–390px` portrait first, verified down to `280px` and in landscape, with `44px+` touch targets (`48px` primary), `8px` gaps, safe-area padding, and bottom-third primary actions.
5. **Zero slop.** Zero emoji or pictographs in app chrome or app-generated defaults; zero gradients (except the `96px` top HUD legibility scrim); zero colored shadows, pill buttons, mascots, exclamation marks, or inline style overrides.
6. **Light-theme chrome only.** Dark translucent surfaces exist exclusively for the in-museum HUD over the 3D canvas.

---

## 2. Color Tokens & Verified WCAG AA Contrast

Defined in `packages/ui/src/tokens.ts` and `packages/ui/src/tokens.css`, verified on every CI run by `node scripts/check-contrast.mjs`.

> **Contrast note (`DL-13`):** `--om-line-strong` was darkened by 3 RGB steps from `#8F877C` (`2.96:1` on `surface-2`) to **`#8C8479`** (`3.08:1` on `surface-2`, `3.36:1` on `paper`, `3.69:1` on `surface`) so all 38 token pairs strictly exceed WCAG AA (`>= 4.5:1` body text, `>= 3.0:1` UI component edges and large text).

### Neutrals & Accent

| Token | Value | Role |
|---|---|---|
| `--om-paper` | `#F7F4EE` | App canvas background, top bar, sticky action bar |
| `--om-surface` | `#FFFFFF` | Cards, sheets, dialogs, inputs, archival mat frame |
| `--om-surface-2` | `#EFEAE2` | Recessed wells, hover rows, segmented track, skeleton base |
| `--om-line` | `#E2DCD2` | Hairlines, dividers, card borders, placard rules |
| `--om-line-strong` | `#8C8479` | Input borders, secondary button borders, UI component edges |
| `--om-ink` | `#1D1B19` | Primary text, inverted toast/tooltip background |
| `--om-ink-2` | `#5C5650` | Secondary text, hints, placard subtitles |
| `--om-ink-3` | `#6F695F` | Tertiary text, placeholders, captions, Fraunces section numerals |
| `--om-disabled` | `#A8A196` | Disabled text only (exempt from WCAG contrast; always paired with reason text nearby) |
| `--om-accent` | `#8E2F2F` | Oxblood — primary button, links, focus ring, selected border, progress fill |
| `--om-accent-hover` | `#772525` | Primary button hover (fine-pointer devices only) |
| `--om-accent-press` | `#641D1D` | Primary button pressed state |
| `--om-accent-soft` | `#F3E4E1` | Selected rows, selected RadioCards, drop-target highlight |
| `--om-on-accent` | `#FFFFFF` | Text on accent and danger primary buttons |

### Semantic Status & In-Museum HUD

| Token | Value | Role |
|---|---|---|
| `--om-success` / `--om-success-soft` | `#2F6B4F` / `#E3EFE8` | Verified success alert & status |
| `--om-warning` / `--om-warning-soft` | `#8A5A12` / `#F6EAD3` | Offline / rate-limit / warning alert |
| `--om-danger` / `--om-danger-soft` | `#A23B2A` / `#F7E2DD` | Validation error, destructive actions, failure alert |
| `--om-hud` (desktop) | `rgba(20, 18, 16, 0.78)` | Desktop HUD panel (`backdrop-filter: blur(12px)` on `hover: hover` + `pointer: fine`) |
| `--om-hud-touch` | `rgba(20, 18, 16, 0.88)` | Touch HUD panel (`pointer: coarse` — **no** `backdrop-filter` blur) |
| `--om-hud-line` | `rgba(255, 255, 255, 0.14)` | 1px HUD borders & joystick ring |
| `--om-hud-ink` | `#F7F4EE` | Primary HUD text & icons |
| `--om-hud-ink-2` | `rgba(247, 244, 238, 0.72)` | Secondary HUD captions |
| `--om-focus` | `2px solid var(--om-accent)` | Focus-visible ring (`outline-offset: 2px`) |

### Measured Contrast Matrix (`node scripts/check-contrast.mjs`)

| Foreground | Background | Ratio | Threshold | Result |
|---|---|---:|---:|---|
| `ink` (`#1D1B19`) | `paper` (`#F7F4EE`) | 15.64:1 | 4.5:1 | PASS |
| `ink-2` (`#5C5650`) | `paper` (`#F7F4EE`) | 6.59:1 | 4.5:1 | PASS |
| `ink-3` (`#6F695F`) | `paper` (`#F7F4EE`) | 4.95:1 | 4.5:1 | PASS |
| `accent` (`#8E2F2F`) | `paper` (`#F7F4EE`) | 7.36:1 | 4.5:1 | PASS |
| `success` (`#2F6B4F`) | `paper` (`#F7F4EE`) | 5.73:1 | 4.5:1 | PASS |
| `warning` (`#8A5A12`) | `paper` (`#F7F4EE`) | 5.39:1 | 4.5:1 | PASS |
| `danger` (`#A23B2A`) | `paper` (`#F7F4EE`) | 5.99:1 | 4.5:1 | PASS |
| `line-strong` (`#8C8479`) | `paper` (`#F7F4EE`) | 3.36:1 | 3.0:1 | PASS |
| `ink` (`#1D1B19`) | `surface` (`#FFFFFF`) | 17.17:1 | 4.5:1 | PASS |
| `ink-2` (`#5C5650`) | `surface` (`#FFFFFF`) | 7.24:1 | 4.5:1 | PASS |
| `ink-3` (`#6F695F`) | `surface` (`#FFFFFF`) | 5.44:1 | 4.5:1 | PASS |
| `accent` (`#8E2F2F`) | `surface` (`#FFFFFF`) | 8.08:1 | 4.5:1 | PASS |
| `danger` (`#A23B2A`) | `surface` (`#FFFFFF`) | 6.57:1 | 4.5:1 | PASS |
| `line-strong` (`#8C8479`) | `surface` (`#FFFFFF`) | 3.69:1 | 3.0:1 | PASS |
| `ink` (`#1D1B19`) | `surface-2` (`#EFEAE2`) | 14.34:1 | 4.5:1 | PASS |
| `ink-2` (`#5C5650`) | `surface-2` (`#EFEAE2`) | 6.04:1 | 4.5:1 | PASS |
| `ink-3` (`#6F695F`) | `surface-2` (`#EFEAE2`) | 4.54:1 | 4.5:1 | PASS |
| `accent` (`#8E2F2F`) | `surface-2` (`#EFEAE2`) | 6.75:1 | 4.5:1 | PASS |
| `line-strong` (`#8C8479`) | `surface-2` (`#EFEAE2`) | 3.08:1 | 3.0:1 | PASS |
| `on-accent` (`#FFFFFF`) | `accent` (`#8E2F2F`) | 8.08:1 | 4.5:1 | PASS |
| `on-accent` (`#FFFFFF`) | `accent-hover` (`#772525`) | 10.12:1 | 4.5:1 | PASS |
| `on-accent` (`#FFFFFF`) | `accent-press` (`#641D1D`) | 12.10:1 | 4.5:1 | PASS |
| `ink` / `ink-2` / `accent` | `accent-soft` (`#F3E4E1`) | 13.90 / 5.86 / 6.54:1 | 4.5:1 | PASS |
| `on-accent` (`#FFFFFF`) | `danger` (`#A23B2A`) | 6.57:1 | 4.5:1 | PASS |
| `success` / `warning` / `danger` | corresponding `*-soft` | 5.33 / 4.96 / 5.28:1 | 4.5:1 | PASS |
| `paper` (`#F7F4EE`) | `ink` (`#1D1B19`) | 15.64:1 | 4.5:1 | PASS |
| `hud-ink` | `hud` desktop over `#FFFFFF` | 8.55:1 | 4.5:1 | PASS |
| `hud-ink` | `hud-touch` over `#FFFFFF` | 12.31:1 | 4.5:1 | PASS |
| `hud-ink-2` | `hud` desktop over `#FFFFFF` | 5.34:1 | 4.5:1 | PASS |
| `hud-ink` / `hud-ink-2` | `hud` over `#0D0C0B` | 17.19 / 9.12:1 | 4.5:1 | PASS |

---

## 3. Typography (Self-Hosted OFL)

All UI chrome fonts are self-hosted as subsetted `.woff2` files in `apps/web/public/fonts/` with `font-display: swap` and tuned fallback metric overrides (`size-adjust`, `ascent-override`, `descent-override`) to eliminate CLS. Google Fonts is never loaded at runtime for UI chrome.

| Role | English | Arabic |
|---|---|---|
| Display / Headings | **Fraunces** (variable; `SOFT 0`, `WONK 0`, `opsz auto`, `wght 400–500`) | **Amiri** (`400`, `700`) |
| UI & Body | **Inter** (variable `400–600`) | **IBM Plex Sans Arabic** (`400`, `500`, `600`) |
| Wordmark (both locales) | **Fraunces Wordmark Subset** (`3.8 kB`, glyphs for `"Our Museum"` only) | same |
| UI Numerals | `Inter` with `font-variant-numeric: tabular-nums` | **Western Arabic digits (`0-9`) everywhere** with `tabular-nums` (`DL-11`) |

**First-screen font payload:**
- English (`fraunces-400-500-latin.woff2` + `inter-400-600-latin.woff2`): **115.8 kB** (budget `< 180 kB`).
- Arabic (`amiri-400-arabic.woff2` + `ibm-plex-sans-arabic-400-arabic.woff2` + `fraunces-wordmark-500-custom.woff2`): **155.2 kB** (budget `< 180 kB`).
- Neither language downloads the other's display font.

### Type Scale (Fluid `rem` via `clamp()`)

| Token | Desktop / Mobile (`size / line-height`) | Weight | Family | Tracking |
|---|---|---:|---|---|
| `display` | `56/60` · `36/40` (`clamp(2.25rem, 4.2vw, 3.5rem)`) | 400 | Display | `-0.02em` |
| `h1` | `36/42` · `28/34` (`clamp(1.75rem, 2.8vw, 2.25rem)`) | 400 | Display | `-0.015em` |
| `h2` | `24/30` · `22/28` (`clamp(1.375rem, 1.8vw, 1.5rem)`) | 400 | Display | `-0.01em` |
| `h3` | `18/26` · `17/24` | 600 | Text | `0` |
| `body` | `16/24` (`1rem / 1.5`) | 400 | Text | `0` |
| `small` | `14/20` (`0.875rem / 1.25rem`) | 400 | Text | `0` |
| `caption` | `12/16` (`0.75rem / 1rem`) | 500 | Text | `0.02em` |
| `label` (placard) | `12/16` (`0.75rem / 1rem`) | 600 | Text | `0.08em`, `uppercase` (**EN only**) |

**Arabic overrides (`[dir="rtl"]` / `[lang="ar"]`):**
- Line-height `+10%` across all tokens.
- Zero `letter-spacing` (`0`) everywhere (Arabic cursives break if letter-spaced).
- Zero `text-transform: uppercase` (`label` renders at `12px / 18px`, weight `600`, sentence case).
- Amiri `display`, `h1`, and `h2` set `+2px` larger to match Fraunces optical height.
- Body measure capped at `62ch`. Headings use `text-wrap: balance`; body uses `text-wrap: pretty`.

---

## 4. Shape, Elevation, Spacing, Layout & Motion

- **Radius:** `--om-r-control: 6px` (buttons, inputs, chips, alerts, toasts), `--om-r-card: 10px` (cards, sheets, dialogs, HUD panels), `--om-r-full: 9999px` (**strictly** avatars and joystick). Zero pill buttons. Photos inside mat frames have `<= 2px` radius.
- **Shadows (only two in the entire system):**
  - `--om-shadow-1: 0 1px 2px rgba(29, 27, 25, 0.06)` — popovers, active segment, sticky bars only.
  - `--om-shadow-overlay: 0 12px 32px rgba(29, 27, 25, 0.14), 0 2px 6px rgba(29, 27, 25, 0.08)` — dialogs and sheets only.
  - Page `Card` elements have **zero shadow**, separated by `1px solid var(--om-line)`.
- **Spacing scale:** `4, 8, 12, 16, 24, 32, 48, 64, 96` px. No other values (`20px` and `28px` are forbidden in components; mobile page gutter `20px` is the lone viewport gutter value per Section 4.3). Section rhythm: `64` or `96` between sections, `24` between related groups, `8` or `12` within groups.
- **Breakpoints (mobile-first `min-width` only):** `sm: 480px`, `md: 768px`, `lg: 1024px`, `xl: 1280px`.
- **Max widths:** Wizard form column `640px`, wide layouts `1200px`, Landing `1280px`.
- **Viewport units:** Never `100vh`; use `100dvh` for full-screen layouts and `100svh` for stable heights.
- **Motion:** `150–240ms`, `cubic-bezier(0.2, 0, 0, 1)`, animating `opacity` and `transform` only. Under `prefers-reduced-motion: reduce` or low-end mode (`deviceMemory <= 4`, `hardwareConcurrency <= 4`, `Save-Data`), replace non-essential transitions with instant or `80ms` fade and disable skeleton pulse, hero zoom, and envelope flap.

---

## 5. Signature Elements: Museum Placard & Archival Mat

- **`<Placard>`:** `label` line (uppercase `0.08em` in EN; caption weight in AR) + `24px x 1px` `--om-line` hairline rule + optional title + `small` `--om-ink-2` subtitle. Used on wizard step headers (`STEP 03 · LOOK`), artwork inspector (`ARTWORK 07`), theme cards, invitation card (`AN INVITATION`), share summary, guest waking screen (`OPENING`), Look Closer captions, and landing rows (`ROOM 00`, `01/02/03`).
- **`<MatFrame>`:** `1px solid var(--om-line)` outer frame, `12px` `var(--om-surface)` mat padding, `1px solid var(--om-line)` inner cut around the image (`border-radius: 2px`), zero shadow. Used for Landing hero, Landing "How it works" product captures, Floor-plan thumbnail, Theme previews, and Share cover photo.
- **Editorial Numerals:** `01`, `02`, `03` in `Fraunces` `56px`, `--om-ink-3`.

---

## 6. Component Library (`packages/ui`)

All 21 primitives live in `packages/ui/src/components/` and are showcased in EN and AR at `#ui-gallery?debug=1`.

| Component | Spec & Usage Rules |
|---|---|
| `Button` | Variants: `primary` (one per screen!), `secondary`, `ghost`, `danger`, `danger-secondary`. Sizes: `sm` (`36px` visual desktop-only with `44px` hit target), `md` (`44px`), `lg` (`52px`, `48px+` primary phone CTA). Pressed: `translateY(1px)` + darker step. Loading: keeps label, 16px stroke spinner, `aria-busy="true"`. Disabled: always pair with nearby reason text. |
| `IconButton` | `44x44` hit target, `20px` Lucide stroke-1.5 icon (directional icons mirrored via `rtl:-scale-x-100`), optional `lg` visible label, `400ms` hover/focus `Tooltip`. Required `aria-label`. |
| `TextField` | Label above (`small 600 ink`), `48px` height, `16px+` font (prevents iOS focus zoom), `1px line-strong` border, `surface` bg, `radius 6`, hint below (`ink-2`), error below (`danger`, `aria-describedby`). |
| `TextArea` | Same chrome; `min-height: 144px`, auto-grow to `320px`, bottom-end tabular character counter turning `danger` at limit. |
| `Select` | Same `48px` control chrome with Lucide `ChevronDown` at inline-end; native `<select>` for best mobile OS picker UX. |
| `Switch` | `44x24` track, `20px` thumb, `accent` when checked, `44px` touch wrapper, always paired with visible label (`role="switch"`). |
| `Checkbox` | `20px` visual box (`radius 4`, `accent` + check icon) inside `44x44` hit target. |
| `RadioCards` | Selectable card grid (`surface` + `1px line` unselected; `accent-soft` + `1px accent` + `16px` check at top-end selected). Full roving tabindex + arrow-key navigation. |
| `SegmentedControl` | `surface-2` container (`radius 8`, `4px` padding, `40px` height); active segment `surface` + `--om-shadow-1` + `ink`. |
| `Tabs` | `44px` text tabs over a `1px line` hairline; `2px accent` underline on active tab; arrow-key navigation. |
| `Stepper` | Desktop: 7 labeled steps separated by `1px` hairlines (done = check + clickable, current = accent numeral + `2px` underline + `aria-current="step"`, future = `ink-3`). Mobile: `N of 7 · Name` button + `4px ProgressBar` opening step-list `Sheet`. |
| `Card` | `surface`, `1px line`, `radius 10`, padding `24px` (`16px` mobile), **no shadow**. Max nesting: page -> Card -> hairline-separated rows. |
| `Sheet` | Desktop: `420px` inline-end side panel (inline-start in RTL automatically via logical CSS), `shadow-overlay`. Mobile: bottom sheet (`max-height: 85dvh`, top radius `10`, `32x4` drag handle, swipe-down `8px` slop only at `scrollTop === 0`, `20px` OS back-swipe edge clearance, `history.pushState` back-button dismissal). Locks body scroll, focus trap, Escape, returns focus. |
| `Dialog` | Centered `max-width: 480px`, `radius 10`, `24px` padding, `shadow-overlay`. Title (`h2`), body, actions at end (`Cancel` secondary, `Confirm` primary/danger). Destructive dialogs focus `Cancel` initially. |
| `Toast` | `ink` bg, `paper` text, `radius 6`, `max-width: 360px`, bottom-center mobile / bottom-start desktop, `4s` (`8s` with action), `role="status"` polite live region, max 2 visible. |
| `Tooltip` | `ink` bg, `paper` text, `caption` size, `radius 4`, `6px/10px` padding; triggered on hover (fine pointer), focus, and long-press. Never carries essential info exclusively. |
| `Skeleton` | `surface-2` fill, `1.6s` opacity pulse (`0.6 -> 1`), zero shimmer gradient, static under reduced motion / low-end mode. |
| `EmptyState` | Start-aligned `h3` title + one `small` sentence + one action button. Zero illustrations or jokes. |
| `InlineAlert` | `1px` semantic border + `*-soft` bg, `16px` padding, `20px` Lucide icon at start, `small` text, optional end action link, `radius 6`. |
| `ProgressBar` | `4px` height (`2px` inside photo tiles), `line` track, `accent` fill, `radius 2`, `role="progressbar"` with `aria-valuenow/min/max`. |
| `Avatar` | `32px` or `40px` circle, initial in `600` weight on `surface-2` with `1px line` border. |
| `Placard` / `MatFrame` | Signature museum wall label and archival mat frame primitives (Section 5 above). |

---

## 7. RTL & Logical CSS Rules

- **Zero physical directions in chrome:** Always use `margin-inline-start` (`ms-*`), `margin-inline-end` (`me-*`), `padding-inline-*` (`ps-*`/`pe-*`), `inset-inline-start/end`, `text-align: start/end`, `border-inline-start/end`.
- **Directional icons:** Chevrons, arrows, back, undo, and redo mirror in RTL via `rtl:-scale-x-100`. Checkmarks, close (`X`), microphone, eye, menu, copy, and trash do **not** mirror.
- **Sheets & Step Transitions:** Desktop side sheets enter from inline-end (right in LTR, left in RTL). Step transitions translate `12px` along the inline axis (reversed in RTL).

---

## 8. Voice, Copy & Arabic Glossary

- Warm, short, human, adult, second person, sentence case, verb buttons, max 22 words per sentence.
- **Zero** emoji in app chrome or app-generated defaults; **zero** exclamation marks (`!`); **zero** slop words (`magic`, `AI-powered`, `smart`, `instant`, `amazing`, `let's`).
- Plurals and numbers use `Intl.PluralRules` and `Intl.NumberFormat`; relative times use `Intl.RelativeTimeFormat`.
- Arabic uses native idioms, Arabic punctuation (`،` `؛` `؟`), imperative masculine-neutral buttons, and Western digits (`0-9`).

### Canonical EN / AR Glossary

| Concept | English | Arabic |
|---|---|---|
| Landing CTA | Create a museum | أنشئ متحفًا |
| Landing H1 | Turn your photos into a museum you can walk through together. | حوّل صورك إلى متحف يمكنكما التجوّل فيه معًا. |
| Invitation link | I have an invitation link | لديّ رابط دعوة |
| Step 1 H1 | Who is this museum for? | لمن هذا المتحف؟ |
| AI trigger | Suggest ideas | اقتراح أفكار |
| Fallback label | Suggested from your description | مقترحة من وصفك |
| Guestbook CTA | Add to the guestbook | أضف إلى سجل الزوار |
| Share CTA | Share the invitation | شارك الدعوة |
| Copy CTA | Copy link | انسخ الرابط |
| Waking status | Opening the museum… | جارٍ فتح المتحف… |
| Enter CTA | Enter the museum | ادخل المتحف |
| Generic error | That didn't work. Try again. | لم تنجح العملية. حاول مرة أخرى. |
| Save states | Saved / Saving… / Saved on this device only | تم الحفظ / جارٍ الحفظ… / محفوظ على هذا الجهاز فقط |

---

## 9. Do / Don't

- **Do** separate sections with `1px var(--om-line)` hairlines and `64–96px` whitespace.
- **Don't** nest rounded cards inside rounded cards or apply shadows to static page cards.
- **Do** show one primary `Button` per screen in the bottom thumb zone on phones.
- **Don't** place icons beside headings, add emoji to labels, or put gradients on buttons/cards.
- **Do** use real product captures and Blender renders inside `MatFrame`.
- **Don't** use generic icon-on-top three-column feature grids or mascots.

---

## 10. Verified Live HUD Contrast & Mobile Performance Summary

- **WCAG AA Contrast (`scripts/check-contrast.mjs --hud-screenshots`):** **58 / 58 pairs PASS** (38 design-system token pairs including `--om-line-strong: #8C8479` at `3.08:1` on `surface-2`, plus 20 real 20x20 pixel region samples across the brightest `white-cube` and darkest `starry-night` walk screenshots measuring **`10.39:1` to `16.59:1`**).
- **Mobile Performance Budgets (`scripts/check-budgets.mjs`):** Landing initial JS **57.7 kB gzip** (`<= 100 kB`, 0 bytes Three.js), CSS **11.0 kB gzip** (`<= 20 kB`), Phone hero **13.9 kB AVIF / 16.8 kB WebP** (`<= 80 kB`), First-screen fonts **113.0 kB EN / 151.6 kB AR** (`<= 180 kB`), Total phone first load **198.5 kB** (`<= 600 kB`), Creator additional JS **42.2 kB gzip** (`<= 250 kB`).
- **Lighthouse Mobile (4x CPU slowdown, Slow 4G, 390x844):** Landing **Perf 100 / A11y 100 / LCP 1,054 ms / CLS 0 / TBT 12 ms**; Creator `#create` **Perf 100 / A11y 100 / LCP 1,058 ms / CLS 0 / TBT 30 ms**.
- **In-Museum Walk HUD (`844x390` landscape):** Persistent HUD area **6.86%** (`< 12%`), HUD per-frame JS/DOM cost **0.02 ms/frame** (`< 1.0 ms/frame`), `23` draw calls (`< 150`), `11.3 MB` JS heap (`< 300 MB`).

*(Before/after visual comparisons are archived in `docs/redesign/before/`, `docs/redesign/checkpoints/`, and `docs/redesign/after/`.)*
