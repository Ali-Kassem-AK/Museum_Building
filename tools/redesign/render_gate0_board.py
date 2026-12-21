"""
Renders the GATE 0 Art Direction Board (Section 2B.3):
  1. Type Specimen Page (real self-hosted Fraunces, Inter, Amiri, IBM Plex Sans Arabic on #F7F4EE)
  2. Landing Mockups for all 3 Blender hero renders (morning, late-afternoon, dusk) at Desktop 1440x900 & Phone 390x844
  3. Motion Sheet (60fps recordings + keyframe strip in normal and reduced motion)
  4. Contact Sheet comparing all 3 hero options + 3-Reference side-by-side Comparison Image
"""

from __future__ import annotations

import functools
import http.server
import shutil
import socketserver
import threading
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
GATE0_DIR = ROOT / "docs" / "redesign" / "checkpoints" / "gate-0"
REFS_DIR = ROOT / "docs" / "redesign" / "references"
TMP_SITE = ROOT / "tools" / "blender" / "masters" / "_gate0_site"


FONTS_CSS = """
@font-face {
  font-family: 'Fraunces';
  src: url('/fonts/fraunces-400-500-latin.woff2') format('woff2');
  font-weight: 400 500;
  font-style: normal;
  font-display: swap;
}
@font-face {
  font-family: 'Inter';
  src: url('/fonts/inter-400-600-latin.woff2') format('woff2');
  font-weight: 400 600;
  font-style: normal;
  font-display: swap;
}
@font-face {
  font-family: 'Amiri';
  src: url('/fonts/amiri-400-arabic.woff2') format('woff2');
  font-weight: 400;
  font-style: normal;
  font-display: swap;
}
@font-face {
  font-family: 'Amiri';
  src: url('/fonts/amiri-700-arabic.woff2') format('woff2');
  font-weight: 700;
  font-style: normal;
  font-display: swap;
}
@font-face {
  font-family: 'IBM Plex Sans Arabic';
  src: url('/fonts/ibm-plex-sans-arabic-400-arabic.woff2') format('woff2');
  font-weight: 400;
  font-style: normal;
  font-display: swap;
}
@font-face {
  font-family: 'IBM Plex Sans Arabic';
  src: url('/fonts/ibm-plex-sans-arabic-500-arabic.woff2') format('woff2');
  font-weight: 500;
  font-style: normal;
  font-display: swap;
}
@font-face {
  font-family: 'IBM Plex Sans Arabic';
  src: url('/fonts/ibm-plex-sans-arabic-600-arabic.woff2') format('woff2');
  font-weight: 600;
  font-style: normal;
  font-display: swap;
}
:root {
  --om-paper: #F7F4EE;
  --om-surface: #FFFFFF;
  --om-surface-2: #EFEAE2;
  --om-line: #E2DCD2;
  --om-line-strong: #8C8479;
  --om-ink: #1D1B19;
  --om-ink-2: #5C5650;
  --om-ink-3: #6F695F;
  --om-accent: #8E2F2F;
  --om-accent-hover: #772525;
  --om-accent-press: #641D1D;
  --om-accent-soft: #F3E4E1;
  --om-on-accent: #FFFFFF;
}
* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  background: var(--om-paper);
  color: var(--om-ink);
  font-family: 'Inter', system-ui, sans-serif;
  -webkit-font-smoothing: antialiased;
}
.placard-label {
  font-size: 12px;
  line-height: 16px;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--om-ink-2);
}
.placard-rule {
  width: 24px;
  height: 1px;
  background: var(--om-line);
  margin: 8px 0;
}
.mat-frame {
  border: 1px solid var(--om-line);
  background: var(--om-surface);
  padding: 12px;
}
.mat-inner {
  border: 1px solid var(--om-line);
  overflow: hidden;
  border-radius: 2px;
}
.mat-inner img {
  display: block;
  width: 100%;
  height: auto;
}
"""


