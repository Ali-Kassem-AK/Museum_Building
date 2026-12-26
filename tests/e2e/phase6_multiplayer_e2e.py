#!/usr/bin/env python3
"""
Phase 6 — Reproducible Dual-Context Browser E2E Verification Suite.

Tests the live multiplayer flow across two completely isolated Chromium browser
contexts (separate storage, cookies, and IndexedDB):
  1. Creator wizard upload & cloud publish -> private #visit/<token> share link
  2. Host enters 3D museum via Walk Together
  3. Isolated Guest unwraps gift box, chooses opposite avatar, joins same 3D room
  4. Bidirectional smooth movement sync (10-15 Hz pose updates)
  5. View-mode sync (1st <-> 3rd person)
  6. Bidirectional EN + Arabic + emoji ephemeral chat (HTML safely escaped)
  7. Emotes (wave) + Quick Heart reactions
  8. Follow-Me shared tour (invite -> accept -> active -> walk -> stop)
  9. Point-at-Artwork (Look Closer -> Point -> Guest banner + Look + Clear)
 10. Selfie Together (dual-character PNG keepsake saved locally, 0 server uploads)
 11. Voice check:
       - --voice-mode fallback (default): verifies graceful unavailable fallback & chat resilience
       - --voice-mode live: opt-in when LiveKit Cloud secrets are configured on our-museum-api
       - --voice-mode skip: skips voice verification
 12. Disconnect -> auto-reconnect with fresh single-use ticket (no duplicate avatar)
 13. Stop Sharing -> immediate live Guest eviction via Cloudflare Service Binding
 14. Delete Everything -> clean teardown of remote museum & private media
 15. Reopening deleted share link in a fresh tab is cleanly rejected
 16. Console & page error audit (0 unexpected errors on Host or Guest)

Security / Privacy guarantees:
- Generates a synthetic test JPEG programmatically (no personal media committed).
- Never logs or prints share tokens, owner tokens, passcodes, or auth headers.
- Separated from deterministic offline CI (`pnpm run test`) because it exercises
  live deployed services (HF Static Space + Cloudflare Workers).
"""

from __future__ import annotations

import argparse
import base64
import json
import os
import pathlib
import sys
import time
from typing import Any

from PIL import Image, ImageDraw
from playwright.sync_api import Page, sync_playwright

DEFAULT_BASE_URL = "https://aliiis-museum-web.static.hf.space"
DEFAULT_OUT_DIR = pathlib.Path(__file__).resolve().parent / ".artifacts"


def make_synthetic_artwork_jpeg(path: pathlib.Path) -> None:
    """Create a deterministic, license-free synthetic painting JPEG for upload testing."""
    img = Image.new("RGB", (960, 720), color=(248, 224, 232))
    draw = ImageDraw.Draw(img)
    draw.rectangle([40, 40, 920, 680], fill=(255, 240, 230), outline=(210, 120, 145), width=12)
    draw.ellipse([320, 160, 640, 480], fill=(242, 130, 155), outline=(180, 70, 100), width=6)
    draw.rectangle([80, 460, 880, 640], fill=(155, 195, 220))
    img.save(path, format="JPEG", quality=90)


def wait_for_diag(
    page: Page,
    predicate_js: str,
    timeout_s: float = 20.0,
    label: str = "",
) -> dict[str, Any]:
    deadline = time.time() + timeout_s
    last: Any = None
    while time.time() < deadline:
        try:
            last = page.evaluate(
                """(pred) => {
                    const fn = window.__WALK_DIAGNOSTICS__;
                    if (typeof fn !== 'function') return { _missing: true };
                    const d = fn();
                    const ok = Boolean(eval(pred));
                    return { ok, d };
                }""",
                predicate_js,
            )
            if isinstance(last, dict) and last.get("ok"):
                return last["d"]
        except Exception as exc:  # noqa: BLE001
            last = {"_err": str(exc)}
        time.sleep(0.25)
    mp = last.get("d", {}).get("multiplayer") if isinstance(last, dict) else None
    raise TimeoutError(
        f"Timed out waiting for {label} ({predicate_js}). "
        f"multiplayer={json.dumps(mp, default=str)[:800]}"
    )


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Run reproducible Phase 6 dual-context multiplayer browser E2E checks."
    )
    parser.add_argument(
        "--base-url",
        default=os.environ.get("OUR_MUSEUM_E2E_URL", DEFAULT_BASE_URL),
        help=f"Target museum-web URL (default: OUR_MUSEUM_E2E_URL or {DEFAULT_BASE_URL})",
    )
    parser.add_argument(
        "--out-dir",
        type=pathlib.Path,
        default=pathlib.Path(os.environ.get("OUR_MUSEUM_E2E_OUT_DIR", str(DEFAULT_OUT_DIR))),
        help="Directory for synthetic fixture and captured PNG verification screenshots",
    )
    parser.add_argument(
        "--voice-mode",
        choices=["fallback", "live", "skip"],
        default=os.environ.get("OUR_MUSEUM_E2E_VOICE_MODE", "fallback"),
        help=(
            "Voice verification mode: "
            "'fallback' (default, expects graceful unavailable fallback when LiveKit secrets are unset), "
            "'live' (opt-in when LiveKit Cloud secrets are configured on our-museum-api), "
            "or 'skip'."
        ),
    )
    parser.add_argument(
        "--headed",
        action="store_true",
        help="Run Chromium with a visible window instead of headless mode.",
    )
    return parser.parse_args()


