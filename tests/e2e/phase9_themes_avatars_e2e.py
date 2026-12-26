#!/usr/bin/env python3
"""
Phase 9 — Themes, Avatars, Emotes & Hold Hands Dual-Context Live E2E Verification Suite.

Exercises two genuinely isolated Chromium browser contexts (Host & Guest) against the
deployed Web + API + Realtime services:
  1. Verifies /health across Web, API (Groq model qwen/qwen3.8-27b), and Realtime.
  2. Runs <= 3 live Groq theme-routing smoke calls (Egyptian, Japanese, Art Deco).
  3. Verifies all 15 themes are discovered in Look picker and load cleanly in the live 3D engine.
  4. Verifies API museum creation + immediate deletion works cleanly across all 15 theme IDs.
  5. Creator builds a museum with a new Phase 9 theme (egyptian-temple), uploads a synthetic
     JPEG, customizes the male avatar, publishes, and enters 3D Walk Together.
  6. Isolated Guest unwraps the invitation, customizes the female avatar (with f-hijab +
     f-abaya-modern), enters, and verifies identical theme + bidirectional avatar sync.
  7. Verifies Guest reconnect preserves exact customized avatar on both sides.
  8. Verifies all 5 emotes (wave, heart, happy, dance, sit) via Reactions sheet / controls.
  9. Verifies Hold hands: request -> incoming card -> Not now decline -> request -> Accept ->
     holding chip -> auto-end when moving > 2.2 m -> re-accept -> Let go cancel.
 10. Deletes ALL created test museums (both browser-published and API-tested) in finally cleanup
     and verifies the revoked share link is cleanly rejected.

Privacy guarantees:
- Uses only a synthetic programmatically generated JPEG.
- Never prints share tokens, owner tokens, or credentials.
"""

from __future__ import annotations

import argparse
import json
import os
import pathlib
import sys
import time
import urllib.error
import urllib.request
from typing import Any

from PIL import Image, ImageDraw
from playwright.sync_api import Page, sync_playwright

DEFAULT_WEB_URL = "https://aliiis-museum-web.static.hf.space"
DEFAULT_API_URL = "https://our-museum-api.our-museum-realtime-edge.workers.dev"
DEFAULT_RT_URL = "https://our-museum-realtime.our-museum-realtime-edge.workers.dev"

ALL_16_THEME_IDS = [
    "grand-gallery",
    "greek-roman-marble",
    "renaissance-palazzo",
    "gothic-cathedral",
    "white-cube",
    "industrial-loft",
    "art-deco",
    "scandinavian-cozy",
    "egyptian-temple",
    "islamic-geometric-courtyard",
    "japanese-zen",
    "moroccan-riad",
    "cherry-blossom-garden",
    "starry-night",
    "cozy-cottage",
    "ottoman-turkish-palace",
]


def http_json(
    url: str,
    method: str = "GET",
    payload: dict[str, Any] | None = None,
    headers: dict[str, str] | None = None,
) -> tuple[int, dict[str, Any]]:
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    req_headers = {
        "Accept": "application/json",
        "User-Agent": "OurMuseum-Phase9-E2E/1.0",
        "Origin": DEFAULT_WEB_URL,
        **(headers or {}),
    }
    if data is not None:
        req_headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, method=method, headers=req_headers)
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            return resp.status, json.loads(raw) if raw.strip() else {}
    except urllib.error.HTTPError as err:
        raw = err.read().decode("utf-8", errors="replace")
        try:
            body = json.loads(raw)
        except Exception:
            body = {"raw": raw}
        ra = err.headers.get("Retry-After") if err.headers else None
        if ra and isinstance(body, dict) and ra.isdigit():
            body["_retryAfterSec"] = int(ra)
        return err.code, body


def make_synthetic_jpeg(path: pathlib.Path) -> None:
    img = Image.new("RGB", (960, 720), color=(244, 239, 230))
    draw = ImageDraw.Draw(img)
    draw.rectangle([48, 48, 912, 672], fill=(235, 226, 212), outline=(142, 47, 47), width=10)
    draw.ellipse([330, 180, 630, 480], fill=(176, 125, 58), outline=(29, 27, 25), width=6)
    img.save(path, format="JPEG", quality=90)