def build_type_specimen_html() -> str:
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Type Specimen — Our Museum</title>
<style>
{FONTS_CSS}
.wrap {{ max-width: 1200px; margin: 0 auto; padding: 48px 32px; }}
.grid {{ display: grid; grid-template-columns: 1fr 1fr; gap: 48px; margin-top: 32px; }}
@media (max-width: 767px) {{ .wrap {{ padding: 24px 20px; }} .grid {{ grid-template-columns: 1fr; gap: 32px; }} }}
.section {{ padding-block: 32px; border-top: 1px solid var(--om-line); }}
.en-display {{ font-family: 'Fraunces', Georgia, serif; font-variation-settings: "SOFT" 0, "WONK" 0; font-size: clamp(36px, 4vw, 56px); line-height: 1.07; font-weight: 400; letter-spacing: -0.02em; text-wrap: balance; }}
.ar-display {{ font-family: 'Amiri', Georgia, serif; font-size: clamp(38px, 4.2vw, 58px); line-height: 1.24; font-weight: 400; letter-spacing: 0; text-wrap: balance; }}
.en-body {{ font-size: 16px; line-height: 24px; color: var(--om-ink-2); max-width: 58ch; margin-top: 16px; text-wrap: pretty; }}
.ar-body {{ font-family: 'IBM Plex Sans Arabic', sans-serif; font-size: 16px; line-height: 26.4px; color: var(--om-ink-2); max-width: 58ch; margin-top: 16px; letter-spacing: 0; }}
.numerals {{ display: flex; gap: 48px; align-items: baseline; flex-wrap: wrap; margin-top: 16px; }}
.sec-num {{ font-family: 'Fraunces', Georgia, serif; font-variation-settings: "SOFT" 0, "WONK" 0; font-size: 56px; line-height: 60px; color: var(--om-ink-3); font-weight: 400; }}
.tab-nums {{ font-variant-numeric: tabular-nums; font-size: 14px; line-height: 20px; color: var(--om-ink-2); }}
.placard-demo {{ display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 24px; margin-top: 16px; }}
.placard-box {{ background: var(--om-surface); border: 1px solid var(--om-line); border-radius: 10px; padding: 24px; }}
.ar-block {{ direction: rtl; text-align: start; font-family: 'IBM Plex Sans Arabic', sans-serif; }}
.ar-placard-label {{ font-size: 12px; line-height: 18px; font-weight: 600; letter-spacing: 0; text-transform: none; color: var(--om-ink-2); }}
</style>
</head>
<body>
<main class="wrap">
  <div class="placard-label">TYPE SPECIMEN · GATE 0</div>
  <div class="placard-rule"></div>
  <div style="font-size:14px;color:var(--om-ink-2)">Fraunces + Inter (English) · Amiri + IBM Plex Sans Arabic (Arabic) · Western tabular numerals (0-9)</div>

  <div class="grid">
    <section>
      <div class="placard-label">ENGLISH DISPLAY · 56 / 60</div>
      <div class="placard-rule"></div>
      <h1 class="en-display">Turn your photos into a museum you can walk through together.</h1>
      <p class="en-body">Upload your photos, arrange them on the walls, and share a private link. Walk through it side by side, talk as you move from room to room, and leave notes along the way.</p>
    </section>

    <section class="ar-block" lang="ar" dir="rtl">
      <div class="ar-placard-label">العنوان الرئيسي بالعربية · 58</div>
      <div class="placard-rule"></div>
      <h1 class="ar-display">حوّل صورك إلى متحف يمكنكما التجوّل فيه معًا.</h1>
      <p class="ar-body">ارفع صورك ورتّبها على الجدران ثم شارك رابطًا خاصًا. تجوّلا فيه معًا غرفةً بعد غرفة، وتحدّثا بصوتكما، واتركا رسائل تبقى على الجدران.</p>
    </section>
  </div>

  <section class="section">
    <div class="placard-label">THE MUSEUM PLACARD SYSTEM</div>
    <div class="placard-rule"></div>
    <div class="placard-demo">
      <div class="placard-box">
        <div class="placard-label">ROOM 03</div>
        <div class="placard-rule"></div>
        <div style="font-family:'Fraunces',serif;font-size:24px;line-height:30px;color:var(--om-ink)">Summer in Alexandria</div>
        <div class="tab-nums" style="margin-top:4px">42 photographs</div>
      </div>
      <div class="placard-box">
        <div class="placard-label">STEP 03 · LOOK</div>
        <div class="placard-rule"></div>
        <div style="font-family:'Fraunces',serif;font-size:24px;line-height:30px;color:var(--om-ink)">Choose how it feels.</div>
        <div style="font-size:14px;line-height:20px;color:var(--om-ink-2);margin-top:4px">Pick the room materials and light for your gallery.</div>
      </div>
      <div class="placard-box ar-block" lang="ar" dir="rtl">
        <div class="ar-placard-label">الغرفة 03</div>
        <div class="placard-rule"></div>
        <div style="font-family:'Amiri',serif;font-size:26px;line-height:34px;color:var(--om-ink)">صيف الإسكندرية</div>
        <div class="tab-nums" style="margin-top:4px">42 صورة</div>
      </div>
    </div>
  </section>

  <section class="section">
    <div class="placard-label">SECTION NUMERALS &amp; TABULAR FIGURES</div>
    <div class="placard-rule"></div>
    <div class="numerals">
      <span class="sec-num">01</span>
      <span class="sec-num">02</span>
      <span class="sec-num">03</span>
      <div class="tab-nums">
        <div>01 · 02 · 03 · 04 · 05 · 06 · 07</div>
        <div style="margin-top:4px">12 photos · 2 videos · 4 rooms · 2026</div>
      </div>
    </div>
  </section>