def run_e2e(base_url: str, out_dir: pathlib.Path, voice_mode: str, headed: bool) -> int:
    base_url = base_url.rstrip("/")
    out_dir.mkdir(parents=True, exist_ok=True)
    img_path = out_dir / "test_artwork_phase6.jpg"
    make_synthetic_artwork_jpeg(img_path)

    results: dict[str, Any] = {
        "baseUrl": base_url,
        "voiceMode": voice_mode,
    }
    host_errors: list[str] = []
    guest_errors: list[str] = []

    chromium_args = [
        "--use-gl=angle",
        "--use-angle=swiftshader",
        "--enable-unsafe-swiftshader",
        "--ignore-gpu-blocklist",
    ]
    if voice_mode == "live":
        chromium_args.extend(
            [
                "--use-fake-ui-for-media-stream",
                "--use-fake-device-for-media-stream",
            ]
        )

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=not headed, args=chromium_args)
        try:
            ctx_kwargs: dict[str, Any] = {"viewport": {"width": 1280, "height": 720}}
            if voice_mode == "live":
                ctx_kwargs["permissions"] = ["microphone"]

            host_ctx = browser.new_context(**ctx_kwargs)
            guest_ctx = browser.new_context(**ctx_kwargs)

            host_page = host_ctx.new_page()
            guest_page = guest_ctx.new_page()

            host_page.on("pageerror", lambda err: host_errors.append(f"pageerror: {err}"))
            guest_page.on("pageerror", lambda err: guest_errors.append(f"pageerror: {err}"))
            host_page.on(
                "console",
                lambda msg: host_errors.append(f"console.{msg.type}: {msg.text}")
                if msg.type == "error"
                else None,
            )
            guest_page.on(
                "console",
                lambda msg: guest_errors.append(f"console.{msg.type}: {msg.text}")
                if msg.type == "error"
                else None,
            )

            # 1. Creator creates & publishes museum
            print(f"[1/16] Opening Creator Wizard on {base_url}/#create ...")
            host_page.goto(f"{base_url}/#create", wait_until="networkidle", timeout=45000)
            host_page.wait_for_selector('[data-testid="creator-wizard"]', timeout=20000)

            if host_page.locator('[data-testid="creator-resume-fresh"]').count() > 0:
                host_page.click('[data-testid="creator-resume-fresh"]')

            host_page.fill(
                '[data-testid="creator-purpose-input"]',
                "Phase 6 automated multiplayer walkthrough test",
            )
            host_page.fill('[data-testid="creator-title-input"]', "Phase 6 Live Museum")
            host_page.click('[data-testid="creator-next-btn"]')

            host_page.wait_for_selector('[data-testid="step-size"]', timeout=10000)
            host_page.fill('[data-testid="creator-photo-count"]', "2")
            vid_switch = host_page.locator('[data-testid="creator-videos-switch"]')
            if vid_switch.count() > 0 and vid_switch.get_attribute("aria-checked") == "true":
                vid_switch.click()
            host_page.click('[data-testid="creator-next-btn"]')

            host_page.wait_for_selector('[data-testid="step-theme"]', timeout=10000)
            host_page.click('[data-testid="creator-next-btn"]')

            host_page.wait_for_selector('[data-testid="step-upload"]', timeout=10000)
            host_page.set_input_files('[data-testid="creator-file-input"]', str(img_path))
            host_page.wait_for_selector('[data-testid="uploaded-media-grid"]', timeout=25000)
            host_page.click('[data-testid="creator-next-btn"]')

            host_page.wait_for_selector('[data-testid="step-arrange"]', timeout=15000)
            host_page.click('[data-testid="creator-next-btn"]')

            host_page.wait_for_selector('[data-testid="step-walls"]', timeout=15000)
            host_page.click('[data-testid="creator-next-btn"]')

            host_page.wait_for_selector('[data-testid="step-preview"]', timeout=15000)
            host_page.click('[data-testid="share-publish-btn"]')
            host_page.wait_for_selector('[data-testid="share-active-panel"]', timeout=45000)

            link_el = host_page.locator('[data-testid="share-link-url"]')
            tag = link_el.evaluate("el => el.tagName.toLowerCase()")
            share_url = (
                link_el.input_value() if tag in ("input", "textarea") else link_el.inner_text()
            ).strip()
            assert "#visit/" in share_url, "Published share link missing #visit/ fragment"
            print("  Published share link created (token redacted).")
            results["publish_and_share"] = "PASS"

            # 2. Host enters 3D via Walk Together
            print("[2/16] Host entering 3D museum via Walk Together...")
            host_page.click('[data-testid="share-walk-together-btn"]')
            host_d = wait_for_diag(
                host_page,
                "d.multiplayer && d.multiplayer.status === 'connected' && d.multiplayer.selfRole === 'host'",
                timeout_s=30.0,
                label="host connected",
            )
            host_char = host_d.get("characterBase", "female")
            print(f"  Host connected (role=host, char={host_char}).")

            # 3. Guest opens share link in isolated browser context and joins same 3D room
            print("[3/16] Guest joining via isolated browser context...")
            guest_page.goto(share_url, wait_until="networkidle", timeout=45000)
            guest_page.wait_for_selector('[data-testid="guest-unwrap-btn"]', timeout=30000)
            guest_page.click('[data-testid="guest-unwrap-btn"]')
            guest_page.wait_for_selector('[data-testid="guest-character-select"]', timeout=40000)
            guest_char_btn = "guest-char-male" if host_char == "female" else "guest-char-female"
            guest_page.click(f'[data-testid="{guest_char_btn}"]')
            guest_page.wait_for_selector('[data-testid="guest-enter-3d-btn"]', timeout=25000)
            guest_page.click('[data-testid="guest-enter-3d-btn"]')

            guest_d = wait_for_diag(
                guest_page,
                "d.multiplayer && d.multiplayer.status === 'connected' && d.multiplayer.selfRole === 'guest' && d.multiplayer.partner !== null",
                timeout_s=30.0,
                label="guest connected with host partner",
            )
            host_d = wait_for_diag(
                host_page,
                "d.multiplayer && d.multiplayer.partner !== null && d.multiplayer.partner.role === 'guest'",
                timeout_s=20.0,
                label="host sees guest partner",
            )
            assert host_d["characterBase"] != guest_d["characterBase"], (
                "Expected distinct Host and Guest character bases"
            )
            print(
                f"  Both connected! Host={host_d['characterBase']} sees Guest={host_d['multiplayer']['partner']['characterBase']}"
            )
            results["two_player_connect_and_characters"] = {
                "status": "PASS",
                "hostChar": host_d["characterBase"],
                "guestChar": guest_d["characterBase"],
            }

            # 4. Bidirectional smooth movement
            print("[4/16] Testing bidirectional movement sync...")
            host_before = (
                guest_d["multiplayer"]["partner"]["x"],
                guest_d["multiplayer"]["partner"]["z"],
            )
            guest_before = (
                host_d["multiplayer"]["partner"]["x"],
                host_d["multiplayer"]["partner"]["z"],
            )

            host_page.bring_to_front()
            host_page.evaluate("() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); window.focus(); }")
            host_page.keyboard.down("KeyW")
            time.sleep(1.6)
            host_page.keyboard.up("KeyW")
            wait_for_diag(
                guest_page,
                f"d.multiplayer && d.multiplayer.partner && Math.hypot(d.multiplayer.partner.x - ({host_before[0]}), d.multiplayer.partner.z - ({host_before[1]})) > 0.25",
                timeout_s=15.0,
                label="guest observes host movement",
            )

            guest_page.bring_to_front()
            guest_page.evaluate("() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); window.focus(); }")
            guest_page.keyboard.down("KeyW")
            time.sleep(1.6)
            guest_page.keyboard.up("KeyW")
            wait_for_diag(
                host_page,
                f"d.multiplayer && d.multiplayer.partner && Math.hypot(d.multiplayer.partner.x - ({guest_before[0]}), d.multiplayer.partner.z - ({guest_before[1]})) > 0.25",
                timeout_s=15.0,
                label="host observes guest movement",
            )

            host_d_after = host_page.evaluate("() => window.__WALK_DIAGNOSTICS__()")
            guest_d_after = guest_page.evaluate("() => window.__WALK_DIAGNOSTICS__()")
            h_after = (
                guest_d_after["multiplayer"]["partner"]["x"],
                guest_d_after["multiplayer"]["partner"]["z"],
            )
            g_after = (
                host_d_after["multiplayer"]["partner"]["x"],
                host_d_after["multiplayer"]["partner"]["z"],
            )
            host_dist = ((h_after[0] - host_before[0]) ** 2 + (h_after[1] - host_before[1]) ** 2) ** 0.5
            guest_dist = ((g_after[0] - guest_before[0]) ** 2 + (g_after[1] - guest_before[1]) ** 2) ** 0.5
            assert host_dist > 0.25 and guest_dist > 0.25
            assert host_d_after["multiplayer"]["movesSentCount"] > 0
            assert guest_d_after["multiplayer"]["movesSentCount"] > 0
            print(
                f"  Movement synced! hostMoved={host_dist:.2f}m, guestMoved={guest_dist:.2f}m"
            )
            results["bidirectional_movement"] = {
                "status": "PASS",
                "hostMovedMeters": round(host_dist, 2),
                "guestMovedMeters": round(guest_dist, 2),
            }

            # 5. View-mode sync (1st <-> 3rd)
            print("[5/16] Testing view-mode (1st <-> 3rd) sync...")
            host_page.bring_to_front()
            initial_mode = host_d_after["snapshot"]["cameraMode"]
            expected_next = "third" if initial_mode == "first" else "first"
            host_page.locator('button[aria-label*="view"], button[aria-label*="person"]').first.click()
            wait_for_diag(
                guest_page,
                f"d.multiplayer && d.multiplayer.partner && d.multiplayer.partner.cameraMode === '{expected_next}'",
                timeout_s=10.0,
                label="camera mode synced to guest",
            )
            print(f"  View-mode synced ({initial_mode} -> {expected_next}).")
            results["view_mode_sync"] = {"status": "PASS", "from": initial_mode, "to": expected_next}

            # 6. Bidirectional ephemeral chat (EN + AR + emoji + HTML escape)
            print("[6/16] Testing bidirectional EN + AR + emoji chat...")
            host_page.click('[data-testid="mp-chat-toggle-btn"]')
            host_page.fill('[data-testid="mp-chat-input"]', "Hello from Host 🌸 <b>safe</b>")
            host_page.click('[data-testid="mp-chat-send-btn"]')

            guest_page.bring_to_front()
            guest_page.wait_for_selector('[data-testid="mp-chat-unread-badge"]', timeout=10000)
            guest_page.click('[data-testid="mp-chat-toggle-btn"]')
            guest_page.wait_for_selector('[data-testid="mp-chat-item"]', timeout=10000)
            guest_chat_text = guest_page.locator('[data-testid="mp-chat-messages"]').inner_text()
            assert "Hello from Host 🌸 <b>safe</b>" in guest_chat_text

            guest_page.fill('[data-testid="mp-chat-input"]', "أهلاً بك في متحفنا ✨")
            guest_page.click('[data-testid="mp-chat-send-btn"]')
            wait_for_diag(
                host_page,
                "d.multiplayer && d.multiplayer.chatCount >= 2",
                timeout_s=10.0,
                label="host received Arabic chat",
            )
            host_chat_text = host_page.locator('[data-testid="mp-chat-messages"]').inner_text()
            assert "أهلاً بك في متحفنا ✨" in host_chat_text

            host_page.click('[data-testid="mp-chat-close-btn"]')
            guest_page.click('[data-testid="mp-chat-close-btn"]')
            print("  Bidirectional EN + AR + emoji chat passed.")
            results["bidirectional_chat"] = "PASS"

            # 7. Emotes & Quick Heart (via Menu Sheet per Gate G / DL-07)
            print("[7/16] Testing emotes & quick hearts...")
            host_page.bring_to_front()
            host_page.click('[data-testid="hud-menu-btn"]')
            host_page.wait_for_selector('[data-testid="mp-emote-wheel"]', timeout=5000)
            host_page.click('[data-testid="mp-emote-wave"]')
            guest_page.wait_for_selector('[data-testid="mp-reaction-toast"]', timeout=10000)

            guest_page.bring_to_front()
            guest_page.click('[data-testid="hud-menu-btn"]')
            guest_page.wait_for_selector('[data-testid="mp-quick-heart-btn"]', timeout=5000)
            guest_page.click('[data-testid="mp-quick-heart-btn"]')
            host_page.wait_for_selector('[data-testid="mp-reaction-toast"]', timeout=10000)
            print("  Emotes (wave) + Quick Heart synced.")
            results["emotes_and_hearts"] = "PASS"

            # 8. Follow-Me Mode (initiated from Menu Sheet per Gate G / DL-07)
            print("[8/16] Testing Follow-Me mode...")
            host_page.bring_to_front()
            host_page.click('[data-testid="hud-menu-btn"]')
            host_page.wait_for_selector('[data-testid="mp-follow-invite-btn"]', timeout=5000)
            host_page.click('[data-testid="mp-follow-invite-btn"]')
            guest_page.bring_to_front()
            guest_page.wait_for_selector('[data-testid="mp-follow-invite-banner"]', timeout=10000)
            guest_page.click('[data-testid="mp-follow-accept-btn"]')
            host_page.wait_for_selector('[data-testid="mp-follow-active-pill"]', timeout=10000)
            guest_page.wait_for_selector('[data-testid="mp-follow-active-pill"]', timeout=10000)

            host_page.bring_to_front()
            host_page.keyboard.down("KeyS")
            time.sleep(0.5)
            host_page.keyboard.up("KeyS")
            time.sleep(0.35)

            guest_page.bring_to_front()
            guest_page.click('[data-testid="mp-follow-stop-btn"]')
            wait_for_diag(
                host_page,
                "d.multiplayer && d.multiplayer.followState && d.multiplayer.followState.status === 'idle'",
                timeout_s=10.0,
                label="follow stopped",
            )
            print("  Follow-Me invite -> accept -> active -> stop passed.")
            results["follow_me"] = "PASS"

            # 9. Point-at-Artwork
            print("[9/16] Testing Point-at-Artwork...")
            host_page.bring_to_front()
            art_id = host_page.evaluate(
                """() => {
                    const d = window.__WALK_DIAGNOSTICS__();
                    const st = d.artwork && d.artwork.sampleTiers;
                    if (st && typeof st === 'object') {
                        const keys = Object.keys(st);
                        if (keys.length > 0) return keys[0];
                    }
                    return null;
                }"""
            )
            assert art_id, "Could not locate placed artwork ID in WalkDemo diagnostics"
            opened = host_page.evaluate(
                "(id) => window.__WALK_DIAGNOSTICS__().openArtworkById(id)", art_id
            )
            assert opened, f"openArtworkById({art_id}) returned false"
            host_page.wait_for_selector('[data-testid="look-closer-point-btn"]', timeout=10000)
            host_page.click('[data-testid="look-closer-point-btn"]')
            host_page.locator('[data-testid="look-closer-close"]').first.click()

            guest_page.bring_to_front()
            guest_page.wait_for_selector('[data-testid="mp-pointer-banner"]', timeout=10000)
            wait_for_diag(
                guest_page,
                f"d.multiplayer && d.multiplayer.pointedArtwork && d.multiplayer.pointedArtwork.artworkId === '{art_id}'",
                timeout_s=10.0,
                label="guest received pointed artwork",
            )
            guest_page.click('[data-testid="mp-pointer-look-btn"]')
            time.sleep(0.3)
            guest_page.click('[data-testid="mp-pointer-clear-btn"]')
            wait_for_diag(
                host_page,
                "d.multiplayer && d.multiplayer.pointedArtwork === null",
                timeout_s=10.0,
                label="pointer cleared",
            )
            print(f"  Point-at-Artwork ({art_id}) passed.")
            results["point_at_artwork"] = {"status": "PASS", "artworkId": art_id}

            # 10. Selfie Together (local PNG keepsake + 0 remote uploads)
            print("[10/16] Testing Selfie Together & local private keepsake...")
            lobby_x = guest_d["multiplayer"]["partner"]["x"]
            lobby_z = guest_d["multiplayer"]["partner"]["z"]
            guest_page.bring_to_front()
            guest_page.evaluate(
                "([x, z]) => window.__WALK_DIAGNOSTICS__().setPlayerPose({ x: x + 0.55, z, yawRad: 0 })",
                [lobby_x, lobby_z],
            )
            guest_page.keyboard.press("KeyW")
            time.sleep(0.5)

            host_page.bring_to_front()
            host_page.evaluate(
                "([x, z]) => window.__WALK_DIAGNOSTICS__().setPlayerPose({ x: x - 0.55, z, yawRad: 0 })",
                [lobby_x, lobby_z],
            )
            host_page.keyboard.press("KeyW")
            time.sleep(0.9)

            host_page.screenshot(path=str(out_dir / "phase6_host_3d_view.png"))

            selfie_requests: list[str] = []
            host_page.on("request", lambda req: selfie_requests.append(f"{req.method} {req.url}"))
            host_page.click('[data-testid="hud-menu-btn"]')
            host_page.wait_for_selector('[data-testid="mp-selfie-btn"]', timeout=5000)
            host_page.click('[data-testid="mp-selfie-btn"]')
            host_page.wait_for_selector('[data-testid="mp-selfie-image"]', timeout=15000)
            data_url = host_page.locator('[data-testid="mp-selfie-image"]').get_attribute("src")
            assert data_url and data_url.startswith("data:image/png;base64,")
            png_bytes = base64.b64decode(data_url.split(",", 1)[1])
            selfie_path = out_dir / "phase6_selfie_together.png"
            selfie_path.write_bytes(png_bytes)
            time.sleep(0.5)

            host_d_selfie = host_page.evaluate("() => window.__WALK_DIAGNOSTICS__()")
            keepsakes_count = host_d_selfie["multiplayer"]["savedKeepsakesCount"]
            upload_calls = [
                r for r in selfie_requests if "/api/" in r and not r.startswith("GET ")
            ]
            assert len(png_bytes) > 8000, f"Selfie PNG unexpectedly small: {len(png_bytes)} B"
            assert keepsakes_count >= 1
            assert len(upload_calls) == 0, f"Selfie unexpectedly uploaded remotely: {upload_calls}"
            host_page.click('[data-testid="mp-selfie-close-btn"]')
            print(
                f"  Selfie Together captured ({len(png_bytes)} B, keepsakes={keepsakes_count}, serverUploads=0)."
            )
            results["selfie_together"] = {
                "status": "PASS",
                "pngBytes": len(png_bytes),
                "savedKeepsakesCount": keepsakes_count,
                "serverUploads": 0,
            }

            # 11. Voice verification (fallback vs live LiveKit vs skip)
            if voice_mode == "fallback":
                print("[11/16] Testing Voice unavailable fallback & chat resilience...")
                host_page.click('[data-testid="mp-voice-join-btn"]')
                host_page.wait_for_selector('[data-testid="mp-voice-notice"]', timeout=15000)
                host_d_voice = host_page.evaluate("() => window.__WALK_DIAGNOSTICS__()")
                assert host_d_voice["multiplayer"]["voiceStatus"] in (
                    "unavailable",
                    "quota_exceeded",
                    "error",
                )
                host_page.click('[data-testid="mp-chat-toggle-btn"]')
                host_page.fill('[data-testid="mp-chat-input"]', "Chat still works without voice!")
                host_page.click('[data-testid="mp-chat-send-btn"]')
                wait_for_diag(
                    guest_page,
                    "d.multiplayer && d.multiplayer.chatCount >= 3",
                    timeout_s=10.0,
                    label="chat works after voice fallback",
                )
                host_page.click('[data-testid="mp-chat-close-btn"]')
                print(
                    f"  Voice fallback passed (status={host_d_voice['multiplayer']['voiceStatus']}, chat OK)."
                )
                results["voice"] = {
                    "status": "PASS",
                    "mode": "fallback",
                    "voiceStatus": host_d_voice["multiplayer"]["voiceStatus"],
                }
            elif voice_mode == "live":
                print("[11/16] Testing LIVE LiveKit voice (dual-participant, mic publish, remote audio playback, PTT, mute)...")
                host_page.bring_to_front()
                host_page.click('[data-testid="mp-voice-join-btn"]')
                host_d_v = wait_for_diag(
                    host_page,
                    "d.multiplayer && d.multiplayer.voiceStatus === 'connected' && d.multiplayer.voiceMuted === false",
                    timeout_s=20.0,
                    label="host connected to LiveKit voice",
                )
                assert host_d_v["multiplayer"]["voiceMuted"] is False, "One tap on the mic must join AND turn the mic on (no second tap)"

                guest_page.bring_to_front()
                guest_page.click('[data-testid="mp-voice-join-btn"]')
                guest_d_v = wait_for_diag(
                    guest_page,
                    "d.multiplayer && d.multiplayer.voiceStatus === 'connected' && d.multiplayer.voiceMuted === false",
                    timeout_s=20.0,
                    label="guest connected to LiveKit voice",
                )
                assert guest_d_v["multiplayer"]["voiceMuted"] is False, "Guest one-tap join must turn the mic on"
                # Guest turns mic OFF again (used below to verify PTT) and the OS capture track must be released
                guest_page.click('[data-testid="mp-voice-mute-btn"]')
                wait_for_diag(
                    guest_page,
                    "d.multiplayer && d.multiplayer.voiceMuted === true",
                    timeout_s=10.0,
                    label="guest mic muted",
                )
                guest_released = guest_page.evaluate(
                    "async () => await window.__WALK_DIAGNOSTICS__().multiplayer.getVoiceAudioDiagnostics()"
                )
                assert guest_released["liveMicCaptureTrackCount"] == 0, (
                    f"Guest mic hardware still captured after mute: {guest_released}"
                )

                host_v_init = host_page.evaluate(
                    "async () => await window.__WALK_DIAGNOSTICS__().multiplayer.getVoiceAudioDiagnostics()"
                )
                guest_v_init = guest_page.evaluate(
                    "async () => await window.__WALK_DIAGNOSTICS__().multiplayer.getVoiceAudioDiagnostics()"
                )
                assert host_v_init["roomName"] and host_v_init["roomName"] == guest_v_init["roomName"], (
                    f"Room mismatch: host={host_v_init['roomName']} guest={guest_v_init['roomName']}"
                )
                assert host_v_init["localIdentity"] == "host"
                assert guest_v_init["localIdentity"] == "guest"

                # Host mic is already ON from the single join tap -> verify local publishing + Guest playback
                host_page.bring_to_front()
                wait_for_diag(
                    host_page,
                    "d.multiplayer && d.multiplayer.voiceMuted === false && d.multiplayer.voiceDetails.localAudioPublished === true",
                    timeout_s=10.0,
                    label="host mic unmuted and published",
                )
                # Let WebRTC RTP packets flow for 2.5s
                time.sleep(2.5)
                host_v_pub = host_page.evaluate(
                    "async () => await window.__WALK_DIAGNOSTICS__().multiplayer.getVoiceAudioDiagnostics()"
                )
                guest_v_sub = guest_page.evaluate(
                    "async () => await window.__WALK_DIAGNOSTICS__().multiplayer.getVoiceAudioDiagnostics()"
                )
                assert host_v_pub["outboundAudioPacketsSent"] > 0 and host_v_pub["outboundAudioBytesSent"] > 0, (
                    f"Host mic did not transmit RTP audio packets: {host_v_pub}"
                )
                assert guest_v_sub["remoteAudioSubscribedCount"] >= 1, (
                    f"Guest did not subscribe to Host audio track: {guest_v_sub}"
                )
                assert guest_v_sub["attachedAudioPlayingCount"] >= 1 and guest_v_sub["inboundAudioBytesReceived"] > 0, (
                    f"Guest did not play/receive remote audio: {guest_v_sub}"
                )

                # Mute stops Host microphone transmission
                host_page.click('[data-testid="mp-voice-mute-btn"]')
                wait_for_diag(
                    host_page,
                    "d.multiplayer && d.multiplayer.voiceMuted === true && d.multiplayer.voiceDetails.localAudioPublished === false",
                    timeout_s=10.0,
                    label="host mic muted",
                )
                host_released = host_page.evaluate(
                    "async () => await window.__WALK_DIAGNOSTICS__().multiplayer.getVoiceAudioDiagnostics()"
                )
                assert host_released["liveMicCaptureTrackCount"] == 0, (
                    f"Host mic hardware still captured after mute: {host_released}"
                )

                # Push-to-Talk on Guest (via Menu Sheet per Gate G / DL-07) -> hold unmutes & publishes, release re-mutes
                guest_page.bring_to_front()
                guest_page.click('[data-testid="hud-menu-btn"]')
                guest_page.wait_for_selector('[data-testid="mp-voice-ptt-btn"]', timeout=5000)
                ptt_btn = guest_page.locator('[data-testid="mp-voice-ptt-btn"]')
                ptt_btn.dispatch_event("pointerdown")
                wait_for_diag(
                    guest_page,
                    "d.multiplayer && d.multiplayer.voiceMuted === false && d.multiplayer.voiceDetails.pttActive === true",
                    timeout_s=10.0,
                    label="guest PTT active",
                )
                time.sleep(1.0)
                ptt_btn.dispatch_event("pointerup")
                wait_for_diag(
                    guest_page,
                    "d.multiplayer && d.multiplayer.voiceMuted === true && d.multiplayer.voiceDetails.pttActive === false",
                    timeout_s=10.0,
                    label="guest PTT released",
                )
                guest_page.keyboard.press("Escape")

                # Confirm text chat still works while voice is active
                host_page.bring_to_front()
                host_page.click('[data-testid="mp-chat-toggle-btn"]')
                host_page.fill('[data-testid="mp-chat-input"]', "Chat works alongside LiveKit voice!")
                host_page.click('[data-testid="mp-chat-send-btn"]')
                wait_for_diag(
                    guest_page,
                    "d.multiplayer && d.multiplayer.chatCount >= 3",
                    timeout_s=10.0,
                    label="chat works during live voice",
                )
                host_page.click('[data-testid="mp-chat-close-btn"]')

                # Keep Guest connected to voice so Step 13 verifies Stop Sharing removes Guest from voice!
                print(
                    f"  LiveKit voice PASSED (room={host_v_init['roomName']}, "
                    f"outPkts={host_v_pub['outboundAudioPacketsSent']}, "
                    f"inBytes={guest_v_sub['inboundAudioBytesReceived']}, "
                    f"playing={guest_v_sub['attachedAudioPlayingCount']}, "
                    f"energy={guest_v_sub['inboundAudioEnergy']:.4f})."
                )
                results["voice"] = {
                    "status": "PASS",
                    "mode": "live",
                    "roomConnection": {
                        "passed": True,
                        "roomName": host_v_init["roomName"],
                        "hostIdentity": host_v_init["localIdentity"],
                        "guestIdentity": guest_v_init["localIdentity"],
                        "oneTapJoinedUnmuted": True,
                        "hardwareReleasedOnMute": True,
                    },
                    "micPublishing": {
                        "passed": True,
                        "outboundAudioPacketsSent": host_v_pub["outboundAudioPacketsSent"],
                        "outboundAudioBytesSent": host_v_pub["outboundAudioBytesSent"],
                        "muteStoppedPublication": True,
                        "pushToTalkWorked": True,
                    },
                    "remoteAudioPlayback": {
                        "passed": True,
                        "remoteAudioSubscribedCount": guest_v_sub["remoteAudioSubscribedCount"],
                        "attachedAudioPlayingCount": guest_v_sub["attachedAudioPlayingCount"],
                        "inboundAudioBytesReceived": guest_v_sub["inboundAudioBytesReceived"],
                        "inboundAudioEnergy": round(guest_v_sub["inboundAudioEnergy"], 6),
                    },
                }
            else:
                print("[11/16] Skipping voice check (--voice-mode skip).")
                results["voice"] = {"status": "SKIPPED", "mode": "skip"}

            # 12. Disconnect -> auto-reconnect (fresh single-use ticket, no duplicate)
            print("[12/16] Testing disconnect -> auto-reconnect...")
            host_page.bring_to_front()
            host_page.evaluate("() => window.__WALK_DIAGNOSTICS__().multiplayer.simulateNetworkDrop()")
            host_d_reconn = wait_for_diag(
                host_page,
                "d.multiplayer && d.multiplayer.status === 'connected' && d.multiplayer.reconnectCount >= 1 && d.multiplayer.partner !== null",
                timeout_s=20.0,
                label="host auto-reconnected",
            )
            guest_d_reconn = wait_for_diag(
                guest_page,
                "d.multiplayer && d.multiplayer.status === 'connected' && d.multiplayer.partner && d.multiplayer.partner.role === 'host'",
                timeout_s=15.0,
                label="guest sees reconnected host",
            )
            print(
                f"  Auto-reconnect passed (reconnectCount={host_d_reconn['multiplayer']['reconnectCount']}, "
                f"avgRttMs={host_d_reconn['multiplayer']['avgRttMs']})."
            )
            results["disconnect_reconnect"] = {
                "status": "PASS",
                "reconnectCount": host_d_reconn["multiplayer"]["reconnectCount"],
                "avgRttMs": host_d_reconn["multiplayer"]["avgRttMs"],
                "guestAvgRttMs": guest_d_reconn["multiplayer"]["avgRttMs"],
            }

            # 13. Stop Sharing -> immediate live Guest eviction
            print("[13/16] Testing Stop Sharing -> live Guest eviction...")
            host_page.bring_to_front()
            host_page.locator('button:has-text("Exit")').first.click()
            host_page.wait_for_selector('[data-testid="share-stop-btn"]', timeout=15000)
            host_page.click('[data-testid="share-stop-btn"]')
            host_page.wait_for_selector('[data-testid="share-stop-confirm-yes"]', timeout=5000)
            host_page.click('[data-testid="share-stop-confirm-yes"]')
            host_page.wait_for_selector('[data-testid="share-stopped-banner"]', timeout=20000)

            guest_evicted = wait_for_diag(
                guest_page,
                "d.multiplayer && (d.multiplayer.status === 'revoked' || d.multiplayer.status === 'deleted')",
                timeout_s=15.0,
                label="guest live eviction on Stop Sharing",
            )
            if voice_mode == "live":
                guest_evicted = wait_for_diag(
                    guest_page,
                    "d.multiplayer && d.multiplayer.voiceStatus !== 'connected'",
                    timeout_s=15.0,
                    label="guest removed from LiveKit voice room on Stop Sharing",
                )
            print(
                f"  Live Guest immediately evicted (status={guest_evicted['multiplayer']['status']}, "
                f"voiceStatus={guest_evicted['multiplayer']['voiceStatus']})."
            )
            results["stop_sharing_live_eviction"] = {
                "status": "PASS",
                "guestStatus": guest_evicted["multiplayer"]["status"],
                "guestVoiceStatus": guest_evicted["multiplayer"]["voiceStatus"],
            }

            # 14. Delete Everything cleanup
            print("[14/16] Testing Delete Everything cleanup...")
            host_page.click('[data-testid="share-delete-btn"]')
            host_page.wait_for_selector('[data-testid="share-delete-confirm-yes"]', timeout=10000)
            host_page.click('[data-testid="share-delete-confirm-yes"]')
            host_page.wait_for_selector('[data-testid="share-deleted-banner"]', timeout=25000)
            print("  Delete Everything succeeded cleanly.")
            results["delete_everything"] = "PASS"

            # 15. Reopening deleted share link in fresh tab is cleanly rejected
            print("[15/16] Verifying deleted share link is rejected...")
            guest_check_page = guest_ctx.new_page()
            guest_check_page.goto(share_url, wait_until="networkidle", timeout=30000)
            err_el = guest_check_page.locator('[data-testid^="guest-error-"]').first
            err_el.wait_for(state="visible", timeout=20000)
            err_testid = err_el.get_attribute("data-testid")
            print(f"  Deleted share link cleanly rejected ({err_testid}).")
            results["deleted_link_rejected"] = {"status": "PASS", "testid": err_testid}

            # 16. Console & page error audit
            unexpected_host_errors = [
                e
                for e in host_errors
                if not (
                    voice_mode == "fallback"
                    and ("503" in e or "voice/ticket" in e or "VOICE_NOT_CONFIGURED" in e)
                )
            ]
            unexpected_guest_errors = [
                e
                for e in guest_errors
                if "404" not in e and "410" not in e and "share/resolve" not in e
            ]
            results["console_errors"] = {
                "unexpectedHostErrors": unexpected_host_errors,
                "unexpectedGuestErrors": unexpected_guest_errors,
            }
        finally:
            browser.close()

    print("\n=== PHASE 6 DUAL-CONTEXT E2E SUMMARY ===")
    print(json.dumps(results, indent=2, ensure_ascii=False))
    if unexpected_host_errors or unexpected_guest_errors:
        print("ERROR: Unexpected browser console/page errors detected.", file=sys.stderr)
        return 2
    return 0


def main() -> None:
    args = parse_args()
    raise SystemExit(
        run_e2e(
            base_url=args.base_url,
            out_dir=args.out_dir,
            voice_mode=args.voice_mode,
            headed=args.headed,
        )
    )


if __name__ == "__main__":
    main()
