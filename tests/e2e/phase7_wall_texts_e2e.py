"""
Phase 7 — Words on the Walls: Full 23-Step Dual-Context Browser E2E & Screenshot Suite.

Verifies the REAL deployed application (Hugging Face Static Space + Cloudflare Workers D1 API
+ Cloudflare Durable Objects Realtime) with TWO genuinely isolated Chromium browser contexts
(Creator & Guest), captures real browser screenshots of all 11 visual styles, Arabic shaping,
special walls, and mobile editor into `docs/wall-text-previews/phase-7/`, and cleans up every
created test museum via `Delete everything`.

Usage:
  python tests/e2e/phase7_wall_texts_e2e.py --url https://aliiis-museum-web.static.hf.space --api https://our-museum-api.our-museum-realtime-edge.workers.dev --screenshots docs/wall-text-previews/phase-7
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import time
import urllib.request
import urllib.error
from pathlib import Path
from typing import Any
from playwright.sync_api import sync_playwright, Browser, BrowserContext, Page

ALL_11_STYLES = [
    ("01", "golden-engraved", "Welcome to Our Museum ✨", "أهلاً وسهلاً بكم في متحفنا ❤️"),
    ("02", "neon", "Electric Love Tonight ❤️", "كل ذكرى هنا لها حكاية جميلة ✨"),
    ("03", "chalkboard", "Coffee & Polaroids ☕", "ذكرياتنا الجميلة معاً ☕"),
    ("04", "handwritten-ink", "Dear Love, Always Yours", "رسالة حب مكتوبة من القلب 💌"),
    ("05", "calligraphy", "Timeless Memories", "أهلاً وسهلاً بكم في متحفنا ❤️"),
    ("06", "animated-brush", "Painted With Joy 🎨", "لحظات مرسومة بالحب 🎨"),
    ("07", "flower-wreath", "Blooming Together 🌸", "تزهر أيامنا معاً بالحب 🌸"),
    ("08", "string-lights", "Under Warm Lights ✨", "تحت الأضواء الدافئة معك ✨"),
    ("09", "balloons", "Happy Birthday! 🎂", "عيد ميلاد سعيد يا أغلى الناس 🎂"),
    ("10", "carved-stone", "Carved In Time 🏛️", "ذكريات خالدة عبر الزمن 🏛️"),
    ("11", "confetti", "Celebrate Every Day 🎉", "نحتفل بكل لحظة جميلة 🎉"),
]


def wait_for_diag(page: Page, predicate_js: str, timeout_ms: int = 20_000) -> Any:
    deadline = time.time() + timeout_ms / 1000.0
    last_val = None
    while time.time() < deadline:
        last_val = page.evaluate(f"() => {{ const d = window.__WALK_DIAGNOSTICS__?.(); return d ? ({predicate_js}) : null; }}")
        if last_val:
            return last_val
        page.wait_for_timeout(150)
    snap = page.evaluate("() => { const d = window.__WALK_DIAGNOSTICS__?.(); return d ? { mp: d.multiplayer?.status, gbCount: d.guestbook?.count, allow: d.guestbook?.allowGuestbook } : null; }")
    raise AssertionError(f"Timed out waiting for diagnostics predicate: {predicate_js} (last={last_val}, snap={snap})")


def position_facing_slot(page: Page, special: str, dist: float = 2.05) -> bool:
    return bool(
        page.evaluate(
            """([special, dist]) => {
              const d = window.__WALK_DIAGNOSTICS__?.();
              if (!d || !d.layoutSlots || !d.setPlayerPose) return false;
              const slot = d.layoutSlots.find(s => s.special === special);
              if (!slot) return false;
              const rad = (slot.rotationY * Math.PI) / 180;
              const nx = Math.sin(rad);
              const nz = Math.cos(rad);
              const px = slot.position[0] + nx * dist;
              const pz = slot.position[2] + nz * dist;
              // Camera forward is (-sin(yaw), -cos(yaw)); face (-nx, -nz) -> yaw = rad
              d.setPlayerPose({ x: px, z: pz, yawRad: rad });
              return true;
            }""",
            [special, dist],
        )
    )


def http_json(url: str, payload: dict[str, Any], headers: dict[str, str] | None = None) -> tuple[int, dict[str, Any]]:
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=data,
        method="POST",
        headers={"Content-Type": "application/json", **(headers or {})},
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as err:
        raw = err.read().decode("utf-8", errors="replace")
        try:
            body = json.loads(raw)
        except Exception:
            body = {"raw": raw}
        return err.code, body


def run_e2e(base_url: str, api_url: str, screenshots_dir: Path | None) -> dict[str, Any]:
    if screenshots_dir:
        screenshots_dir.mkdir(parents=True, exist_ok=True)

    results: dict[str, Any] = {
        "steps_passed": [],
        "screenshots": [],
        "console_errors": [],
        "page_errors": [],
        "perf": {},
    }

    def mark(name: str) -> None:
        results["steps_passed"].append(name)
        print(f"[PASS] {name}")

    def snap(page: Page, filename: str) -> None:
        if not screenshots_dir:
            return
        out = screenshots_dir / filename
        page.screenshot(path=str(out))
        results["screenshots"].append(str(out))
        print(f"[SHOT] {filename}")

    with sync_playwright() as p:
        browser: Browser = p.chromium.launch(
            headless=True,
            args=[
                "--use-gl=angle",
                "--use-angle=swiftshader",
                "--enable-webgl",
                "--ignore-gpu-blocklist",
            ],
        )
        creator_ctx: BrowserContext = browser.new_context(viewport={"width": 1280, "height": 840})
        guest_ctx: BrowserContext = browser.new_context(viewport={"width": 1280, "height": 840})
        mobile_ctx: BrowserContext = browser.new_context(
            viewport={"width": 390, "height": 844},
            has_touch=True,
            is_mobile=True,
        )

        creator_page = creator_ctx.new_page()
        guest_page = guest_ctx.new_page()
        mobile_page = mobile_ctx.new_page()

        for label, pg in [("creator", creator_page), ("guest", guest_page), ("mobile", mobile_page)]:
            pg.on("console", lambda m, lbl=label: results["console_errors"].append(f"{lbl}: {m.text}") if m.type == "error" else None)
            pg.on("pageerror", lambda e, lbl=label: results["page_errors"].append(f"{lbl}: {e}"))

        share_url = ""
        try:
            # 1. Creator opens Creator Wizard
            creator_page.goto(f"{base_url.rstrip('/')}/#create", wait_until="networkidle")
            creator_page.get_by_test_id("creator-wizard").wait_for(timeout=15_000)
            mark("01_creator_opens_wizard")

            # Set quick small 2-photo layout so Lobby, Gallery, Nook (guestbook + final) exist cleanly
            creator_page.get_by_test_id("wizard-step-tab-size").click()
            photo_input = creator_page.locator('input[type="text"], input[type="number"]').first
            photo_input.fill("12")
            creator_page.wait_for_timeout(300)

            # 2. Go to Walls step and open the Start from a template Sheet
            creator_page.get_by_test_id("wizard-step-tab-walls").click()
            creator_page.get_by_test_id("step-walls").wait_for(timeout=10_000)
            creator_page.get_by_test_id("walls-open-templates-btn").click()
            creator_page.get_by_test_id("occasion-template-grid").wait_for(timeout=5_000)
            # Verify all 9 occasion template cards exist
            occasion_count = creator_page.locator('[data-testid^="occasion-card-"]').count()
            assert occasion_count == 9, f"Expected 9 occasion templates, got {occasion_count}"
            mark("02_creator_opens_walls_with_9_occasions")

            # 3. Choose Valentine occasion template (confirm inside sheet if existing text)
            creator_page.get_by_test_id("occasion-card-valentine").locator("button").click()
            confirm_tpl = creator_page.locator('[data-testid="occasion-template-confirm-apply"]')
            if confirm_tpl.count() > 0 and confirm_tpl.is_visible():
                confirm_tpl.click()
            creator_page.get_by_test_id("occasion-template-notice").wait_for(timeout=5_000)
            # Expand More options disclosure for recipient name & font controls
            more_btn = creator_page.get_by_test_id("walls-more-options-btn")
            if more_btn.get_attribute("aria-expanded") != "true":
                more_btn.click()
            creator_page.get_by_test_id("walls-recipient-input").fill("Sara")
            mark("03_occasion_template_applied")

            # Capture ALL 11 visual styles in real 3D WebGL preview (with EN & AR!)
            creator_page.get_by_test_id("wall-slot-btn-slot_welcome").click()
            creator_page.get_by_test_id("wall-text-3d-preview").wait_for(timeout=15_000)
            creator_page.wait_for_timeout(1200)

            if screenshots_dir:
                for idx_str, style_id, en_sample, ar_sample in ALL_11_STYLES:
                    creator_page.get_by_test_id("walls-lang-tab-en").click()
                    creator_page.get_by_test_id("wall-text-input-en").fill(en_sample)
                    creator_page.get_by_test_id("walls-lang-tab-ar").click()
                    creator_page.get_by_test_id("wall-text-input-ar").fill(ar_sample)
                    creator_page.get_by_test_id(f"wall-style-btn-{style_id}").click()
                    # Wait for WebGL canvas + font draw
                    creator_page.wait_for_timeout(450)
                    preview_box = creator_page.get_by_test_id("wall-text-3d-preview")
                    preview_box.screenshot(path=str(screenshots_dir / f"style-{idx_str}-{style_id}.png"))
                    results["screenshots"].append(str(screenshots_dir / f"style-{idx_str}-{style_id}.png"))
                print("[SHOT] All 11 visual styles captured in real 3D WebGL!")

            # 4 & 5. Configure Lobby Welcome Wall with bilingual EN + AR, Golden Engraved + Amiri
            creator_page.get_by_test_id("wall-slot-btn-slot_welcome").click()
            creator_page.get_by_test_id("walls-lang-tab-en").click()
            creator_page.get_by_test_id("wall-text-input-en").fill("Welcome Sara to Our Museum ❤️")
            creator_page.get_by_test_id("walls-lang-tab-ar").click()
            creator_page.get_by_test_id("wall-text-input-ar").fill("أهلاً وسهلاً بكم في متحفنا ❤️")
            creator_page.get_by_test_id("wall-style-btn-golden-engraved").click()
            creator_page.get_by_test_id("wall-font-select").select_option("amiri")
            creator_page.wait_for_timeout(600)
            snap(creator_page, "creator-live-preview.png")
            creator_page.get_by_test_id("wall-save-btn").click()
            mark("04_05_lobby_welcome_bilingual_saved")

            # 6. Configure Final Message Wall with Flower Wreath
            creator_page.get_by_test_id("wall-slot-btn-slot_message").click()
            creator_page.get_by_test_id("walls-lang-tab-en").click()
            creator_page.get_by_test_id("wall-text-input-en").fill("I love you forever ❤️")
            creator_page.get_by_test_id("walls-lang-tab-ar").click()
            creator_page.get_by_test_id("wall-text-input-ar").fill("كل ذكرى هنا لها حكاية جميلة ❤️")
            creator_page.get_by_test_id("wall-style-btn-flower-wreath").click()
            creator_page.get_by_test_id("wall-save-btn").click()
            mark("06_final_message_wall_saved")

            # 7. Ensure guestbook writing is enabled
            gb_toggle = creator_page.get_by_test_id("walls-allow-guestbook-toggle")
            assert gb_toggle.get_attribute("aria-checked") == "true", "Expected allowGuestbook enabled by default"
            mark("07_guestbook_enabled")

            # Capture Mobile Editor screenshots (390x844 EN + AR RTL)
            if screenshots_dir:
                mobile_page.goto(f"{base_url.rstrip('/')}/#create", wait_until="networkidle")
                step_tab = mobile_page.get_by_test_id("wizard-step-tab-walls")
                if step_tab.is_visible():
                    step_tab.click()
                else:
                    mobile_page.locator(".om-stepper-mobile-trigger").first.click()
                    mobile_page.get_by_test_id("wizard-step-tab-walls-mobile").click()
                mobile_page.get_by_test_id("step-walls").wait_for(timeout=10_000)
                mobile_page.wait_for_timeout(900)
                snap(mobile_page, "mobile-editor-en.png")
                # Switch mobile UI to Arabic RTL
                mobile_page.get_by_test_id("lang-btn-ar").click()
                mobile_page.wait_for_timeout(700)
                assert mobile_page.evaluate("() => document.documentElement.dir") == "rtl"
                snap(mobile_page, "mobile-editor-ar-rtl.png")
                mark("08_mobile_editor_en_and_ar_rtl_verified")

            # 9. Creator publishes museum to real Cloudflare D1 API & obtains share URL
            creator_page.get_by_test_id("wizard-step-tab-preview").click()
            creator_page.get_by_test_id("share-publish-btn").wait_for(timeout=10_000)
            creator_page.get_by_test_id("share-publish-btn").click()
            share_input = creator_page.get_by_test_id("share-link-url")
            share_input.wait_for(timeout=30_000)
            share_url = share_input.input_value().strip()
            assert "#visit/" in share_url, f"Invalid share URL: {share_url}"
            share_token = share_url.split("#visit/", 1)[1].split("?", 1)[0]
            mark("09_creator_published_museum")

            # Creator enters live 3D museum
            creator_page.get_by_test_id("share-walk-together-btn").click()
            wait_for_diag(creator_page, "d.sceneSource === 'generated' && d.wallTexts && d.wallTexts.hasWelcomeWall")
            wait_for_diag(creator_page, "d.multiplayer && d.multiplayer.status === 'connected'", 25_000)
            mark("09b_creator_connected_in_3d")

            # 10. Guest opens real share link in isolated context
            guest_page.goto(share_url, wait_until="networkidle")
            guest_page.get_by_test_id("guest-unwrap-btn").wait_for(timeout=25_000)
            guest_page.get_by_test_id("guest-unwrap-btn").click()
            # Phase 9 lazy-loads the 3D CharacterCustomizer + B10 avatar chunk over HTTPS (~11s cold)
            guest_page.get_by_test_id("guest-enter-3d-btn").wait_for(timeout=25_000)
            guest_page.get_by_test_id("guest-enter-3d-btn").click()
            wait_for_diag(guest_page, "d.sceneSource === 'generated' && d.wallTexts && d.wallTexts.hasWelcomeWall", 25_000)
            wait_for_diag(guest_page, "d.multiplayer && d.multiplayer.status === 'connected'", 25_000)
            mark("10_guest_entered_museum_live")

            # 11. Verify Guest sees Lobby Welcome Wall, Final Message Wall, and Guestbook Wall + capture screenshots
            guest_wt = guest_page.evaluate("() => window.__WALK_DIAGNOSTICS__().wallTexts")
            assert guest_wt["hasWelcomeWall"] is True
            assert guest_wt["hasFinalMessageWall"] is True
            assert guest_wt["hasGuestbookWall"] is True
            assert guest_wt["renderedWallTextCount"] >= 3

            if screenshots_dir:
                assert position_facing_slot(guest_page, "welcome", 2.0)
                guest_page.wait_for_timeout(800)
                snap(guest_page, "lobby-welcome-wall.png")
                # Switch Guest to Arabic via Menu Sheet to capture Arabic shaping on the real 3D Lobby Welcome Wall!
                guest_page.get_by_test_id("hud-menu-btn").click()
                guest_page.get_by_test_id("lang-btn-ar").click()
                guest_page.keyboard.press("Escape")
                guest_page.wait_for_timeout(1200)
                snap(guest_page, "arabic-shaping-rtl.png")
                # Switch back to English and face Final Message Wall
                guest_page.get_by_test_id("hud-menu-btn").click()
                guest_page.get_by_test_id("lang-btn-en").click()
                guest_page.keyboard.press("Escape")
                guest_page.wait_for_timeout(500)
                assert position_facing_slot(guest_page, "message", 2.0)
                guest_page.wait_for_timeout(900)
                snap(guest_page, "final-message-wall.png")
            mark("11_guest_verified_3d_walls")

            # 12. Guest submits a persistent bilingual Arabic + English + emoji guestbook entry (via Menu Sheet)
            guest_page.get_by_test_id("hud-menu-btn").click()
            guest_page.get_by_test_id("walk-guestbook-btn").click()
            guest_page.get_by_test_id("guestbook-modal").wait_for(timeout=8_000)
            msg1 = "أجمل متحف في العالم ❤️ Best museum ever!"
            guest_page.get_by_test_id("guestbook-input").fill(msg1)
            guest_page.get_by_test_id("guestbook-submit-btn").click()
            wait_for_diag(guest_page, "d.guestbook && d.guestbook.count === 1", 15_000)
            mark("12_guest_submitted_bilingual_entry")

            # 13 & 14. Creator sees it LIVE WITHOUT refreshing & both agree on exact ID, text, authorRole!
            wait_for_diag(creator_page, "d.guestbook && d.guestbook.count === 1", 15_000)
            g_entry = guest_page.evaluate("() => window.__WALK_DIAGNOSTICS__().guestbook.entries[0]")
            c_entry = creator_page.evaluate("() => window.__WALK_DIAGNOSTICS__().guestbook.entries[0]")
            assert g_entry["id"] == c_entry["id"], f"ID mismatch: {g_entry} vs {c_entry}"
            assert g_entry["text"] == msg1 and c_entry["text"] == msg1
            assert g_entry["authorRole"] == "guest" and c_entry["authorRole"] == "guest"
            assert g_entry["createdAt"] == c_entry["createdAt"]
            mark("13_14_creator_received_live_exact_match")

            if screenshots_dir:
                snap(guest_page, "guestbook-modal-live.png")
                guest_page.get_by_test_id("guestbook-close-btn").click()
                assert position_facing_slot(guest_page, "guestbook", 2.0)
                guest_page.wait_for_timeout(900)
                snap(guest_page, "guestbook-wall-3d.png")

            # 15 & 16. Refresh & reopen BOTH clients from scratch and confirm persistence from D1!
            guest_page.goto("about:blank")
            guest_page.goto(share_url, wait_until="networkidle")
            guest_page.get_by_test_id("guest-unwrap-btn").wait_for(timeout=25_000)
            guest_page.get_by_test_id("guest-unwrap-btn").click()
            guest_page.get_by_test_id("guest-enter-3d-btn").click()
            wait_for_diag(guest_page, "d.guestbook && d.guestbook.count === 1", 20_000)
            wait_for_diag(guest_page, "d.multiplayer && d.multiplayer.status === 'connected'", 20_000)

            creator_page.goto("about:blank")
            creator_page.goto(f"{base_url.rstrip('/')}/#create", wait_until="networkidle")
            creator_page.get_by_test_id("wizard-step-tab-preview").wait_for(timeout=15_000)
            creator_page.get_by_test_id("wizard-step-tab-preview").click()
            creator_page.get_by_test_id("share-walk-together-btn").wait_for(timeout=15_000)
            creator_page.get_by_test_id("share-walk-together-btn").click()
            wait_for_diag(creator_page, "d.guestbook && d.guestbook.count === 1", 20_000)
            wait_for_diag(creator_page, "d.multiplayer && d.multiplayer.status === 'connected'", 20_000)
            mark("15_16_persisted_across_full_refresh_both_clients")

            # 17 & 18. Guest attempts HTML/script injection -> harmless plain text, ZERO XSS execution
            xss_payload = "<script>window.__PHASE7_XSS=1</script><img src=x onerror='window.__PHASE7_XSS=1'>"
            guest_page.get_by_test_id("hud-menu-btn").click()
            guest_page.get_by_test_id("walk-guestbook-btn").click()
            guest_page.get_by_test_id("guestbook-input").fill(xss_payload)
            guest_page.get_by_test_id("guestbook-submit-btn").click()
            wait_for_diag(guest_page, "d.guestbook && d.guestbook.count === 2", 15_000)
            wait_for_diag(creator_page, "d.guestbook && d.guestbook.count === 2", 15_000)

            assert guest_page.evaluate("() => window.__PHASE7_XSS === undefined")
            assert creator_page.evaluate("() => window.__PHASE7_XSS === undefined")
            assert guest_page.locator('[data-testid="guestbook-entries-list"] script').count() == 0
            assert xss_payload in guest_page.get_by_test_id("guestbook-entries-list").inner_text()
            guest_page.get_by_test_id("guestbook-close-btn").click()
            mark("17_18_xss_rendered_harmlessly_as_text")

            # 19. Disable guestbook -> confirm server rejects guest submission with 403 GUESTBOOK_DISABLED
            creator_page.get_by_test_id("hud-menu-btn").click()
            creator_page.get_by_test_id("walk-guestbook-btn").click()
            creator_page.get_by_test_id("guestbook-toggle-allow-btn").click()
            wait_for_diag(creator_page, "d.guestbook && d.guestbook.allowGuestbook === false", 10_000)

            off_res = guest_page.evaluate(
                """async ([apiUrl, token]) => {
                  const r = await fetch(`${apiUrl}/api/share/guestbook`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ shareToken: token, slotId: "slot_guestbook", text: "Should fail when off" }),
                  });
                  return { status: r.status, body: await r.json() };
                }""",
                [api_url.rstrip("/"), share_token],
            )
            assert off_res["status"] == 403 and off_res["body"].get("code") == "GUESTBOOK_DISABLED", f"Expected 403 GUESTBOOK_DISABLED, got {off_res}"
            mark("19_disabled_guestbook_rejected_server_side")

            # 20. Re-enable guestbook & test another valid entry
            creator_page.get_by_test_id("guestbook-toggle-allow-btn").click()
            wait_for_diag(creator_page, "d.guestbook && d.guestbook.allowGuestbook === true", 10_000)
            guest_page.get_by_test_id("hud-menu-btn").click()
            guest_page.get_by_test_id("walk-guestbook-btn").click()
            guest_page.get_by_test_id("guestbook-input").fill("Re-enabled note! ✨")
            guest_page.get_by_test_id("guestbook-submit-btn").click()
            wait_for_diag(guest_page, "d.guestbook && d.guestbook.count === 3", 15_000)
            wait_for_diag(creator_page, "d.guestbook && d.guestbook.count === 3", 15_000)
            mark("20_reenabled_guestbook_accepts_entry")

            # 21 & 22. Owner deletes XSS entry -> persists & synchronizes LIVE to Guest!
            entries_before_del = creator_page.evaluate("() => window.__WALK_DIAGNOSTICS__().guestbook.entries")
            xss_entry_id = next(e["id"] for e in entries_before_del if "<script>" in e["text"])
            creator_page.get_by_test_id(f"guestbook-delete-{xss_entry_id}").click()
            wait_for_diag(creator_page, "d.guestbook && d.guestbook.count === 2", 15_000)
            wait_for_diag(guest_page, "d.guestbook && d.guestbook.count === 2", 15_000)
            guest_ids = guest_page.evaluate("() => window.__WALK_DIAGNOSTICS__().guestbook.entries.map(e => e.id)")
            assert xss_entry_id not in guest_ids
            mark("21_22_owner_deletion_synced_live_to_guest")

            # Record live performance snapshot (draw calls, textures, FPS, heap)
            results["perf"] = creator_page.evaluate("() => window.__WALK_DIAGNOSTICS__().perf")

            # 23. Stop Sharing -> verify Guest is evicted and cannot reopen
            creator_page.get_by_test_id("guestbook-close-btn").click()
            creator_page.locator('button[aria-label*="Exit"], button:has-text("Exit")').first.click()
            creator_page.get_by_test_id("share-stop-btn").wait_for(timeout=10_000)
            creator_page.get_by_test_id("share-stop-btn").click()
            creator_page.get_by_test_id("share-stop-confirm-yes").wait_for(timeout=5_000)
            creator_page.get_by_test_id("share-stop-confirm-yes").click()
            wait_for_diag(guest_page, "d.multiplayer && d.multiplayer.status === 'revoked'", 15_000)
            guest_page.goto(share_url, wait_until="networkidle")
            guest_page.get_by_test_id("guest-error-revoked").wait_for(timeout=15_000)
            mark("23_stop_sharing_revoked_and_evicted_guest")

        finally:
            # Clean teardown: delete the test museum completely so D1 stays spotless!
            try:
                if creator_page.locator('[data-testid="share-delete-btn"]').count() == 0:
                    creator_page.goto(f"{base_url.rstrip('/')}/#create", wait_until="networkidle")
                    if creator_page.locator('[data-testid="wizard-step-tab-preview"]').count() > 0:
                        creator_page.get_by_test_id("wizard-step-tab-preview").click()
                if creator_page.locator('[data-testid="share-delete-btn"]').count() > 0:
                    creator_page.get_by_test_id("share-delete-btn").click()
                    creator_page.get_by_test_id("share-delete-confirm-yes").wait_for(timeout=5_000)
                    creator_page.get_by_test_id("share-delete-confirm-yes").click()
                    creator_page.wait_for_timeout(2000)
                    print("[CLEANUP] Test museum deleted cleanly from live D1.")
            except Exception as cleanup_err:
                print(f"[WARN] Cleanup error: {cleanup_err}")
            browser.close()

    return results


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--url", default="https://aliiis-museum-web.static.hf.space")
    parser.add_argument("--api", default="https://our-museum-api.our-museum-realtime-edge.workers.dev")
    parser.add_argument("--screenshots", default="")
    args = parser.parse_args()

    shot_dir = Path(args.screenshots) if args.screenshots else None
    res = run_e2e(args.url, args.api, shot_dir)
    print(json.dumps(res, indent=2, ensure_ascii=False))
    if res["page_errors"]:
        print("FAIL: page_errors detected!", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
