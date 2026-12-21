"""
Captures the complete 96-screenshot "after" matrix into docs/redesign/after/
mirroring docs/redesign/before/ (12 screens x 4 viewports x 2 locales = 96 PNGs)
from the final redesigned apps/web/dist/ build (R-202).
"""

from __future__ import annotations

import copy
import http.server
import json
import re
import threading
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
DIST = ROOT / "apps" / "web" / "dist"
OUT = ROOT / "docs" / "redesign" / "after"

BASE_MUSEUM = json.loads((ROOT / "packages" / "shared" / "examples" / "museum.example.json").read_text("utf-8"))
BASE_MUSEUM["meta"]["title"] = {"en": "Summer in Alexandria", "ar": "صيف في الإسكندرية"}
BASE_MUSEUM["meta"]["creatorName"] = "Sara"
BASE_MUSEUM["settings"] = {"allowGuestbook": True}
BASE_MUSEUM["guestbookEntries"] = [
    {
        "id": "gb_after_1",
        "slotId": "slot_guestbook",
        "authorRole": "host",
        "text": "Every room holds a quiet afternoon by the sea.",
        "color": "#8E2F2F",
        "createdAt": "2026-08-14T16:20:00.000Z",
    },
    {
        "id": "gb_after_2",
        "slotId": "slot_guestbook",
        "authorRole": "guest",
        "text": "أجمل معرض ذكريات، شكرًا على كل تفصيل دافئ ❤️",
        "color": "#8E2F2F",
        "createdAt": "2026-08-14T16:28:00.000Z",
    },
]

VIEWPORTS = [
    ("desktop-1440x900", 1440, 900, False),
    ("tablet-834x1194", 834, 1194, True),
    ("phone-390x844", 390, 844, True),
    ("landscape-844x390", 844, 390, True),
]

STEPS = [
    ("purpose", "02-create-step1-story.png"),
    ("size", "03-create-step2-size.png"),
    ("theme", "04-create-step3-theme.png"),
    ("upload", "05-create-step4-upload.png"),
    ("arrange", "06-create-step5-arrange.png"),
    ("walls", "07-create-step6-walls.png"),
    ("preview", "08-create-step7-share.png"),
]


def start_dist_server():
    class Handler(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=str(DIST), **kwargs)

        def log_message(self, format, *args):
            pass

    class QuietThreadingServer(http.server.ThreadingHTTPServer):
        daemon_threads = True
        allow_reuse_address = True

    httpd = QuietThreadingServer(("127.0.0.1", 0), Handler)
    port = httpd.server_address[1]
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    return httpd, port


def attach_mocks(page, museum, passcode_required: bool):
    page.route(re.compile(r"fonts\.googleapis\.com"), lambda r: r.fulfill(status=200, content_type="text/css", body=""))
    page.route(re.compile(r"fonts\.gstatic\.com"), lambda r: r.fulfill(status=200, content_type="font/woff2", body=b""))
    page.route(re.compile(r"/health(\?.*)?$"), lambda r: r.fulfill(status=200, content_type="application/json", body='{"ok":true}'))
    page.route(
        re.compile(r"/api/share/inspect(\?.*)?$"),
        lambda r: r.fulfill(
            status=200,
            content_type="application/json",
            body=json.dumps({
                "ok": True,
                "status": "ok",
                "passcodeRequired": passcode_required,
                "expiresAt": None,
                "preview": {"title": museum["meta"]["title"], "themeId": "grand-gallery", "language": "en"},
            }),
        ),
    )
    page.route(
        re.compile(r"/api/share/unlock(\?.*)?$"),
        lambda r: r.fulfill(
            status=200,
            content_type="application/json",
            body=json.dumps({"ok": True, "museum": museum, "mediaUrls": {}, "expiresAt": None}),
        ),
    )
    page.route(
        re.compile(r"/api/share/guestbook/list(\?.*)?$"),
        lambda r: r.fulfill(
            status=200,
            content_type="application/json",
            body=json.dumps({"ok": True, "allowGuestbook": True, "guestbookEntries": museum["guestbookEntries"]}),
        ),
    )
    page.route(
        re.compile(r"/api/share/realtime-ticket(\?.*)?$"),
        lambda r: r.fulfill(
            status=200,
            content_type="application/json",
            body=json.dumps({
                "ok": True,
                "ticket": "mock_after_ticket",
                "museumId": museum["id"],
                "role": "guest",
                "participantId": "p_guest_after",
                "displayName": "Nour",
                "characterBase": "female",
                "expiresAt": "2099-01-01T00:00:00.000Z",
            }),
        ),
    )

    def handle_ws(ws):
        def on_msg(msg):
            try:
                data = json.loads(msg)
            except Exception:
                return
            if data.get("type") == "auth":
                ws.send(json.dumps({
                    "type": "welcome",
                    "protocolVersion": 2,
                    "museumId": museum["id"],
                    "selfRole": "guest",
                    "selfParticipantId": "p_guest_after",
                    "maxPlayers": 2,
                    "restored": False,
                    "serverTime": 1760000000000,
                    "players": [
                        {
                            "participantId": "p_guest_after", "role": "guest", "displayName": "Nour",
                            "characterBase": "female", "x": 0, "y": 0, "z": 2, "rotY": 0, "vx": 0, "vz": 0,
                            "lastAckSeq": 0, "animState": "idle", "cameraMode": "first",
                            "voiceConnected": False, "voiceMuted": True, "voiceSpeaking": False,
                            "emoteId": None, "emoteUntilMs": 0,
                        },
                        {
                            "participantId": "p_host_after", "role": "host", "displayName": "Sara",
                            "characterBase": "male", "x": 1.2, "y": 0, "z": 1.5, "rotY": 180, "vx": 0, "vz": 0,
                            "lastAckSeq": 0, "animState": "idle", "cameraMode": "third",
                            "voiceConnected": True, "voiceMuted": False, "voiceSpeaking": True,
                            "emoteId": None, "emoteUntilMs": 0,
                        },
                    ],
                    "followState": {
                        "status": "idle", "leaderRole": None, "followerRole": None,
                        "leaderParticipantId": None, "followerParticipantId": None, "updatedAt": 0,
                    },
                    "pointedArtwork": None,
                }))
            elif data.get("type") == "rtt_ping":
                ws.send(json.dumps({"type": "rtt_pong", "t": data.get("t", 0)}))
        ws.on_message(on_msg)

    page.route_web_socket(re.compile(r"/ws/museum"), handle_ws)


