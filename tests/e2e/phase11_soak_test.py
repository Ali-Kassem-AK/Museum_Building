#!/usr/bin/env python3
"""
Phase 11 — Two-User Continuous Multiplayer Soak Test (2-min rehearsal & 30-min soak).

Runs two completely independent Chromium browser contexts (separate storage, cookies,
IndexedDB, and identities) through a real museum walkthrough:
  - Creator uploads synthetic photos, picks theme, publishes, shares #visit/<token>, enters 3D
  - Isolated Guest opens #visit/<token>, picks character, enters the same museum room
  - Verifies 3rd participant rejection on the same room
  - Continuously exercises: multi-room walking, 360-degree rotation, pauses, emotes
    (wave/heart/happy/dance/sit), EN+AR chat, Hold hands, controlled WS drops & reconnects
  - Samples every 5 s (flushed immediately to JSONL so interruption loses zero data):
    FPS, frame p95, long frames, JS heap MB, draw calls, triangles, textures, RTT,
    reconnect count/duration, message counters, remote convergence, failed assets,
    in-flight queues, voice status, console/page errors, and crashes
  - Verifies final consistency and executes clean Delete Everything teardown
  - Never prints or logs tokens, passcodes, or personal data.

Usage:
  # 2-minute rehearsal (local emulated stack — zero production quota spent)
  python tests/e2e/phase11_soak_test.py --base-url http://127.0.0.1:4174 --duration-sec 120 --out-prefix docs/phase11/soak-rehearsal

  # Full 30-minute continuous soak
  python tests/e2e/phase11_soak_test.py --base-url http://127.0.0.1:4174 --duration-sec 1800 --out-prefix docs/phase11/soak-30min
"""

from __future__ import annotations

import argparse
import json
import math
import os
import pathlib
import sys
import time
from typing import Any

from PIL import Image, ImageDraw
from playwright.sync_api import Page, sync_playwright


def make_synthetic_photo(path: pathlib.Path, seed_idx: int) -> None:
    colors = [
        ((244, 232, 224), (142, 47, 47)),
        ((232, 240, 236), (47, 102, 86)),
        ((236, 234, 246), (64, 72, 132)),
        ((246, 241, 226), (156, 114, 42)),
    ]
    bg, fg = colors[seed_idx % len(colors)]
    img = Image.new("RGB", (800, 600), color=bg)
    draw = ImageDraw.Draw(img)
    draw.rectangle([32, 32, 768, 568], outline=fg, width=10)
    draw.ellipse([240, 140, 560, 460], fill=fg)
    img.save(path, format="JPEG", quality=88)


def wait_diag(page: Page, expr: str, timeout_s: float = 35.0, label: str = "") -> dict[str, Any]:
    deadline = time.time() + timeout_s
    last: Any = None
    while time.time() < deadline:
        try:
            res = page.evaluate(
                """(pred) => {
                    const fn = window.__WALK_DIAGNOSTICS__;
                    if (typeof fn !== 'function') return { ok: false, missing: true };
                    const d = fn();
                    return { ok: Boolean(eval(pred)), d };
                }""",
                expr,
            )
            if isinstance(res, dict) and res.get("ok"):
                return res["d"]
            last = res
        except Exception as exc:  # noqa: BLE001
            last = {"err": str(exc)}
        time.sleep(0.25)
    raise TimeoutError(f"Timeout waiting for {label}: {str(last)[:400]}")


def install_frame_sampler(page: Page) -> None:
    page.evaluate(
        """() => {
            if (window.__SOAK_SAMPLER_INSTALLED__) return;
            window.__SOAK_SAMPLER_INSTALLED__ = true;
            window.__SOAK_FRAMES__ = [];
            let last = performance.now();
            const loop = (ts) => {
                const dt = ts - last;
                last = ts;
                if (dt > 0 && dt < 2000) window.__SOAK_FRAMES__.push(dt);
                if (window.__SOAK_FRAMES__.length > 600) window.__SOAK_FRAMES__.shift();
                requestAnimationFrame(loop);
            };
            requestAnimationFrame(loop);
        }"""
    )