</main>
</body>
</html>"""


def build_landing_mockup_html(preset: str, label: str, is_phone: bool) -> str:
    img_src = f"/crops/hero-{preset}-phone.webp" if is_phone else f"/crops/hero-{preset}-desktop.webp"
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Landing Mockup — {preset}</title>
<style>
{FONTS_CSS}
.topbar {{
  height: 64px;
  border-bottom: 1px solid var(--om-line);
  background: var(--om-paper);
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-inline: 20px;
}}
@media (min-width: 1024px) {{ .topbar {{ padding-inline: 48px; }} }}
.wordmark {{ font-family: 'Fraunces', Georgia, serif; font-variation-settings: "SOFT" 0, "WONK" 0; font-size: 20px; font-weight: 500; color: var(--om-ink); }}
.seg {{ display: inline-flex; background: var(--om-surface-2); border-radius: 8px; padding: 4px; height: 40px; align-items: center; gap: 2px; }}
.seg span {{ padding: 0 12px; height: 32px; display: inline-flex; align-items: center; font-size: 14px; font-weight: 500; border-radius: 6px; color: var(--om-ink-2); }}
.seg .active {{ background: var(--om-surface); color: var(--om-ink); box-shadow: 0 1px 2px rgba(29,27,25,.06); }}
.hero {{ max-width: 1280px; margin: 0 auto; padding: 48px 20px 64px; display: grid; grid-template-columns: 1fr; gap: 32px; align-items: center; }}
@media (min-width: 1024px) {{
  .hero {{ padding: 64px 48px 96px; grid-template-columns: repeat(12, 1fr); gap: 24px; }}
  .hero-copy {{ grid-column: 1 / span 6; padding-inline-end: 24px; }}
  .hero-art {{ grid-column: 7 / span 6; }}
}}
.hero-h1 {{
  font-family: 'Fraunces', Georgia, serif;
  font-variation-settings: "SOFT" 0, "WONK" 0;
  font-size: clamp(36px, 4.2vw, 56px);
  line-height: 1.07;
  font-weight: 400;
  letter-spacing: -0.02em;
  text-wrap: balance;
  color: var(--om-ink);
  margin-top: 12px;
}}
.hero-lead {{
  font-size: 16px;
  line-height: 24px;
  color: var(--om-ink-2);
  max-width: 46ch;
  margin-top: 24px;
}}
.cta-row {{ display: flex; flex-wrap: wrap; align-items: center; gap: 16px 24px; margin-top: 32px; }}
.btn-primary {{
  height: 52px;
  padding: 0 24px;
  background: var(--om-accent);
  color: var(--om-on-accent);
  border: 0;
  border-radius: 6px;
  font-size: 15px;
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}}
@media (max-width: 1023px) {{ .btn-primary {{ width: 100%; }} }}
.link-invite {{
  color: var(--om-ink);
  font-size: 15px;
  font-weight: 500;
  text-decoration: underline;
  text-decoration-color: var(--om-accent);
  text-underline-offset: 4px;
  min-height: 44px;
  display: inline-flex;
  align-items: center;
}}
.caption-meta {{ margin-top: 12px; font-size: 12px; line-height: 16px; color: var(--om-ink-3); font-variant-numeric: tabular-nums; }}
</style>
</head>
<body>
  <header class="topbar">
    <div class="wordmark">Our Museum</div>
    <div class="seg"><span class="active">EN</span><span style="font-family:'IBM Plex Sans Arabic',sans-serif">العربية</span></div>
  </header>
  <main class="hero">
    <div class="hero-copy">
      <div class="placard-label">ROOM 00 · {label}</div>
      <div class="placard-rule"></div>
      <h1 class="hero-h1">Turn your photos into a museum you can walk through together.</h1>
      <p class="hero-lead">Upload your photos, arrange them on the walls, and share a private link. Walk through it side by side.</p>
      <div class="cta-row">
        <button class="btn-primary" type="button">Create a museum</button>
        <a class="link-invite" href="#">I have an invitation link</a>
      </div>
    </div>
    <figure class="hero-art">
      <div class="mat-frame">
        <div class="mat-inner">
          <img src="{img_src}" alt="A quiet sunlit gallery room with framed landscape photographs and an oxblood bench" />
        </div>
      </div>
      <figcaption class="caption-meta">A room in a finished museum · Alexandria, 2026</figcaption>
    </figure>
  </main>
</body>
</html>"""


