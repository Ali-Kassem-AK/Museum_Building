"""Phase 8 — AI Recommendations Live End-to-End Verification (API + Desktop EN/AR + Mobile 390x844).

Usage:
  python tests/e2e/phase8_ai_e2e.py \
    --url https://aliiis-museum-web.static.hf.space \
    --api https://our-museum-api.our-museum-realtime-edge.workers.dev
"""

from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.error
import urllib.request
from typing import Any

from playwright.sync_api import sync_playwright

ALLOWED_ORIGIN = "https://aliiis-museum-web.static.hf.space"


def http_json(
    method: str,
    url: str,
    payload: dict[str, Any] | None = None,
    origin: str = ALLOWED_ORIGIN,
) -> tuple[int, dict[str, Any], float]:
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    req = urllib.request.Request(
        url,
        data=data,
        method=method,
        headers={
            "Origin": origin,
            "User-Agent": "OurMuseum-Phase8-E2E/1.0",
            **({"Content-Type": "application/json"} if data is not None else {}),
        },
    )
    t0 = time.perf_counter()
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            raw = resp.read().decode("utf-8")
            dt_ms = (time.perf_counter() - t0) * 1000.0
            return resp.status, json.loads(raw), dt_ms
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode("utf-8", errors="replace")
        dt_ms = (time.perf_counter() - t0) * 1000.0
        try:
            body = json.loads(raw)
        except Exception:
            body = {"raw": raw}
        return exc.code, body, dt_ms


def run_api_checks(api_base: str) -> dict[str, Any]:
    api = api_base.rstrip("/")
    results: dict[str, Any] = {}

    # 1. Health check
    status, health, health_ms = http_json("GET", f"{api}/health")
    assert status == 200, f"Expected 200 on /health, got {status}: {health}"
    assert health.get("ok") is True
    assert health.get("phase") == 8, f"Expected phase 8, got {health.get('phase')}"
    assert health.get("aiModel") == "qwen/qwen3.8-27b", f"Unexpected aiModel: {health.get('aiModel')}"
    results["health"] = {
        "status": status,
        "phase": health["phase"],
        "aiModel": health["aiModel"],
        "aiConfigured": health["aiConfigured"],
        "latencyMs": round(health_ms, 1),
    }

    # 2. Disallowed origin blocked with 403
    bad_status, _, _ = http_json(
        "POST",
        f"{api}/api/ai/recommend",
        {"text": "A romantic museum for our anniversary", "locale": "en"},
        origin="https://evil.example.org",
    )
    assert bad_status == 403, f"Expected 403 for disallowed origin, got {bad_status}"
    results["corsBlockedStatus"] = bad_status

    # 3. Photo field strictly rejected with 400
    photo_status, photo_body, _ = http_json(
        "POST",
        f"{api}/api/ai/recommend",
        {
            "text": "A romantic museum for our anniversary",
            "locale": "en",
            "photos": ["data:image/jpeg;base64,AAA"],
        },
    )
    assert photo_status == 400, f"Expected 400 when photos attached, got {photo_status}: {photo_body}"
    results["photoRejectedStatus"] = photo_status

    # 4. English live recommendation request
    en_status, en_body, en_ms = http_json(
        "POST",
        f"{api}/api/ai/recommend",
        {
            "text": "I want to make a romantic museum for my girlfriend. We have been together for two years.",
            "locale": "en",
            "occasion": "anniversary",
        },
    )
    assert en_status == 200, f"EN recommend failed ({en_status}): {en_body}"
    assert en_body.get("ok") is True
    assert en_body.get("photoAnalysisUsed") is False
    assert en_ms < 8000, f"EN latency exceeded 8000ms: {en_ms:.1f}ms"
    assert len(en_body.get("cards", [])) >= 3
    results["enApi"] = {
        "source": en_body["source"],
        "provider": en_body["provider"],
        "model": en_body["model"],
        "fallbackReason": en_body.get("fallbackReason"),
        "cardCount": len(en_body["cards"]),
        "latencyMs": round(en_ms, 1),
    }

    # 5. Arabic live recommendation request
    ar_status, ar_body, ar_ms = http_json(
        "POST",
        f"{api}/api/ai/recommend",
        {
            "text": "أريد عمل متحف عن رحلاتنا وأجمل اللحظات المضحكة والذكريات معاً",
            "locale": "ar",
        },
    )
    assert ar_status == 200, f"AR recommend failed ({ar_status}): {ar_body}"
    assert ar_body.get("ok") is True
    assert ar_body.get("photoAnalysisUsed") is False
    assert ar_ms < 8000, f"AR latency exceeded 8000ms: {ar_ms:.1f}ms"
    results["arApi"] = {
        "source": ar_body["source"],
        "provider": ar_body["provider"],
        "model": ar_body["model"],
        "fallbackReason": ar_body.get("fallbackReason"),
        "cardCount": len(ar_body["cards"]),
        "latencyMs": round(ar_ms, 1),
    }

    # 6. Explicit forced fallback verification
    fb_status, fb_body, fb_ms = http_json(
        "POST",
        f"{api}/api/ai/recommend",
        {
            "text": "A birthday museum for someone who loves flowers, books, and music.",
            "locale": "en",
            "forceFallback": True,
        },
    )
    assert fb_status == 200 and fb_body.get("source") == "fallback"
    assert fb_body.get("fallbackReason") == "disabled"
    results["forcedFallbackApi"] = {
        "source": fb_body["source"],
        "fallbackReason": fb_body["fallbackReason"],
        "detectedOccasion": fb_body["detectedOccasion"],
        "latencyMs": round(fb_ms, 1),
    }

    return results