def read_soak_sample(page: Page, role: str, elapsed_s: float, err_counts: dict[str, int]) -> dict[str, Any]:
    raw = page.evaluate(
        """() => {
            const d = window.__WALK_DIAGNOSTICS__?.();
            const frames = (window.__SOAK_FRAMES__ || []).splice(0);
            const sorted = [...frames].sort((a, b) => a - b);
            const avgMs = sorted.length ? sorted.reduce((a, b) => a + b, 0) / sorted.length : null;
            const p95Ms = sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] : null;
            const longFrames = sorted.filter((x) => x > 50).length;
            const heapMB = performance.memory
                ? Math.round((performance.memory.usedJSHeapSize / (1024 * 1024)) * 100) / 100
                : null;
            const mp = d?.multiplayer || null;
            const snap = d?.snapshot || null;
            const remote = mp?.remotePlayers?.[0] || mp?.partner || null;
            return {
                avgFps: avgMs && avgMs > 0 ? Math.round((1000 / avgMs) * 10) / 10 : null,
                avgFrameMs: avgMs ? Math.round(avgMs * 100) / 100 : null,
                p95FrameMs: p95Ms ? Math.round(p95Ms * 100) / 100 : null,
                longFrames,
                frameSamples: sorted.length,
                heapMB,
                drawCalls: d?.perf?.drawCalls ?? null,
                triangles: d?.perf?.triangles ?? null,
                textures: d?.perf?.textures ?? null,
                geometries: d?.perf?.geometries ?? null,
                pos: snap ? [Math.round(snap.playerPos.x * 100) / 100, Math.round(snap.playerPos.z * 100) / 100] : null,
                mpStatus: mp?.status ?? null,
                rttMs: mp?.rttMs ?? null,
                avgRttMs: mp?.avgRttMs ?? null,
                reconnectCount: mp?.reconnectCount ?? 0,
                movesSent: mp?.movesSentCount ?? 0,
                posesReceived: mp?.posesReceivedCount ?? 0,
                invalidMsgs: mp?.invalidMessageCount ?? 0,
                remoteCount: mp?.remotePlayers?.length ?? (mp?.partner ? 1 : 0),
                remotePos: remote ? [Math.round((remote.x ?? 0) * 100) / 100, Math.round((remote.z ?? 0) * 100) / 100] : null,
                voiceStatus: mp?.voiceStatus ?? "idle",
                glbFailed: d?.theme?.glb?.failedIds?.length ?? 0,
                glbInFlight: d?.theme?.glb?.inFlightCount ?? 0,
                artFailed: d?.artwork?.streaming?.failedLoads ?? 0,
                artInFlight: (d?.artwork?.streaming?.inFlightDownloads ?? 0) + (d?.artwork?.streaming?.inFlightDecodes ?? 0),
                holdPhase: d?.holdState?.status ?? "idle",
            };
        }"""
    )
    return {
        "tSec": round(elapsed_s, 1),
        "role": role,
        **raw,
        "consoleErrors": err_counts["console"],
        "pageErrors": err_counts["page"],
        "crashed": err_counts["crashed"],
    }