def build_motion_sheet_html() -> str:
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Motion Sheet — Gate 0</title>
<style>
{FONTS_CSS}
:root {{
  --ease: cubic-bezier(0.2, 0, 0, 1);
  --dur-fast: 180ms;
  --dur-med: 240ms;
  --dur-flap: 400ms;
}}
@media (prefers-reduced-motion: reduce) {{
  :root {{
    --dur-fast: 80ms;
    --dur-med: 80ms;
    --dur-flap: 0ms;
  }}
  .inv-flap {{ display: none !important; }}
  .inv-card, .inv-line, .step-pane, .sheet-panel, .btn-press {{ transition-duration: 80ms !important; transform: none !important; }}
}}
.board {{ max-width: 1120px; margin: 0 auto; padding: 32px; display: grid; grid-template-columns: 1fr 1fr; gap: 24px; }}
.cell {{ background: var(--om-surface); border: 1px solid var(--om-line); border-radius: 10px; padding: 24px; min-height: 290px; position: relative; overflow: hidden; }}
.stage {{ margin-top: 16px; position: relative; height: 210px; display: flex; align-items: center; justify-content: center; background: var(--om-paper); border: 1px solid var(--om-line); border-radius: 6px; overflow: hidden; }}

/* 1. Invitation reveal */
.inv-wrap {{ position: relative; width: 280px; }}
.inv-flap {{
  position: absolute; top: 0; left: 0; right: 0; height: 68px;
  background: var(--om-surface-2);
  clip-path: polygon(0 0, 100% 0, 50% 100%);
  transform-origin: top center;
  transition: transform var(--dur-flap) var(--ease);
  z-index: 1;
}}
.inv-wrap.open .inv-flap {{ transform: perspective(500px) rotateX(180deg); }}
.inv-card {{
  position: relative; z-index: 2;
  background: var(--om-surface); border: 1px solid var(--om-line); border-radius: 10px;
  padding: 20px; text-align: start;
  opacity: 0; transform: scale(0.98);
  transition: opacity var(--dur-med) var(--ease), transform var(--dur-med) var(--ease);
}}
.inv-wrap.open .inv-card {{ opacity: 1; transform: scale(1); }}
.inv-line {{ opacity: 0; transform: translateY(8px); transition: opacity var(--dur-fast) var(--ease), transform var(--dur-fast) var(--ease); }}
.inv-wrap.open .inv-line.l1 {{ opacity: 1; transform: none; transition-delay: 80ms; }}
.inv-wrap.open .inv-line.l2 {{ opacity: 1; transform: none; transition-delay: 140ms; }}
.inv-wrap.open .inv-line.l3 {{ opacity: 1; transform: none; transition-delay: 200ms; }}

/* 2. Step transition */
.step-pane {{ width: 82%; padding: 16px; background: var(--om-surface); border: 1px solid var(--om-line); border-radius: 6px; transition: opacity var(--dur-fast) var(--ease), transform var(--dur-fast) var(--ease); }}
.step-pane.leaving {{ opacity: 0; transform: translateX(-12px); }}
.step-pane.entering {{ opacity: 0; transform: translateX(12px); }}