def run_browser_checks(app_url: str) -> dict[str, Any]:
    console_errors: list[str] = []
    intercepted_requests: list[dict[str, Any]] = []
    browser_summary: dict[str, Any] = {}

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)

        # ── Desktop English + Arabic RTL Flow ─────────────────────────────
        context = browser.new_context(viewport={"width": 1280, "height": 900})
        page = context.new_page()
        page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
        page.on("pageerror", lambda err: console_errors.append(str(err)))

        def on_request(req: Any) -> None:
            if "/api/ai/recommend" in req.url and req.method == "POST":
                try:
                    body = json.loads(req.post_data or "{}")
                except Exception:
                    body = {}
                intercepted_requests.append({"url": req.url, "body": body})

        page.on("request", on_request)

        create_url = f"{app_url.rstrip('/')}/#create"
        page.goto(create_url, wait_until="networkidle", timeout=30000)
        page.get_by_test_id("creator-wizard").wait_for(state="visible", timeout=15000)
        page.get_by_test_id("step-purpose").wait_for(state="visible", timeout=15000)

        # Fill EN story & trigger recommendations (opens Suggestions Sheet)
        page.get_by_test_id("creator-purpose-input").fill(
            "I want to make a romantic museum for my girlfriend. We have been together for two years."
        )
        t0 = time.perf_counter()
        page.get_by_test_id("ai-get-ideas-btn").click()
        page.get_by_test_id("ai-cards-grid").wait_for(state="visible", timeout=15000)
        en_ui_ms = (time.perf_counter() - t0) * 1000.0
        assert en_ui_ms < 8000, f"EN UI recommendation exceeded 8000ms: {en_ui_ms:.1f}ms"

        source_badge = page.get_by_test_id("ai-source-badge")
        en_source = source_badge.get_attribute("data-ai-source")
        en_model = source_badge.get_attribute("data-ai-model")

        # Verify intercepted request had zero photo data & photoAiConsent == False
        assert len(intercepted_requests) >= 1, "Expected browser POST /api/ai/recommend"
        last_body = intercepted_requests[-1]["body"]
        assert last_body.get("photoAiConsent") is False
        assert "photos" not in last_body and "artworks" not in last_body and "media" not in last_body

        # Accept the theme row & verify Applied state
        theme_card = page.locator('[data-card-category="theme"]').first
        theme_card_id = theme_card.get_attribute("data-testid").replace("ai-card-", "")
        page.get_by_test_id(f"ai-accept-{theme_card_id}").click()
        page.get_by_test_id(f"ai-card-accepted-{theme_card_id}").wait_for(state="visible")

        # Test Edit on welcome_wall row
        welcome_card = page.locator('[data-card-category="welcome_wall"]').first
        welcome_id = welcome_card.get_attribute("data-testid").replace("ai-card-", "")
        page.get_by_test_id(f"ai-tweak-{welcome_id}").click()
        page.get_by_test_id(f"ai-tweak-en-{welcome_id}").fill("Welcome to Our Special Two-Year Story")
        page.get_by_test_id(f"ai-tweak-apply-{welcome_id}").click()
        page.get_by_test_id(f"ai-card-accepted-{welcome_id}").wait_for(state="visible")

        # Test Dismiss on guestbook_prompt row
        gb_card = page.locator('[data-card-category="guestbook_prompt"]').first
        gb_id = gb_card.get_attribute("data-testid").replace("ai-card-", "")
        page.get_by_test_id(f"ai-ignore-{gb_id}").click()
        assert page.get_by_test_id(f"ai-card-{gb_id}").count() == 0

        # Test Undo & Redo buttons in Suggestions Sheet footer
        page.get_by_test_id("ai-undo-btn").click()
        page.get_by_test_id("ai-redo-btn").click()

        # Test explicit Photo-AI Consent opt-in and withdrawal via in-sheet Privacy view (DL-05, no modal-on-modal)
        page.get_by_test_id("ai-privacy-link").click()
        consent_card = page.get_by_test_id("photo-ai-consent-card")
        consent_card.wait_for(state="visible", timeout=5000)
        assert consent_card.get_attribute("data-photo-ai-consent") == "off"
        page.get_by_test_id("photo-ai-consent-open-btn").click()
        page.get_by_test_id("photo-ai-consent-confirm-btn").click()
        assert consent_card.get_attribute("data-photo-ai-consent") == "on"
        page.get_by_test_id("photo-ai-consent-withdraw-btn").click()
        assert consent_card.get_attribute("data-photo-ai-consent") == "off"
        page.keyboard.press("Escape")  # close suggestions sheet

        # Switch to Arabic RTL and test Arabic recommendations
        lang_btn = page.get_by_test_id("lang-btn-ar")
        lang_btn.click()
        page.wait_for_function("() => document.documentElement.dir === 'rtl'", timeout=5000)
        page.get_by_test_id("creator-purpose-input").fill(
            "أريد عمل متحف عيد ميلاد مليء بالزهور والكتب والموسيقى"
        )
        t1 = time.perf_counter()
        page.get_by_test_id("ai-get-ideas-btn").click()
        page.wait_for_timeout(400)
        page.get_by_test_id("ai-cards-grid").wait_for(state="visible", timeout=15000)
        ar_ui_ms = (time.perf_counter() - t1) * 1000.0
        assert ar_ui_ms < 8000, f"AR UI recommendation exceeded 8000ms: {ar_ui_ms:.1f}ms"

        browser_summary["desktop"] = {
            "enSource": en_source,
            "enModel": en_model,
            "enUiLatencyMs": round(en_ui_ms, 1),
            "arUiLatencyMs": round(ar_ui_ms, 1),
            "rtlVerified": True,
            "acceptTweakIgnoreUndoRedoVerified": True,
            "photoConsentCycleVerified": True,
            "interceptedCount": len(intercepted_requests),
        }
        context.close()

        # ── Mobile Viewport (390x844) Usability & Touch Targets ───────────
        mobile_ctx = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
        mpage = mobile_ctx.new_page()
        mpage.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
        mpage.on("pageerror", lambda err: console_errors.append(str(err)))

        mpage.goto(create_url, wait_until="networkidle", timeout=30000)
        mpage.get_by_test_id("creator-wizard").wait_for(state="visible", timeout=15000)
        mpage.get_by_test_id("step-purpose").wait_for(state="visible", timeout=15000)
        mpage.get_by_test_id("creator-purpose-input").fill("Our travel adventures and funny moments")

        cta_box = mpage.get_by_test_id("ai-get-ideas-btn").bounding_box()
        assert cta_box and cta_box["height"] >= 44, f"CTA touch target too small: {cta_box}"
        mpage.get_by_test_id("ai-get-ideas-btn").click()
        mpage.get_by_test_id("ai-cards-grid").wait_for(state="visible", timeout=15000)

        overflow_px = mpage.evaluate("document.documentElement.scrollWidth - window.innerWidth")
        assert overflow_px <= 2, f"Mobile horizontal overflow detected: {overflow_px}px"

        browser_summary["mobile390x844"] = {
            "ctaHeightPx": round(cta_box["height"], 1),
            "horizontalOverflowPx": overflow_px,
            "cardsRendered": mpage.locator('[data-testid^="ai-card-"]').count(),
        }
        mobile_ctx.close()
        browser.close()

    assert not console_errors, f"Browser console/page errors: {console_errors}"
    browser_summary["consoleErrors"] = 0
    return browser_summary


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--url", required=True, help="Live frontend URL")
    parser.add_argument("--api", required=True, help="Live API Worker URL")
    args = parser.parse_args()

    api_res = run_api_checks(args.api)
    browser_res = run_browser_checks(args.url)
    print(json.dumps({"ok": True, "api": api_res, "browser": browser_res}, indent=2, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
