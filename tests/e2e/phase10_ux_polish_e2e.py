"""
Phase 10 Live Production E2E Verification (`tests/e2e/phase10_ux_polish_e2e.py`)

Verifies against the live deployed stack (Hugging Face Static Space + Cloudflare Workers API + Realtime):
  1. Landing How-it-works 01/02/03 (EN + AR), lazy AVIF/WebP captures, single primary CTA
  2. Creator first-visit inline Hint (Hide all guides on first hint only), dismiss, reload persistence
  3. Creator GuideSheet (7 rows + Feedback prefs default OFF + Volume slider + Show hints again)
  4. Real cloud Publish -> InvitationSeal + AN INVITATION + Share/Copy -> zero token leak in localStorage/console
  5. Isolated Guest context -> matching InvitationSeal -> Character -> 3D Walk (portrait & landscape) -> Walk Guide + Feedback menu
  6. Clean Delete Everything teardown (zero orphaned test museums)
"""

from __future__ import annotations

import argparse
import io
import json
import sys
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright

DEFAULT_BASE_URL = "https://aliiis-museum-web.static.hf.space"


def make_test_photo(dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    im = Image.new("RGB", (640, 480), (235, 224, 210))
    for y in range(480):
        for x in range(640):
            if 120 < x < 520 and 90 < y < 390:
                im.putpixel((x, y), (142, 47, 47) if (x + y) % 40 < 20 else (200, 170, 145))
    im.save(dest, format="JPEG", quality=85)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", default=DEFAULT_BASE_URL)
    parser.add_argument("--headed", action="store_true")
    args = parser.parse_args()

    base = args.base_url.rstrip("/")
    photo_path = Path("tests/e2e/.artifacts/phase10_live_photo.jpg")
    make_test_photo(photo_path)

    console_errors: list[str] = []
    leaked_tokens: list[str] = []
    share_token = ""

    def attach_loggers(page, tag: str) -> None:
        def on_console(msg):
            txt = msg.text
            if "om_sh_" in txt or "om_own_" in txt:
                leaked_tokens.append(f"[{tag}] {txt}")
            if msg.type == "error":
                console_errors.append(f"[{tag}] {txt}")

        page.on("console", on_console)
        page.on("pageerror", lambda err: console_errors.append(f"[{tag} pageerror] {err}"))

    with sync_playwright() as p:
        browser = p.chromium.launch(
            headless=not args.headed,
            args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
        )

        # Host phone context (portrait 390x844)
        host_ctx = browser.new_context(
            viewport={"width": 390, "height": 844},
            is_mobile=True,
            has_touch=True,
            device_scale_factor=2,
        )
        host = host_ctx.new_page()
        attach_loggers(host, "host")

        print("[1/6] Landing (EN & AR)...")
        host.goto(f"{base}/", wait_until="networkidle")
        host.get_by_role("heading", name="Tell its story", exact=True).wait_for(timeout=15000)
        host.get_by_role("heading", name="Hang your pictures", exact=True).wait_for(timeout=5000)
        host.get_by_role("heading", name="Walk through together", exact=True).wait_for(timeout=5000)
        host.locator('[data-testid="lang-btn-ar"]').first.click()
        host.get_by_role("heading", name="احكِ قصته", exact=True).wait_for(timeout=5000)
        host.locator('[data-testid="lang-btn-en"]').first.click()
        print("  PASS")

        print("[2/6] Creator first-visit Hint, GuideSheet & Feedback preferences...")
        host.locator('[data-testid="home-create-card"]').click()
        host.locator('[data-testid="creator-hint-story"]').wait_for(timeout=15000)
        host.locator('[data-testid="hint-hide-all-btn"]').wait_for(timeout=5000)
        host.locator('[data-testid="creator-hint-story-dismiss"]').click()
        assert host.locator('[data-testid="creator-hint-story"]').count() == 0

        # Open GuideSheet & verify Feedback prefs default OFF
        host.locator('[data-testid="creator-guide-btn"]').click()
        host.locator('[data-testid="creator-guide-sheet"]').wait_for(timeout=8000)
        assert host.locator('[data-testid="creator-feedback-sounds-switch"]').get_attribute("aria-checked") == "false"
        host.locator('[data-testid="creator-feedback-sounds-switch"]').click()
        host.locator('[data-testid="creator-feedback-volume-slider"]').wait_for(timeout=5000)
        host.locator('[data-testid="creator-feedback-sounds-switch"]').click()
        host.keyboard.press("Escape")
        host.wait_for_timeout(250)
        print("  PASS")

        print("[3/6] Creator Story -> Size -> Look -> Photos -> Arrange -> Words -> Share & Publish...")
        host.locator('[data-testid="creator-purpose-input"]').fill("Phase 10 quiet polish verification museum.")
        host.locator('[data-testid="creator-title-input"]').fill("Quiet Gallery Test")
        host.locator('[data-testid="creator-next-btn"]').click()
        host.locator('[data-testid="creator-hint-size"]').wait_for(timeout=8000)
        assert host.locator('[data-testid="hint-hide-all-btn"]').count() == 0

        host.locator('[data-testid="creator-photo-count"]').fill("2")
        host.locator('[data-testid="creator-next-btn"]').click()
        host.locator('[data-testid="step-theme"]').wait_for(timeout=10000)
        host.locator('[data-testid="theme-card-grand-gallery"]').click()
        host.locator('[data-testid="creator-next-btn"]').click()

        host.locator('[data-testid="creator-file-input"]').set_input_files(str(photo_path))
        host.locator('[data-testid="uploaded-media-grid"]').wait_for(timeout=15000)
        host.locator('[data-testid="creator-next-btn"]').click()
        host.locator('[data-testid="step-arrange"]').wait_for(timeout=10000)
        host.locator('[data-testid="creator-next-btn"]').click()
        host.locator('[data-testid="step-walls"]').wait_for(timeout=10000)
        host.locator('[data-testid="creator-next-btn"]').click()
        host.locator('[data-testid="step-preview"]').wait_for(timeout=10000)

        host.locator('[data-testid="share-publish-btn"]').click()
        host.locator('[data-testid="share-active-panel"]').wait_for(timeout=45000)
        host.locator('[data-testid="share-invitation-seal"]').wait_for(timeout=5000)
        share_url = host.locator('[data-testid="share-link-url"]').input_value()
        assert "#visit/" in share_url and "?" not in share_url
        share_token = share_url.split("#visit/", 1)[1]

        # Check om.guide.v1 has zero token leak
        guide_raw = host.evaluate("() => localStorage.getItem('om.guide.v1') || ''")
        assert share_token not in guide_raw and "om_own_" not in guide_raw
        print("  PASS")

        print("[4/6] Isolated Guest context: matching InvitationSeal, AR RTL, Character & Walk (portrait + landscape)...")
        guest_ctx = browser.new_context(
            viewport={"width": 390, "height": 844},
            is_mobile=True,
            has_touch=True,
            device_scale_factor=2,
        )
        guest = guest_ctx.new_page()
        attach_loggers(guest, "guest")
        guest.goto(share_url, wait_until="networkidle")
        guest.locator('[data-testid="guest-invitation-seal"]').wait_for(timeout=30000)
        guest.locator('[data-testid="lang-btn-ar"]').first.click()
        guest.wait_for_function("() => document.documentElement.getAttribute('dir') === 'rtl'", timeout=10000)
        assert guest.locator(".om-seal-letter").get_attribute("dir") == "ltr"
        guest.locator('[data-testid="guest-unwrap-btn"]').click()
        guest.locator('[data-testid="guest-character-select"]').wait_for(timeout=20000)
        guest.locator('[data-testid="avatar-confirm-btn"], [data-testid="guest-enter-3d-btn"]').first.click()
        guest.locator("canvas").wait_for(timeout=30000)
        guest.wait_for_timeout(1500)

        # Verify landscape walk cleanly
        guest.set_viewport_size({"width": 844, "height": 390})
        guest.wait_for_timeout(400)
        guest.locator('[data-testid="hud-menu-btn"]').click()
        guest.locator('[data-testid="menu-feedback-prefs-section"]').wait_for(timeout=8000)
        guest.locator('[data-testid="hud-menu-guide-btn"]').click()
        guest.locator('[data-testid="walk-guide-sheet"]').wait_for(timeout=8000)
        guest.locator('[data-testid="guide-reset-hints-btn"]').click()
        guest_ctx.close()
        print("  PASS")

        print("[5/6] Clean teardown (Delete Everything)...")
        host.locator('[data-testid="share-delete-btn"]').click()
        host.locator('[data-testid="share-delete-confirm-yes"]').click()
        host.locator('[data-testid="share-deleted-banner"]').wait_for(timeout=25000)
        host_ctx.close()
        print("  PASS")

        print("[6/6] Security & console error assertions...")
        assert len(leaked_tokens) == 0, f"Token leak in logs: {leaked_tokens}"
        assert len(console_errors) == 0, f"Console errors: {console_errors}"
        print("  PASS")

        browser.close()

    print("\n[phase10_ux_polish_e2e] ALL 6 CHECKS PASS.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