/* 3. Sheet open */
.scrim {{ position: absolute; inset: 0; background: rgba(29,27,25,0.4); opacity: 0; transition: opacity var(--dur-fast) var(--ease); }}
.scrim.open {{ opacity: 1; }}
.sheet-panel {{
  position: absolute; inset-block: 0; inset-inline-end: 0; width: 220px;
  background: var(--om-surface); border-inline-start: 1px solid var(--om-line);
  padding: 16px;
  box-shadow: 0 12px 32px rgba(29,27,25,.14), 0 2px 6px rgba(29,27,25,.08);
  transform: translateX(100%);
  transition: transform var(--dur-med) var(--ease);
}}
.sheet-panel.open {{ transform: translateX(0); }}

/* 4. Continue button press */
.btn-press {{
  height: 48px; padding: 0 28px; border-radius: 6px; border: 0;
  background: var(--om-accent); color: var(--om-on-accent);
  font-size: 15px; font-weight: 600;
  transition: transform 150ms var(--ease), background-color 150ms var(--ease);
}}
.btn-press.pressed {{ background: var(--om-accent-press); transform: translateY(1px); }}
</style>
</head>
<body>
<main class="board">
  <div class="cell">
    <div class="placard-label">01 · INVITATION REVEAL</div>
    <div class="placard-rule"></div>
    <div style="font-size:13px;color:var(--om-ink-2)">240ms fade/scale + 60ms stagger + 400ms CSS flap</div>
    <div class="stage">
      <div id="inv" class="inv-wrap">
        <div class="inv-flap"></div>
        <div class="inv-card">
          <div class="placard-label inv-line l1">AN INVITATION</div>
          <div style="font-family:'Fraunces',serif;font-size:20px;margin-top:6px" class="inv-line l2">Summer in Alexandria</div>
          <div style="font-size:13px;color:var(--om-ink-2);margin-top:4px" class="inv-line l3">From Ali</div>
        </div>
      </div>
    </div>
  </div>

  <div class="cell">
    <div class="placard-label">02 · STEP TRANSITION</div>
    <div class="placard-rule"></div>
    <div style="font-size:13px;color:var(--om-ink-2)">180ms fade + 12px inline-axis translate</div>
    <div class="stage">
      <div id="step" class="step-pane">
        <div id="step-label" class="placard-label">STEP 01 · STORY</div>
        <div id="step-title" style="font-family:'Fraunces',serif;font-size:20px;margin-top:6px">Who is this museum for?</div>
      </div>
    </div>
  </div>

  <div class="cell">
    <div class="placard-label">03 · SHEET OPEN</div>
    <div class="placard-rule"></div>
    <div style="font-size:13px;color:var(--om-ink-2)">240ms panel slide + 40% ink scrim</div>
    <div class="stage">
      <div id="scrim" class="scrim"></div>
      <div id="sheet" class="sheet-panel">
        <div class="placard-label">IDEAS</div>
        <div class="placard-rule"></div>
        <div style="font-size:14px;font-weight:600;margin-top:8px">Ideas for your museum</div>
        <div style="font-size:12px;color:var(--om-ink-2);margin-top:6px">Hairline-separated suggestions</div>
      </div>
    </div>
  </div>

  <div class="cell">
    <div class="placard-label">04 · CONTINUE BUTTON PRESS</div>
    <div class="placard-rule"></div>
    <div style="font-size:13px;color:var(--om-ink-2)">1px vertical translate + accent-press (#641D1D)</div>
    <div class="stage">
      <button id="btn" class="btn-press" type="button">Continue</button>
    </div>
  </div>
</main>
<script>
window.runMotionSequence = async function() {{
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  await sleep(300);
  // 1. Invitation reveal
  document.getElementById('inv').classList.add('open');
  await sleep(700);
  // 2. Step transition
  const step = document.getElementById('step');
  step.classList.add('leaving');
  await sleep(190);
  document.getElementById('step-label').textContent = 'STEP 02 · SIZE';
  document.getElementById('step-title').textContent = 'How big is it?';
  step.classList.remove('leaving');
  step.classList.add('entering');
  void step.offsetWidth;
  step.classList.remove('entering');
  await sleep(500);
  // 3. Sheet open
  document.getElementById('scrim').classList.add('open');
  document.getElementById('sheet').classList.add('open');
  await sleep(600);
  // 4. Button press
  const btn = document.getElementById('btn');
  btn.classList.add('pressed');
  await sleep(260);
  btn.classList.remove('pressed');
  await sleep(400);
}};
</script>
</body>
</html>"""


def start_static_server(directory: Path):
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(directory))

    class QuietHandler(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=str(directory), **kwargs)

        def log_message(self, format, *args):
            pass

    httpd = socketserver.TCPServer(("127.0.0.1", 0), QuietHandler)
    port = httpd.server_address[1]
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    return httpd, port


def make_contact_sheet(images: list[tuple[str, Path]], out_path: Path, cols: int = 3, tile_w: int = 640, tile_h: int = 400) -> None:
    rows = (len(images) + cols - 1) // cols
    pad = 24
    header = 36
    canvas_w = cols * tile_w + (cols + 1) * pad
    canvas_h = rows * (tile_h + header) + (rows + 1) * pad
    canvas = Image.new("RGB", (canvas_w, canvas_h), (247, 244, 238))
    draw = ImageDraw.Draw(canvas)

    for idx, (label, path) in enumerate(images):
        if not path.exists():
            continue
        r = idx // cols
        c = idx % cols
        x = pad + c * (tile_w + pad)
        y = pad + r * (tile_h + header + pad)
        draw.text((x, y + 8), label, fill=(29, 27, 25))
        im = Image.open(path).convert("RGB")
        im.thumbnail((tile_w, tile_h), Image.Resampling.LANCZOS)
        # Center inside framed tile box
        draw.rectangle([x - 1, y + header - 1, x + tile_w + 1, y + header + tile_h + 1], outline=(226, 220, 210), fill=(255, 255, 255))
        ox = x + (tile_w - im.width) // 2
        oy = y + header + (tile_h - im.height) // 2
        canvas.paste(im, (ox, oy))

    canvas.save(out_path, "PNG")


def main() -> None:
    GATE0_DIR.mkdir(parents=True, exist_ok=True)
    if TMP_SITE.exists():
        shutil.rmtree(TMP_SITE)
    (TMP_SITE / "crops").mkdir(parents=True, exist_ok=True)

    # Copy fonts + exported crops into temp static folder
    shutil.copytree(ROOT / "apps" / "web" / "public" / "fonts", TMP_SITE / "fonts")

    # Copy all 3 preset desktop & phone webp crops
    shutil.copy(ROOT / "apps" / "web" / "public" / "hero" / "hero-desktop-1600.webp", TMP_SITE / "crops" / "hero-late-afternoon-desktop.webp")
    shutil.copy(ROOT / "apps" / "web" / "public" / "hero" / "hero-phone-720.webp", TMP_SITE / "crops" / "hero-late-afternoon-phone.webp")
    for alt in ("morning", "dusk"):
        shutil.copy(ROOT / "docs" / "redesign" / "alternates" / f"hero-{alt}-desktop-1600.webp", TMP_SITE / "crops" / f"hero-{alt}-desktop.webp")
        shutil.copy(ROOT / "docs" / "redesign" / "alternates" / f"hero-{alt}-phone-720.webp", TMP_SITE / "crops" / f"hero-{alt}-phone.webp")

    (TMP_SITE / "specimen.html").write_text(build_type_specimen_html(), encoding="utf-8")
    (TMP_SITE / "motion.html").write_text(build_motion_sheet_html(), encoding="utf-8")
    for preset, label in [("morning", "OPTION A · MORNING"), ("late-afternoon", "OPTION B · LATE AFTERNOON"), ("dusk", "OPTION C · DUSK")]:
        (TMP_SITE / f"landing-{preset}-desktop.html").write_text(build_landing_mockup_html(preset, label, False), encoding="utf-8")
        (TMP_SITE / f"landing-{preset}-phone.html").write_text(build_landing_mockup_html(preset, label, True), encoding="utf-8")

    httpd, port = start_static_server(TMP_SITE)
    base = f"http://127.0.0.1:{port}"

    with sync_playwright() as p:
        browser = p.chromium.launch()

        # 1. Type Specimen (Desktop 1440x900 + Phone 390x844)
        for vp_name, w, h in [("desktop-1440x900", 1440, 900), ("phone-390x844", 390, 844)]:
            ctx = browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=2)
            page = ctx.new_page()
            page.goto(f"{base}/specimen.html", wait_until="networkidle")
            page.evaluate("() => document.fonts.ready")
            page.wait_for_timeout(300)
            page.screenshot(path=str(GATE0_DIR / f"type-specimen-{vp_name}.png"), full_page=True)
            ctx.close()

        # 2. All 3 Hero Landing Mockups (Desktop 1440x900 + Phone 390x844)
        for preset in ("morning", "late-afternoon", "dusk"):
            for vp_name, kind, w, h in [("desktop-1440x900", "desktop", 1440, 900), ("phone-390x844", "phone", 390, 844)]:
                ctx = browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=2)
                page = ctx.new_page()
                page.goto(f"{base}/landing-{preset}-{kind}.html", wait_until="networkidle")
                page.evaluate("() => document.fonts.ready")
                page.wait_for_timeout(200)
                page.screenshot(path=str(GATE0_DIR / f"landing-mockup-{preset}-{vp_name}.png"), full_page=False)
                ctx.close()

        # 3. Motion sheet recordings (normal + reduced motion)
        for mode, reduced in [("normal", "no-preference"), ("reduced", "reduce")]:
            vid_dir = TMP_SITE / f"vid-{mode}"
            vid_dir.mkdir(exist_ok=True)
            ctx = browser.new_context(
                viewport={"width": 1200, "height": 760},
                reduced_motion=reduced,
                record_video_dir=str(vid_dir),
                record_video_size={"width": 1200, "height": 760},
            )
            page = ctx.new_page()
            page.goto(f"{base}/motion.html", wait_until="networkidle")
            page.evaluate("() => document.fonts.ready")
            page.evaluate("() => window.runMotionSequence()")
            page.screenshot(path=str(GATE0_DIR / f"motion-sheet-{mode}-end.png"))
            vid_path = page.video.path()
            ctx.close()
            shutil.copy(vid_path, GATE0_DIR / f"motion-sheet-{mode}.webm")

        browser.close()

    httpd.shutdown()

    # 4. Assemble hero-options-board.png (3 desktop + 3 phone side by side)
    make_contact_sheet(
        [
            ("A: Morning (Desktop 1440x900)", GATE0_DIR / "landing-mockup-morning-desktop-1440x900.png"),
            ("B: Late Afternoon [CHOSEN] (Desktop)", GATE0_DIR / "landing-mockup-late-afternoon-desktop-1440x900.png"),
            ("C: Dusk (Desktop 1440x900)", GATE0_DIR / "landing-mockup-dusk-desktop-1440x900.png"),
            ("A: Morning (Phone 390x844)", GATE0_DIR / "landing-mockup-morning-phone-390x844.png"),
            ("B: Late Afternoon [CHOSEN] (Phone)", GATE0_DIR / "landing-mockup-late-afternoon-phone-390x844.png"),
            ("C: Dusk (Phone 390x844)", GATE0_DIR / "landing-mockup-dusk-phone-390x844.png"),
        ],
        GATE0_DIR / "hero-options-board.png",
        cols=3,
        tile_w=540,
        tile_h=380,
    )

    # 5. Assemble 3-Reference Comparison Sheet (Section 2B.6)
    make_contact_sheet(
        [
            ("OUR MUSEUM - Gate 0 Chosen (Late Afternoon)", GATE0_DIR / "landing-mockup-late-afternoon-desktop-1440x900.png"),
            ("REF 1 - Fondation Beyeler (Museum / Gallery)", REFS_DIR / "ref-01-gallery.png"),
            ("REF 2 - Kinfolk (Editorial Typography)", REFS_DIR / "ref-02-editorial.png"),
            ("REF 3 - Things (Calm Product App)", REFS_DIR / "ref-03-product.png"),
        ],
        GATE0_DIR / "reference-comparison.png",
        cols=2,
        tile_w=720,
        tile_h=450,
    )

    shutil.rmtree(TMP_SITE, ignore_errors=True)
    print(f"[render_gate0_board.py] Gate 0 artifacts written to {GATE0_DIR}")


if __name__ == "__main__":
    main()