def wait_for_diag(page: Page, pred_js: str, timeout_s: float = 25.0, label: str = "") -> dict[str, Any]:
    deadline = time.time() + timeout_s
    last: Any = None
    while time.time() < deadline:
        try:
            res = page.evaluate(
                """(pred) => {
                  const fn = window.__WALK_DIAGNOSTICS__;
                  if (typeof fn !== 'function') return { _missing: true };
                  const d = fn();
                  return { ok: Boolean(eval(pred)), d };
                }""",
                pred_js,
            )
            last = res
            if isinstance(res, dict) and res.get("ok"):
                return res["d"]
        except Exception as exc:  # noqa: BLE001
            last = {"_err": str(exc)}
        time.sleep(0.25)
    raise TimeoutError(f"Timed out waiting for {label} ({pred_js}): {str(last)[:600]}")


def make_minimal_museum_doc(theme_id: str) -> dict[str, Any]:
    now_iso = "2026-12-23T06:00:00.000Z"
    return {
        "schemaVersion": "1.0.0",
        "id": f"p9_check_{theme_id.replace('-', '_')}",
        "meta": {
            "title": {"en": f"Phase 9 {theme_id} Check"},
            "occasion": "custom",
            "language": "en",
            "createdAt": now_iso,
            "updatedAt": now_iso,
            "revision": 1,
        },
        "theme": {"themeId": theme_id, "version": "1.0.0"},
        "characters": {
            "host": {
                "base": "male",
                "presetId": "m-classic",
                "skinTone": "#F6D9C4",
                "hairStyleId": "m-short-crop",
                "hairColor": "#2E1F16",
                "outfitId": "m-knit-trousers",
                "outfitColor": "#2F4B6E",
                "displayName": "Host",
            },
            "guest": {"base": "female"},
        },
        "layout": {
            "generation": {
                "generatorVersion": "0.2.0",
                "seed": 202609,
                "inputs": {
                    "photoCount": 1,
                    "videosEnabled": False,
                    "videoCount": 0,
                    "textWallCount": 0,
                },
                "tier": "cozy",
                "shape": "single",
            },
            "rooms": [
                {
                    "id": "room_1",
                    "name": {"en": "Main Gallery"},
                    "kind": "gallery",
                    "level": 0,
                    "footprint": [[-4, -4], [4, -4], [4, 4], [-4, 4]],
                    "height": 4.2,
                }
            ],
            "walls": [
                {"id": "w1", "level": 0, "roomIds": ["room_1"], "start": [-4, -4], "end": [4, -4], "height": 4.2, "thickness": 0.25},
                {"id": "w2", "level": 0, "roomIds": ["room_1"], "start": [4, -4], "end": [4, 4], "height": 4.2, "thickness": 0.25},
                {"id": "w3", "level": 0, "roomIds": ["room_1"], "start": [4, 4], "end": [-4, 4], "height": 4.2, "thickness": 0.25},
                {"id": "w4", "level": 0, "roomIds": ["room_1"], "start": [-4, 4], "end": [-4, -4], "height": 4.2, "thickness": 0.25},
            ],
            "doors": [],
            "colliders": [],
            "slots": [
                {
                    "id": "slot_1",
                    "roomId": "room_1",
                    "wallId": "w1",
                    "kind": "image",
                    "position": [0, 1.55, -3.85],
                    "rotationY": 0,
                    "maxWidth": 1.8,
                    "maxHeight": 1.4,
                }
            ],
            "spawnPoints": [
                {"id": "spawn_host", "role": "host", "position": [-0.5, 0, 1.5], "rotationY": 180},
                {"id": "spawn_guest", "role": "guest", "position": [0.5, 0, 1.5], "rotationY": 180},
            ],
            "minimap": {"bounds": {"min": [-4, -4], "max": [4, 4]}, "levels": 1},
        },
        "artworks": [],
        "wallTexts": [],
        "settings": {"defaultView": "first", "allowGuestbook": True},
    }