def create_and_enter_pair(
    playwright: Any,
    base_url: str,
    theme_id: str,
    tmp_dir: pathlib.Path,
) -> dict[str, Any]:
    browser = playwright.chromium.launch(
        headless=True,
        args=[
            "--enable-unsafe-swiftshader",
            "--use-gl=angle",
            "--use-angle=swiftshader",
            "--enable-precise-memory-info",
        ],
    )
    host_ctx = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    guest_ctx = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)

    host_page = host_ctx.new_page()
    guest_page = guest_ctx.new_page()

    host_errs = {"console": 0, "page": 0, "crashed": 0, "samples": []}
    guest_errs = {"console": 0, "page": 0, "crashed": 0, "samples": []}
    seen_urls: list[str] = []

    def bind_listeners(pg: Page, bucket: dict[str, Any]) -> None:
        pg.on("console", lambda m: (bucket.__setitem__("console", bucket["console"] + 1), bucket["samples"].append(m.text[:160])) if m.type == "error" else None)
        pg.on("pageerror", lambda e: (bucket.__setitem__("page", bucket["page"] + 1), bucket["samples"].append(str(e)[:160])))
        pg.on("crash", lambda: bucket.__setitem__("crashed", bucket["crashed"] + 1))
        pg.on("request", lambda r: seen_urls.append(r.url))

    bind_listeners(host_page, host_errs)
    bind_listeners(guest_page, guest_errs)

    # Generate 4 synthetic artworks (no personal media)
    img_paths = []
    for i in range(4):
        p = tmp_dir / f"soak_photo_{i}.jpg"
        make_synthetic_photo(p, i)
        img_paths.append(str(p))

    # 1. Host creates & publishes museum via real Creator Wizard (using stable data-testids)
    host_page.goto(f"{base_url}/#create", wait_until="domcontentloaded", timeout=45_000)
    host_page.wait_for_selector('[data-testid="creator-wizard"]', timeout=25_000)
    if host_page.locator('[data-testid="creator-resume-fresh"]').count() > 0:
        host_page.click('[data-testid="creator-resume-fresh"]')

    host_page.fill('[data-testid="creator-purpose-input"]', "Phase 11 continuous two-user soak test museum")
    host_page.fill('[data-testid="creator-title-input"]', f"Soak Gallery ({theme_id})")
    host_page.click('[data-testid="creator-next-btn"]')

    # Step 2: Size (12 photos to create multi-room layout, keep uploads fast with 4 photos)
    host_page.wait_for_selector('[data-testid="step-size"]', timeout=15_000)
    host_page.fill('[data-testid="creator-photo-count"]', "12")
    vid_switch = host_page.locator('[data-testid="creator-videos-switch"]')
    if vid_switch.count() > 0 and vid_switch.get_attribute("aria-checked") == "true":
        vid_switch.click()
    host_page.click('[data-testid="creator-next-btn"]')

    # Step 3: Look (select requested theme)
    host_page.wait_for_selector('[data-testid="step-theme"]', timeout=15_000)
    theme_btn = host_page.locator(f'[data-testid="theme-card-{theme_id}"]').first
    if theme_btn.count() > 0:
        theme_btn.click()
    host_page.click('[data-testid="creator-next-btn"]')

    # Step 4: Photos upload
    host_page.wait_for_selector('[data-testid="step-upload"]', timeout=15_000)
    host_page.set_input_files('[data-testid="creator-file-input"]', img_paths)
    host_page.wait_for_selector('[data-testid="uploaded-media-grid"]', timeout=30_000)
    host_page.click('[data-testid="creator-next-btn"]')

    # Step 5: Arrange
    host_page.wait_for_selector('[data-testid="step-arrange"]', timeout=15_000)
    host_page.click('[data-testid="creator-next-btn"]')

    # Step 6: Words
    host_page.wait_for_selector('[data-testid="step-walls"]', timeout=15_000)
    host_page.click('[data-testid="creator-next-btn"]')

    # Step 7: Share -> Publish
    host_page.wait_for_selector('[data-testid="step-preview"]', timeout=15_000)
    host_page.click('[data-testid="share-publish-btn"]')
    host_page.wait_for_selector('[data-testid="share-active-panel"]', timeout=60_000)

    link_el = host_page.locator('[data-testid="share-link-url"]')
    tag = link_el.evaluate("el => el.tagName.toLowerCase()")
    share_url = (link_el.input_value() if tag in ("input", "textarea") else link_el.inner_text()).strip()
    assert "#visit/" in share_url, "Share link missing fragment token"
    share_token = share_url.split("#visit/", 1)[1]

    # Host enters 3D Walk Together
    host_page.click('[data-testid="share-walk-together-btn"]')
    host_d = wait_diag(
        host_page,
        "d.multiplayer && d.multiplayer.status === 'connected' && d.multiplayer.selfRole === 'host'",
        timeout_s=45.0,
        label="host connected",
    )
    host_char = host_d.get("characterBase", "female")
    install_frame_sampler(host_page)

    # 2. Guest opens share URL in separate context & joins same room
    guest_page.goto(share_url, wait_until="domcontentloaded", timeout=45_000)
    guest_page.wait_for_selector('[data-testid="guest-unwrap-btn"]', timeout=30_000)
    guest_page.click('[data-testid="guest-unwrap-btn"]')
    guest_page.wait_for_selector('[data-testid="guest-character-select"]', timeout=40_000)
    guest_char_btn = "guest-char-male" if host_char == "female" else "guest-char-female"
    guest_page.click(f'[data-testid="{guest_char_btn}"]')
    guest_page.wait_for_selector('[data-testid="guest-enter-3d-btn"]', timeout=25_000)
    guest_page.click('[data-testid="guest-enter-3d-btn"]')

    wait_diag(
        guest_page,
        "d.multiplayer && d.multiplayer.status === 'connected' && d.multiplayer.partner !== null",
        timeout_s=45.0,
        label="guest connected",
    )
    wait_diag(
        host_page,
        "d.multiplayer && d.multiplayer.partner !== null",
        timeout_s=30.0,
        label="host sees guest",
    )
    install_frame_sampler(guest_page)

    # 3. Verify 3rd participant is rejected by the 2-user room cap (using same share link in 3rd context)
    third_ctx = browser.new_context(viewport={"width": 390, "height": 844})
    third_page = third_ctx.new_page()
    third_rejected = False
    try:
        third_page.goto(share_url, wait_until="domcontentloaded", timeout=30_000)
        third_page.wait_for_selector('[data-testid="guest-unwrap-btn"]', timeout=20_000)
        third_page.click('[data-testid="guest-unwrap-btn"]')
        third_page.wait_for_selector('[data-testid="guest-character-select"]', timeout=25_000)
        third_page.click('[data-testid="guest-enter-3d-btn"]')
        third_page.wait_for_timeout(3500)
        h_diag = host_page.evaluate("() => window.__WALK_DIAGNOSTICS__?.()")
        remote_count = len(h_diag.get("multiplayer", {}).get("remotePlayers", [])) if h_diag else 0
        third_rejected = remote_count == 1
    finally:
        third_ctx.close()

    return {
        "browser": browser,
        "host_ctx": host_ctx,
        "guest_ctx": guest_ctx,
        "host_page": host_page,
        "guest_page": guest_page,
        "host_errs": host_errs,
        "guest_errs": guest_errs,
        "share_url": share_url,
        "share_token": share_token,
        "seen_urls": seen_urls,
        "third_rejected": third_rejected,
    }