def switch_step(page, step_id: str):
    tab = page.locator(f'[data-testid="wizard-step-tab-{step_id}"]').first
    if tab.is_visible():
        tab.click()
    else:
        page.locator(".om-stepper-mobile-trigger").first.click()
        page.locator(f'[data-testid="wizard-step-tab-{step_id}-mobile"]').first.click()
    page.wait_for_timeout(200)


def main() -> None:
    httpd, port = start_dist_server()
    base = f"http://127.0.0.1:{port}"
    total = 0

    with sync_playwright() as p:
        browser = p.chromium.launch()
        for vp_name, w, h, has_touch in VIEWPORTS:
            for lang in ("en", "ar"):
                dest_dir = OUT / vp_name / lang
                dest_dir.mkdir(parents=True, exist_ok=True)
                ctx = browser.new_context(viewport={"width": w, "height": h}, has_touch=has_touch, is_mobile=has_touch)
                page = ctx.new_page()
                museum = copy.deepcopy(BASE_MUSEUM)
                attach_mocks(page, museum, passcode_required=True)

                # 01 Landing
                page.goto(f"{base}/", wait_until="networkidle")
                if lang == "ar":
                    page.click('[data-testid="lang-btn-ar"]')
                    page.wait_for_function("() => document.documentElement.dir === 'rtl'", timeout=5000)
                page.evaluate("() => document.fonts.ready")
                page.wait_for_timeout(200)
                page.screenshot(path=str(dest_dir / "01-landing.png"), full_page=False)
                total += 1

                # 02..08 Creator Steps 1..7
                page.goto(f"{base}/#create", wait_until="domcontentloaded")
                page.wait_for_selector('[data-testid="creator-wizard"]', timeout=15000)
                for step_id, fname in STEPS:
                    switch_step(page, step_id)
                    page.evaluate("() => document.fonts.ready")
                    page.screenshot(path=str(dest_dir / fname), full_page=False)
                    total += 1

                # 10 Guest Passcode -> 11 Invitation -> 12 Character -> 09 Walk
                page.goto(f"{base}/#visit/om_sh_after_matrix_0123456789abcdef", wait_until="domcontentloaded")
                page.wait_for_selector('[data-testid="guest-passcode-input"]', timeout=15000)
                page.evaluate("() => document.fonts.ready")
                page.wait_for_timeout(150)
                page.screenshot(path=str(dest_dir / "10-guest-passcode.png"), full_page=False)
                total += 1

                page.fill('[data-testid="guest-passcode-input"]', "1234")
                page.click('[data-testid="guest-passcode-submit"]')
                page.wait_for_selector('[data-testid="guest-unwrap-btn"]', timeout=15000)
                page.wait_for_timeout(550)
                page.screenshot(path=str(dest_dir / "11-guest-gift.png"), full_page=False)
                total += 1

                page.click('[data-testid="guest-unwrap-btn"]')
                page.wait_for_selector('[data-testid="guest-enter-3d-btn"]', timeout=15000)
                page.wait_for_timeout(250)
                page.screenshot(path=str(dest_dir / "12-guest-character.png"), full_page=False)
                total += 1

                page.click('[data-testid="guest-enter-3d-btn"]')
                page.wait_for_selector('[data-testid="walk-exit-btn"]', timeout=20000)
                page.wait_for_selector(".om-hud-layer:not(.om-hud-layer--hidden)", timeout=15000)
                page.wait_for_timeout(350)
                page.screenshot(path=str(dest_dir / "09-walk.png"), full_page=False)
                total += 1

                ctx.close()
                print(f"[capture_after_matrix] {vp_name}/{lang}: 12/12 saved")
        browser.close()

    httpd.shutdown()
    print(f"[capture_after_matrix] COMPLETE: {total} PNGs written to {OUT}")


if __name__ == "__main__":
    main()