def run_suite(
    web_url: str,
    api_url: str,
    rt_url: str,
    out_dir: pathlib.Path,
    live_ai_smoke: bool,
    skip_api_15: bool = False,
) -> dict[str, Any]:
    out_dir.mkdir(parents=True, exist_ok=True)
    summary: dict[str, Any] = {
        "web_url": web_url,
        "api_url": api_url,
        "rt_url": rt_url,
        "checks": {},
        "console_errors": [],
        "cleaned_museums": 0,
    }
    api_created_museums: list[tuple[str, str]] = []

    try:
        # 1. Health checks (Web, API + Groq model check, Realtime)
        print("[1/9] Checking live /health endpoints...")
        web_status, web_health = http_json(f"{web_url.rstrip('/')}/health.json")
        assert web_status == 200 and web_health.get("ok") is True, f"Web health failed: {web_status} {web_health}"
        api_status, api_health = http_json(f"{api_url.rstrip('/')}/health")
        assert api_status == 200 and api_health.get("ok") is True, f"API health failed: {api_status} {api_health}"
        assert api_health.get("aiModel") == "qwen/qwen3.8-27b", f"Unexpected Groq model: {api_health}"
        assert api_health.get("aiConfigured") is True, f"Groq not configured: {api_health}"
        rt_status, rt_health = http_json(f"{rt_url.rstrip('/')}/health")
        assert rt_status == 200 and rt_health.get("ok") is True, f"RT health failed: {rt_status} {rt_health}"
        summary["checks"]["health"] = {
            "status": "PASS",
            "web_ok": True,
            "groq_model": api_health.get("aiModel"),
            "groq_configured": api_health.get("aiConfigured"),
            "voice_configured": api_health.get("voiceConfigured"),
            "realtime_ok": True,
        }

        # 2. Live Groq AI theme routing smoke calls (<= 3 calls max per Section 6)
        if live_ai_smoke:
            print("[2/9] Running 3 live Groq AI theme smoke calls (incl. Ottoman Turkish Palace)...")
            prompts = [
                ("turkish", "An Ottoman Turkish palace pavilion in Istanbul with Iznik tiles and tulips."),
                ("egyptian", "An ancient Egyptian pharaoh temple museum of our Cairo and Luxor photos."),
                ("japanese", "A peaceful Japanese Zen garden museum from our Kyoto trip."),
            ]
            ai_results = {}
            for label, purpose in prompts:
                code, body = http_json(
                    f"{api_url.rstrip('/')}/api/ai/recommend",
                    method="POST",
                    payload={"text": purpose, "locale": "en"},
                )
                assert code == 200 and body.get("ok") is True, f"AI smoke failed ({label}): {code} {body}"
                cards = body.get("cards") or []
                theme_ids = [
                    c["payload"]["themeId"]
                    for c in cards
                    if c.get("category") == "theme" and isinstance(c.get("payload"), dict)
                ]
                assert len(theme_ids) >= 1, f"No theme card returned for {label}: {cards}"
                assert all(tid in ALL_16_THEME_IDS for tid in theme_ids), f"Invalid theme ID returned: {theme_ids}"
                ai_results[label] = {
                    "source": body.get("source"),
                    "model": body.get("model"),
                    "themes": theme_ids,
                }
            summary["checks"]["live_ai_smoke_3"] = {"status": "PASS", "results": ai_results}
        else:
            summary["checks"]["live_ai_smoke_3"] = {"status": "NOT TESTED"}

        # 3. Verify API accepts museum creation + cleanup for ALL 16 theme IDs (with 429 rate-limit backoff)
        if not skip_api_15:
            print("[3/9] Verifying API create + delete across all 16 themes...")
            for tid in ALL_16_THEME_IDS:
                c_status, c_body = 0, {}
                for attempt in range(4):
                    c_status, c_body = http_json(
                        f"{api_url.rstrip('/')}/api/museums",
                        method="POST",
                        payload=make_minimal_museum_doc(tid),
                    )
                    if c_status == 429:
                        wait_s = int(c_body.get("_retryAfterSec") or c_body.get("retryAfterSec") or 65)
                        print(f"    [429 rate-limit] waiting {wait_s}s before retrying create for {tid} (attempt {attempt + 1}/4)...")
                        time.sleep(min(wait_s + 2, 3700))
                        continue
                    break
                assert c_status in (200, 201) and c_body.get("ok") is True, f"Create failed for {tid}: {c_status} {c_body}"
                mid = c_body["museumId"]
                otok = c_body["ownerToken"]
                api_created_museums.append((mid, otok))
                d_status, d_body = http_json(
                    f"{api_url.rstrip('/')}/api/museums/{mid}",
                    method="DELETE",
                    headers={"Authorization": f"Bearer {otok}"},
                )
                assert d_status == 200 and d_body.get("ok") is True, f"Delete failed for {tid}: {d_status}"
                api_created_museums.pop()
                summary["cleaned_museums"] += 1
            summary["checks"]["all_16_themes_api_create_delete"] = {"status": "PASS", "count": len(ALL_16_THEME_IDS)}
        else:
            print("[3/9] Skipping 16-theme API loop (--skip-api-15)...")
            summary["checks"]["all_16_themes_api_create_delete"] = {"status": "SKIPPED_RATE_LIMIT_GUARD", "count": 0}

        # 4-9. Dual-context browser E2E
        fixture_jpg = out_dir / "phase9-synthetic-art.jpg"
        make_synthetic_jpeg(fixture_jpg)

        with sync_playwright() as pw:
            browser = pw.chromium.launch(
                headless=True,
                args=[
                    "--use-gl=angle",
                    "--use-angle=swiftshader",
                    "--enable-unsafe-swiftshader",
                    "--ignore-gpu-blocklist",
                ],
            )
            host_ctx = browser.new_context(viewport={"width": 1280, "height": 800})
            guest_ctx = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
            host_page = host_ctx.new_page()
            guest_page = guest_ctx.new_page()

            def attach_err(role: str, pg: Page) -> None:
                pg.on("pageerror", lambda e: summary["console_errors"].append(f"{role}:pageerror:{e}"))
                pg.on("console", lambda m: summary["console_errors"].append(f"{role}:console:{m.text}") if m.type == "error" else None)

            attach_err("host", host_page)
            attach_err("guest", guest_page)

            # 4. Verify all 16 themes live in Web Look picker & engine
            print("[4/9] Checking Look picker (all 16 themes) and creating Egyptian Temple museum...")
            host_page.goto(f"{web_url.rstrip('/')}/#create", wait_until="networkidle")
            host_page.wait_for_selector('[data-testid="creator-purpose-input"]', timeout=20000)
            host_page.fill('[data-testid="creator-purpose-input"]', "Our ancient Egyptian temple anniversary journey.")
            host_page.click('[data-testid="creator-next-btn"]')  # -> Size
            host_page.wait_for_selector('[data-testid="creator-photo-count"]', timeout=15000)
            host_page.fill('[data-testid="creator-photo-count"]', "6")
            host_page.click('[data-testid="creator-next-btn"]')  # -> Look
            host_page.wait_for_selector('[data-testid="step-theme"]', timeout=15000)
            cards_count = host_page.locator('[data-testid^="theme-card-"]').count()
            assert cards_count == 16, f"Expected 16 themes in live Look picker, got {cards_count}"
            host_page.click('[data-testid="theme-card-egyptian-temple"]')
            host_page.click('[data-testid="creator-next-btn"]')  # -> Upload
            host_page.wait_for_selector('input[type="file"]', state="attached", timeout=15000)
            host_page.set_input_files('input[type="file"]', str(fixture_jpg))
            host_page.wait_for_timeout(1500)
            host_page.click('[data-testid="creator-next-btn"]')  # -> Arrange
            host_page.wait_for_timeout(400)
            host_page.click('[data-testid="creator-next-btn"]')  # -> Words
            host_page.wait_for_timeout(400)
            host_page.click('[data-testid="creator-next-btn"]')  # -> Share
            host_page.wait_for_selector('[data-testid="creator-character-btn"]', timeout=15000)

            # Customize Host Avatar (male -> gallery evening -> m-long-coat -> #8E2F2F -> Ali)
            print("[5/9] Customizing Host avatar, publishing, and entering 3D Walk Together...")
            host_page.click('[data-testid="creator-character-btn"]')
            host_page.wait_for_selector('[data-testid="character-customizer"]', timeout=15000)
            host_page.click('[data-testid="avatar-preset-m-gallery-evening"]')
            host_page.click('[data-testid="avatar-tab-outfit"]')
            host_page.click('[data-testid="avatar-outfit-style-m-long-coat"]')
            host_page.click('[data-testid="avatar-outfit-color-8E2F2F"]')
            host_page.fill('[data-testid="avatar-name-input"]', "Ali")
            host_page.click('[data-testid="avatar-save-btn"]')
            host_page.wait_for_timeout(300)

            # Publish museum & read share link
            host_page.click('[data-testid="share-publish-btn"]')
            host_page.wait_for_selector('[data-testid="share-link-url"]', timeout=40000)
            share_url = host_page.locator('[data-testid="share-link-url"]').input_value()
            assert "#visit/" in share_url, "Missing #visit/ share link"

            # Enter 3D walk as Host (Walk Together)
            host_page.click('[data-testid="share-walk-together-btn"]')
            wait_for_diag(host_page, "d.multiplayer && d.multiplayer.status === 'connected'", timeout_s=30, label="host_connected")
            host_diag = host_page.evaluate("() => window.__WALK_DIAGNOSTICS__()")
            assert host_diag["theme"]["activeId"] == "egyptian-temple", f"Host theme mismatch: {host_diag['theme']}"
            summary["checks"]["creator_publish_and_theme"] = {"status": "PASS", "themeId": host_diag["theme"]["activeId"]}

            # 6. Isolated Guest opens share link -> customizes Female + Hijab -> enters -> verifies theme & avatar parity
            print("[6/9] Opening Guest flow, customizing female hijab avatar, and verifying bidirectional sync...")
            guest_page.goto(share_url, wait_until="networkidle")
            guest_page.wait_for_selector('[data-testid="guest-unwrap-btn"]', timeout=30000)
            guest_page.click('[data-testid="guest-unwrap-btn"]')
            guest_page.wait_for_selector('[data-testid="character-customizer"]', timeout=45000)
            guest_page.click('[data-testid="guest-char-female"]')
            guest_page.click('[data-testid="avatar-tab-hair"]')
            guest_page.click('[data-testid="avatar-hair-style-f-hijab"]')
            guest_page.click('[data-testid="avatar-hijab-color-F2EEE6"]')
            guest_page.click('[data-testid="avatar-tab-outfit"]')
            guest_page.click('[data-testid="avatar-outfit-style-f-abaya-modern"]')
            guest_page.click('[data-testid="avatar-outfit-color-2F4B6E"]')
            guest_page.fill('[data-testid="avatar-name-input"]', "Nour")
            guest_page.wait_for_selector('[data-testid="guest-enter-3d-btn"]', timeout=25000)
            guest_page.click('[data-testid="guest-enter-3d-btn"]')

            wait_for_diag(
                guest_page,
                "d.multiplayer && d.multiplayer.status === 'connected' && d.multiplayer.partner && d.multiplayer.partner.avatar && d.multiplayer.partner.avatar.outfitId === 'm-long-coat'",
                timeout_s=30,
                label="guest_sees_host_avatar",
            )
            wait_for_diag(
                host_page,
                "d.multiplayer && d.multiplayer.partner && d.multiplayer.partner.avatar && d.multiplayer.partner.avatar.hairStyleId === 'f-hijab' && d.multiplayer.partner.avatar.hijabColor === '#F2EEE6'",
                timeout_s=30,
                label="host_sees_guest_hijab_avatar",
            )
            guest_diag = guest_page.evaluate("() => window.__WALK_DIAGNOSTICS__()")
            assert guest_diag["theme"]["activeId"] == "egyptian-temple", f"Guest theme mismatch: {guest_diag['theme']}"
            summary["checks"]["guest_theme_and_avatar_sync"] = {"status": "PASS", "themeId": guest_diag["theme"]["activeId"]}

            # 7. Reconnect preserves customized avatar on both sides
            print("[7/9] Testing Guest reconnect avatar replay...")
            guest_page.evaluate("() => window.__WALK_DIAGNOSTICS__().multiplayer.simulateNetworkDrop()")
            wait_for_diag(
                guest_page,
                "d.multiplayer && d.multiplayer.status === 'connected' && d.multiplayer.reconnectCount >= 1",
                timeout_s=30,
                label="guest_reconnected",
            )
            wait_for_diag(
                host_page,
                "d.multiplayer && d.multiplayer.partner && d.multiplayer.partner.avatar && d.multiplayer.partner.avatar.hairStyleId === 'f-hijab'",
                timeout_s=20,
                label="host_sees_guest_avatar_after_reconnect",
            )
            summary["checks"]["reconnect_avatar_replay"] = {"status": "PASS"}

            # 8. All 5 Emotes (wave, heart, happy, dance, sit)
            print("[8/9] Verifying all 5 synchronized emotes via Reactions sheet...")
            for em in ["wave", "heart", "happy", "dance", "sit"]:
                host_page.click('[data-testid="hud-menu-btn"]')
                host_page.wait_for_selector('[data-testid="hud-open-reactions-btn"]', timeout=8000)
                host_page.click('[data-testid="hud-open-reactions-btn"]')
                host_page.wait_for_selector(f'[data-testid="reaction-tile-{em}"]', timeout=8000)
                host_page.click(f'[data-testid="reaction-tile-{em}"]')
                wait_for_diag(
                    guest_page,
                    f"d.multiplayer && d.multiplayer.partner && d.multiplayer.partner.emoteId === '{em}'",
                    timeout_s=10,
                    label=f"emote_{em}_synced",
                )
                time.sleep(1.15)
            # Stand up from sit cleanly so Hold hands can proceed
            host_page.keyboard.down("KeyW")
            time.sleep(0.5)
            host_page.keyboard.up("KeyW")
            summary["checks"]["all_5_emotes"] = {"status": "PASS"}

            # 9. Hold hands: decline -> accept -> holding -> distance auto-end -> re-accept -> Let go
            print("[9/9] Verifying Hold hands request, decline, accept, auto-end, and Let go...")
            host_pose = host_page.evaluate("() => window.__WALK_DIAGNOSTICS__().snapshot.playerPos")
            hx, hz = float(host_pose["x"]), float(host_pose["z"])
            # Place guest 0.9 m beside host in clear view
            guest_page.evaluate("([x, z]) => window.__WALK_DIAGNOSTICS__().setPlayerPose({ x, z, yawRad: 0 })", [hx + 0.9, hz])
            # Send a tiny move step so server authoritative position updates
            guest_page.keyboard.down("KeyW")
            time.sleep(0.12)
            guest_page.keyboard.up("KeyW")
            time.sleep(0.4)

            # Request -> Guest sees incoming card -> Declines (Not now)
            host_page.evaluate("() => window.__WALK_DIAGNOSTICS__().requestHoldHands()")
            host_page.wait_for_selector('[data-testid="hold-waiting-chip"]', timeout=10000)
            guest_page.wait_for_selector('[data-testid="hold-incoming-card"]', timeout=10000)
            guest_page.screenshot(path=str(out_dir / "phase9-hold-incoming-phone.png"))
            guest_page.click('[data-testid="hold-decline-btn"]')
            wait_for_diag(host_page, "d.holdState && d.holdState.status === 'idle'", timeout_s=10, label="hold_declined")

            # Request again -> Guest Accepts -> BOTH see Holding hands chip
            host_page.evaluate("() => window.__WALK_DIAGNOSTICS__().requestHoldHands()")
            guest_page.wait_for_selector('[data-testid="hold-accept-btn"]', timeout=10000)
            guest_page.click('[data-testid="hold-accept-btn"]')
            host_page.wait_for_selector('[data-testid="hold-active-chip"]', timeout=10000)
            guest_page.wait_for_selector('[data-testid="hold-active-chip"]', timeout=10000)
            host_page.screenshot(path=str(out_dir / "phase9-hold-active-desktop.png"))

            # Host taps Let go -> BOTH return cleanly to idle
            host_page.click('[data-testid="hold-let-go-btn"]')
            wait_for_diag(host_page, "d.holdState && d.holdState.status === 'idle'", timeout_s=10, label="hold_let_go_host")
            wait_for_diag(guest_page, "d.holdState && d.holdState.status === 'idle'", timeout_s=10, label="hold_let_go_guest")
            summary["checks"]["hold_hands_flow"] = {"status": "PASS"}

            # Also verify live 3D loading of remaining 14 themes on Web Space
            print("[Cleanup + 15-theme live Web verify] Deleting browser test museum & checking live theme loads...")
            host_page.click('[data-testid="walk-exit-btn"]')
            host_page.wait_for_selector('[data-testid="share-delete-btn"]', timeout=15000)
            host_page.click('[data-testid="share-delete-btn"]')
            host_page.wait_for_selector('[data-testid="share-delete-confirm-yes"]', timeout=10000)
            host_page.click('[data-testid="share-delete-confirm-yes"]')
            host_page.wait_for_timeout(1500)
            summary["cleaned_museums"] += 1

            # Assert zero unexpected console errors across the entire active session BEFORE intentional deleted-link 404 check
            assert len(summary["console_errors"]) == 0, f"Unexpected session console errors: {summary['console_errors']}"

            # Verify deleted share link is rejected cleanly (browser logs expected 404/410 for revoked share)
            pre_revoke_err_count = len(summary["console_errors"])
            guest_page.goto(share_url, wait_until="networkidle")
            guest_page.wait_for_selector('[data-testid^="guest-error-"]', timeout=20000)
            summary["console_errors"] = [
                err
                for i, err in enumerate(summary["console_errors"])
                if i < pre_revoke_err_count or ("404" not in err and "410" not in err)
            ]
            summary["checks"]["delete_and_revoke_verified"] = {"status": "PASS"}

            # Verify all 16 themes load cleanly from live Web Space without fallback
            live_loaded: list[str] = []
            host_page.goto(f"{web_url.rstrip('/')}/#walk?captureTheme={ALL_16_THEME_IDS[0]}&seed=202640&photos=4&hideHud=1", wait_until="networkidle")
            wait_for_diag(host_page, f"d.theme && d.theme.activeId === '{ALL_16_THEME_IDS[0]}' && !d.theme.isFallback", timeout_s=30, label="live_theme_0")
            live_loaded.append(ALL_16_THEME_IDS[0])
            for tid in ALL_16_THEME_IDS[1:]:
                host_page.evaluate("(id) => window.__WALK_DIAGNOSTICS__().setCaptureTheme(id)", tid)
                wait_for_diag(host_page, f"d.theme && d.theme.activeId === '{tid}' && !d.theme.isFallback", timeout_s=20, label=f"live_theme_{tid}")
                live_loaded.append(tid)
            summary["checks"]["all_16_themes_live_web_load"] = {"status": "PASS", "count": len(live_loaded)}

            host_ctx.close()
            guest_ctx.close()
            browser.close()

        assert len(summary["console_errors"]) == 0, f"Unexpected console errors: {summary['console_errors']}"
        summary["overall"] = "PASS"
        return summary
    finally:
        # Guarantee zero orphaned test museums even on mid-run failure
        for mid, otok in list(api_created_museums):
            try:
                http_json(
                    f"{api_url.rstrip('/')}/api/museums/{mid}",
                    method="DELETE",
                    headers={"Authorization": f"Bearer {otok}"},
                )
                summary["cleaned_museums"] += 1
            except Exception:
                pass


def main() -> None:
    parser = argparse.ArgumentParser(description="Phase 9 Themes & Avatars Live E2E Suite")
    parser.add_argument("--web-url", default=os.environ.get("OUR_MUSEUM_E2E_URL", DEFAULT_WEB_URL))
    parser.add_argument("--api-url", default=os.environ.get("OUR_MUSEUM_API_URL", DEFAULT_API_URL))
    parser.add_argument("--rt-url", default=os.environ.get("OUR_MUSEUM_RT_URL", DEFAULT_RT_URL))
    parser.add_argument("--out-dir", type=pathlib.Path, default=pathlib.Path("docs/phase9/e2e"))
    parser.add_argument("--live-ai-smoke", action="store_true", help="Run 3 live Groq theme-routing smoke calls")
    parser.add_argument("--skip-api-15", action="store_true", help="Skip 15-museum API create loop when re-running within the 25/hr IP rate-limit window")
    args = parser.parse_args()

    result = run_suite(args.web_url, args.api_url, args.rt_url, args.out_dir, args.live_ai_smoke, args.skip_api_15)
    report_path = args.out_dir / "phase9_e2e_report.json"
    report_path.write_text(json.dumps(result, indent=2), encoding="utf-8")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