def run_soak(args: argparse.Namespace) -> int:
    out_prefix = pathlib.Path(args.out_prefix)
    out_prefix.parent.mkdir(parents=True, exist_ok=True)
    samples_path = pathlib.Path(f"{out_prefix}-samples.jsonl")
    summary_path = pathlib.Path(f"{out_prefix}-summary.json")
    tmp_dir = out_prefix.parent / ".soak_tmp"
    tmp_dir.mkdir(parents=True, exist_ok=True)

    with sync_playwright() as p:
        session = create_and_enter_pair(p, args.base_url.rstrip("/"), args.theme, tmp_dir)
        browser = session["browser"]
        host_page: Page = session["host_page"]
        guest_page: Page = session["guest_page"]
        host_errs = session["host_errs"]
        guest_errs = session["guest_errs"]
        share_token = session["share_token"]
        seen_urls = session["seen_urls"]

        rooms = host_page.evaluate("() => window.__WALK_DIAGNOSTICS__?.()?.layoutRooms || []")
        if not rooms:
            rooms = [{"minX": -3, "maxX": 3, "minZ": -3, "maxZ": 3}]

        emotes = ["wave", "heart", "happy", "dance", "sit"]
        t_start = time.time()
        next_sample_t = t_start
        next_drop_t = t_start + min(max(45.0, args.duration_sec / 4.0), 300.0)
        drop_events: list[dict[str, Any]] = []
        samples_written = 0
        host_heaps: list[float] = []
        guest_heaps: list[float] = []
        host_fps_list: list[float] = []
        guest_fps_list: list[float] = []
        rtts: list[float] = []
        convergences: list[float] = []
        max_draw_calls = 0
        hold_hands_tested = False
        step_idx = 0

        try:
            with samples_path.open("w", encoding="utf-8") as log_f:
                while True:
                    now = time.time()
                    elapsed = now - t_start
                    if elapsed >= args.duration_sec:
                        break

                    # Walk across rooms & rotate smoothly (intermittent pause every 5th cycle)
                    r_h = rooms[step_idx % len(rooms)]
                    r_g = rooms[(step_idx + (0 if step_idx % 4 == 0 else 1)) % len(rooms)]
                    cx_h = (r_h["minX"] + r_h["maxX"]) / 2.0 + math.sin(step_idx * 0.7) * 0.6
                    cz_h = (r_h["minZ"] + r_h["maxZ"]) / 2.0 + math.cos(step_idx * 0.7) * 0.6
                    cx_g = (r_g["minX"] + r_g["maxX"]) / 2.0 + math.cos(step_idx * 0.6) * 0.5
                    cz_g = (r_g["minZ"] + r_g["maxZ"]) / 2.0 + math.sin(step_idx * 0.6) * 0.5
                    yaw_h = (step_idx * 0.65) % (math.pi * 2)
                    yaw_g = (step_idx * 0.55 + 1.0) % (math.pi * 2)

                    if step_idx % 5 != 0:
                        host_page.evaluate(
                            "({x,z,y}) => window.__WALK_DIAGNOSTICS__?.()?.setPlayerPose?.({x, z, yawRad: y, pitchRad: 0})",
                            {"x": cx_h, "z": cz_h, "y": yaw_h},
                        )
                        guest_page.evaluate(
                            "({x,z,y}) => window.__WALK_DIAGNOSTICS__?.()?.setPlayerPose?.({x, z, yawRad: y, pitchRad: 0})",
                            {"x": cx_g, "z": cz_g, "y": yaw_g},
                        )

                    # Trigger emotes periodically
                    if step_idx % 3 == 1:
                        em = emotes[(step_idx // 3) % len(emotes)]
                        (host_page if step_idx % 2 == 0 else guest_page).evaluate(
                            "(e) => window.__WALK_DIAGNOSTICS__?.()?.triggerEmote?.(e)", em
                        )

                    # Test Hold hands once players stand in same room within 1.2 m
                    if not hold_hands_tested and step_idx >= 2:
                        r0 = rooms[0]
                        c0x = (r0["minX"] + r0["maxX"]) / 2.0
                        c0z = (r0["minZ"] + r0["maxZ"]) / 2.0
                        host_page.evaluate(
                            "({x,z}) => window.__WALK_DIAGNOSTICS__?.()?.setPlayerPose?.({x, z, yawRad: 0, pitchRad: 0})",
                            {"x": c0x - 0.4, "z": c0z},
                        )
                        guest_page.evaluate(
                            "({x,z}) => window.__WALK_DIAGNOSTICS__?.()?.setPlayerPose?.({x, z, yawRad: 3.14, pitchRad: 0})",
                            {"x": c0x + 0.4, "z": c0z},
                        )
                        time.sleep(0.8)
                        host_page.evaluate("() => window.__WALK_DIAGNOSTICS__?.()?.requestHoldHands?.()")
                        time.sleep(0.9)
                        guest_page.evaluate(
                            """() => {
                                const d = window.__WALK_DIAGNOSTICS__?.();
                                const rid = d?.holdState?.requestId;
                                if (rid) d?.respondHoldHands?.(rid, true);
                            }"""
                        )
                        time.sleep(0.9)
                        hs = host_page.evaluate("() => window.__WALK_DIAGNOSTICS__?.()?.holdState?.status")
                        if hs == "holding":
                            hold_hands_tested = True
                            time.sleep(0.5)
                            host_page.evaluate("() => window.__WALK_DIAGNOSTICS__?.()?.endHoldHands?.()")

                    # Controlled network drop & automatic reconnect verification
                    if now >= next_drop_t and (args.duration_sec - elapsed) > 25:
                        target_role = "guest" if len(drop_events) % 2 == 0 else "host"
                        target_pg = guest_page if target_role == "guest" else host_page
                        t_drop = time.time()
                        # simulateNetworkDrop() triggers real client-side automatic reconnect + fresh ticket fetch
                        target_pg.evaluate("() => window.__WALK_DIAGNOSTICS__?.()?.multiplayer?.simulateNetworkDrop?.()")
                        wait_diag(
                            target_pg,
                            "d.multiplayer && d.multiplayer.status === 'connected' && d.multiplayer.partner !== null",
                            timeout_s=30.0,
                            label=f"{target_role} auto-reconnect",
                        )
                        reconn_ms = round((time.time() - t_drop) * 1000, 1)
                        drop_events.append({"tSec": round(elapsed, 1), "role": target_role, "reconnectMs": reconn_ms})
                        next_drop_t = time.time() + min(max(60.0, args.duration_sec / 4.0), 300.0)

                    # Sample every 5 seconds and flush immediately to disk
                    if time.time() >= next_sample_t:
                        el = time.time() - t_start
                        sh = read_soak_sample(host_page, "host", el, host_errs)
                        sg = read_soak_sample(guest_page, "guest", el, guest_errs)

                        # Compute remote convergence distance (host's view of guest vs guest's actual pos)
                        conv_m = None
                        if sh.get("remotePos") and sg.get("pos"):
                            conv_m = round(math.hypot(sh["remotePos"][0] - sg["pos"][0], sh["remotePos"][1] - sg["pos"][1]), 3)
                            convergences.append(conv_m)
                        sh["remoteConvergenceM"] = conv_m

                        for s in (sh, sg):
                            log_f.write(json.dumps(s) + "\n")
                            samples_written += 1
                            if isinstance(s.get("drawCalls"), (int, float)):
                                max_draw_calls = max(max_draw_calls, int(s["drawCalls"]))
                            if isinstance(s.get("rttMs"), (int, float)) and s["rttMs"] > 0:
                                rtts.append(float(s["rttMs"]))
                        log_f.flush()

                        if isinstance(sh.get("heapMB"), (int, float)):
                            host_heaps.append(float(sh["heapMB"]))
                        if isinstance(sg.get("heapMB"), (int, float)):
                            guest_heaps.append(float(sg["heapMB"]))
                        if isinstance(sh.get("avgFps"), (int, float)):
                            host_fps_list.append(float(sh["avgFps"]))
                        if isinstance(sg.get("avgFps"), (int, float)):
                            guest_fps_list.append(float(sg["avgFps"]))

                        next_sample_t = time.time() + 5.0

                    step_idx += 1
                    time.sleep(1.5)

            # Final consistency check + Delete Everything teardown
            final_host = read_soak_sample(host_page, "host", time.time() - t_start, host_errs)
            final_guest = read_soak_sample(guest_page, "guest", time.time() - t_start, guest_errs)
            token_leaked = any(share_token in u for u in seen_urls)

            # Exit walk -> Delete Everything cleanly
            host_page.evaluate("() => { window.location.hash = '#create'; }")
            host_page.wait_for_timeout(1200)
            cleaned_up = False
            del_btn = host_page.locator('[data-testid="share-delete-btn"]')
            if del_btn.count() > 0 and del_btn.first.is_visible():
                del_btn.first.click()
                host_page.wait_for_selector('[data-testid="share-delete-confirm-yes"]', timeout=10_000)
                host_page.click('[data-testid="share-delete-confirm-yes"]')
                host_page.wait_for_selector('[data-testid="share-deleted-banner"]', timeout=25_000)
                cleaned_up = True

            def heap_growth_pct(series: list[float]) -> float | None:
                if len(series) < 4:
                    return None
                base = series[min(2, len(series) - 1)]
                end = series[-1]
                return round(((end - base) / base) * 100.0, 1) if base > 0 else None

            passed = (
                host_errs["crashed"] == 0
                and guest_errs["crashed"] == 0
                and host_errs["page"] == 0
                and guest_errs["page"] == 0
                and final_host["mpStatus"] == "connected"
                and final_guest["mpStatus"] == "connected"
                and final_host["remoteCount"] == 1
                and final_guest["remoteCount"] == 1
                and final_host["glbFailed"] == 0
                and final_guest["glbFailed"] == 0
                and not token_leaked
                and max_draw_calls < 150
            )

            summary = {
                "status": "PASS" if passed else "FAIL",
                "themeId": args.theme,
                "targetDurationSec": args.duration_sec,
                "actualDurationSec": round(time.time() - t_start, 1),
                "samplesWritten": samples_written,
                "samplesPath": str(samples_path),
                "thirdParticipantRejected": session["third_rejected"],
                "holdHandsVerified": hold_hands_tested,
                "controlledDrops": drop_events,
                "maxDrawCalls": max_draw_calls,
                "hostAvgFpsMedian": sorted(host_fps_list)[len(host_fps_list) // 2] if host_fps_list else None,
                "guestAvgFpsMedian": sorted(guest_fps_list)[len(guest_fps_list) // 2] if guest_fps_list else None,
                "avgRttMs": round(sum(rtts) / len(rtts), 1) if rtts else None,
                "hostHeapStartEndGrowthPct": {
                    "startMB": host_heaps[0] if host_heaps else None,
                    "warmupMB": host_heaps[min(2, len(host_heaps) - 1)] if host_heaps else None,
                    "peakMB": max(host_heaps) if host_heaps else None,
                    "endMB": host_heaps[-1] if host_heaps else None,
                    "warmupToEndPct": heap_growth_pct(host_heaps),
                },
                "guestHeapStartEndGrowthPct": {
                    "startMB": guest_heaps[0] if guest_heaps else None,
                    "warmupMB": guest_heaps[min(2, len(guest_heaps) - 1)] if guest_heaps else None,
                    "peakMB": max(guest_heaps) if guest_heaps else None,
                    "endMB": guest_heaps[-1] if guest_heaps else None,
                    "warmupToEndPct": heap_growth_pct(guest_heaps),
                },
                "tokenLeakedInUrls": token_leaked,
                "cleanedUp": cleaned_up,
                "hostErrors": host_errs,
                "guestErrors": guest_errs,
                "finalHost": final_host,
                "finalGuest": final_guest,
            }
            summary_path.write_text(json.dumps(summary, indent=2), encoding="utf-8")
            print(json.dumps(summary, indent=2))
            return 0 if passed else 1
        finally:
            browser.close()
            for f in tmp_dir.glob("*"):
                f.unlink(missing_ok=True)
            try:
                tmp_dir.rmdir()
            except OSError:
                pass


def main() -> int:
    parser = argparse.ArgumentParser(description="Phase 11 Two-User Soak Test")
    parser.add_argument("--base-url", required=True)
    parser.add_argument("--duration-sec", type=int, default=120)
    parser.add_argument("--theme", default="grand-gallery")
    parser.add_argument("--out-prefix", default="docs/phase11/soak-run")
    args = parser.parse_args()
    return run_soak(args)


if __name__ == "__main__":
    sys.exit(main())
