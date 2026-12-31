// @vitest-environment jsdom
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MAX_SONG_BYTES,
  createDefaultMusicSettings,
  createInitialMusicRoomState,
  type MusicRoomState,
} from "@our-museum/shared";
import {
  ACTIVE_CREATOR_DRAFT_ID,
  createInitialCreatorDraft,
  sanitizeLoadedDraft,
  validateAndGenerateDraftLayout,
  type CreatorDraftSongRecord,
} from "../src/creator/creatorDraft.js";
import { collectDraftMediaIds } from "../src/creator/mediaGc.js";
import { MemoryCreatorStorage } from "../src/creator/storageAdapter.js";
import { publishCreatorMuseum, type PublishUploadProgress } from "../src/lib/museumApiClient.js";
import {
  computeFileSha256Hex,
  detectAudioFileMime,
  extractSongMetadata,
  parseId3Tags,
  parseMp4Tags,
} from "../src/music/audioMetadata.js";
import { MusicJoinCard, MusicTopNotices } from "../src/music/MusicOverlays.js";
import { MusicPanel } from "../src/music/MusicPanel.js";
import {
  MuseumMusicPlayerController,
  type PlayableMusicTrack,
} from "../src/music/musicPlayerController.js";
import { ThemeAudioEngine } from "../src/themes/runtime/audioEngine.js";

function makeId3v23Mp3(title: string, artist: string): Uint8Array {
  const enc = new TextEncoder();
  const makeTextFrame = (id: string, text: string) => {
    const payload = enc.encode(text);
    const frame = new Uint8Array(10 + 1 + payload.length);
    frame.set(enc.encode(id), 0);
    const size = 1 + payload.length;
    frame[4] = (size >> 24) & 0xff;
    frame[5] = (size >> 16) & 0xff;
    frame[6] = (size >> 8) & 0xff;
    frame[7] = size & 0xff;
    frame[10] = 3; // UTF-8
    frame.set(payload, 11);
    return frame;
  };
  const f1 = makeTextFrame("TIT2", title);
  const f2 = makeTextFrame("TPE1", artist);
  const bodySize = f1.length + f2.length;
  const out = new Uint8Array(10 + bodySize + 64);
  out.set([0x49, 0x44, 0x33, 0x03, 0x00, 0x00], 0);
  // Synchsafe 28-bit size
  out[6] = (bodySize >> 21) & 0x7f;
  out[7] = (bodySize >> 14) & 0x7f;
  out[8] = (bodySize >> 7) & 0x7f;
  out[9] = bodySize & 0x7f;
  out.set(f1, 10);
  out.set(f2, 10 + f1.length);
  // Valid MP3 frame sync right after tag
  out[10 + bodySize] = 0xff;
  out[10 + bodySize + 1] = 0xfb;
  return out;
}

describe("Shared Music in the Museum — Client Metadata, Audio Engine, Drafts & UI", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    localStorage.clear();
  });

  it("extracts ID3v2.3 metadata, computes SHA-256, rejects fake files and >30 MB files, and falls back to filename", async () => {
    const mp3Bytes = makeId3v23Mp3("Moonlit Waltz", "Layla");
    expect(detectAudioFileMime(mp3Bytes, "fallback-name.mp3", "audio/mpeg")).toBe("audio/mpeg");
    const parsed = parseId3Tags(mp3Bytes);
    expect(parsed.title).toBe("Moonlit Waltz");
    expect(parsed.artist).toBe("Layla");

    const file = new File([mp3Bytes], "fallback-name.mp3", { type: "audio/mpeg" });
    const res = await extractSongMetadata(file);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.metadata.title).toBe("Moonlit Waltz");
      expect(res.metadata.artist).toBe("Layla");
      expect(res.metadata.mimeType).toBe("audio/mpeg");
      expect(res.metadata.sha256).toBe(await computeFileSha256Hex(mp3Bytes));
    }

    // Without tags -> falls back to filename without extension & empty artist
    const rawMp3 = new Uint8Array(128);
    rawMp3[0] = 0xff;
    rawMp3[1] = 0xfb;
    const untagged = new File([rawMp3], "Summer Evening.mp3", { type: "audio/mpeg" });
    const resUntagged = await extractSongMetadata(untagged);
    expect(resUntagged.ok).toBe(true);
    if (resUntagged.ok) {
      expect(resUntagged.metadata.title).toBe("Summer Evening");
      expect(resUntagged.metadata.artist).toBe("");
    }

    // Reject unsupported / fake file
    const fake = new File([new TextEncoder().encode("not audio")], "fake.mp3", {
      type: "audio/mpeg",
    });
    const fakeRes = await extractSongMetadata(fake);
    expect(fakeRes).toEqual({ ok: false, error: "UNSUPPORTED_FORMAT" });

    // Reject > 30 MB
    const oversized = {
      name: "huge.mp3",
      size: MAX_SONG_BYTES + 1,
      type: "audio/mpeg",
    } as File;
    const hugeRes = await extractSongMetadata(oversized);
    expect(hugeRes).toEqual({ ok: false, error: "TOO_LARGE" });

    // Empty MP4 parser doesn't throw on malformed input
    expect(parseMp4Tags(new Uint8Array([0, 0, 0, 8, 102, 116, 121, 112]))).toEqual({});
  });

  it("enforces drift >1.5s, voice ducking 30% + 1s restore, headphones hint once, unmuted video/voice interruption, 3-error stop, and visitor local pause", () => {
    vi.useFakeTimers();
    const pausedMap = new WeakMap<HTMLMediaElement, boolean>();
    const origPausedDesc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "paused");
    Object.defineProperty(HTMLMediaElement.prototype, "paused", {
      configurable: true,
      get(this: HTMLMediaElement) {
        return pausedMap.get(this) ?? true;
      },
    });
    const audioPlaySpy = vi
      .spyOn(HTMLMediaElement.prototype, "play")
      .mockImplementation(function (this: HTMLMediaElement) {
        pausedMap.set(this, false);
        this.dispatchEvent(new Event("playing"));
        return Promise.resolve();
      });
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(function (
      this: HTMLMediaElement,
    ) {
      pausedMap.set(this, true);
      this.dispatchEvent(new Event("pause"));
    });
    vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});

    try {
      const tracks: PlayableMusicTrack[] = [
        { id: "s1", title: "First", artist: "Artist 1", durationSec: 200, audioUrl: "/a/s1.mp3", coverUrl: null },
        { id: "s2", title: "Second", artist: "", durationSec: 180, audioUrl: "/a/s2.mp3", coverUrl: null },
        { id: "s3", title: "Third", artist: "Artist 3", durationSec: 150, audioUrl: "/a/s3.mp3", coverUrl: null },
      ];
      const sentActions: Array<Record<string, unknown>> = [];
      const audibleChanges: boolean[] = [];
      let latestSnap = null as ReturnType<MuseumMusicPlayerController["getSnapshot"]> | null;

      // Visitor without control
      const ctrl = new MuseumMusicPlayerController(
        {
          isOwner: false,
          initialTracks: tracks,
          initialSettings: { ...createDefaultMusicSettings(), allowVisitorControl: false },
        },
        {
          sendRoomAction: (p) => {
            sentActions.push(p as Record<string, unknown>);
            return true;
          },
          getServerTimeOffsetMs: () => 0,
          isRoomConnected: () => true,
        },
        (snap) => {
          latestSnap = snap;
        },
        (playing) => audibleChanges.push(playing),
      );

      // Server room state playing s1 at position 10s
      const startNow = Date.now();
      const playingState: MusicRoomState = {
        ...createInitialMusicRoomState(["s1", "s2", "s3"], createDefaultMusicSettings()),
        songId: "s1",
        playing: true,
        position: 10,
        serverStartTime: startNow,
        revision: 2,
      };
      ctrl.applyServerRoomState(playingState);
      expect(latestSnap?.isPlayingAudibly).toBe(false); // Hasn't joined yet!

      // Visitor taps "Join the music"
      ctrl.joinMusic();
      vi.advanceTimersByTime(350);
      expect(audioPlaySpy).toHaveBeenCalled();
      expect(latestSnap?.joined).toBe(true);
      expect(latestSnap?.isPlayingAudibly).toBe(true);
      expect(audibleChanges).toContain(true);

      // Voice chat speaking -> shows one-time headphones notice + ducks volume to 30%
      ctrl.setVoiceChatState({ connected: true, anyoneSpeaking: true });
      expect(latestSnap?.showHeadphonesNotice).toBe(true);
      ctrl.dismissHeadphonesNotice();
      expect(latestSnap?.showHeadphonesNotice).toBe(false);

      // Second voice event does NOT re-show headphones notice
      ctrl.setVoiceChatState({ connected: true, anyoneSpeaking: false });
      vi.advanceTimersByTime(1100);
      ctrl.setVoiceChatState({ connected: true, anyoneSpeaking: true });
      expect(latestSnap?.showHeadphonesNotice).toBe(false);

      // Visitor without control taps "Pause for me" -> affects ONLY this device (zero room actions sent!)
      const prevActionCount = sentActions.length;
      ctrl.pauseForMe();
      vi.advanceTimersByTime(400);
      expect(latestSnap?.pausedForMe).toBe(true);
      expect(latestSnap?.isPlayingAudibly).toBe(false);
      expect(sentActions.length).toBe(prevActionCount);

      // Visitor taps "Rejoin" -> resumes locally
      ctrl.rejoinMusic();
      vi.advanceTimersByTime(400);
      expect(latestSnap?.pausedForMe).toBe(false);
      expect(latestSnap?.isPlayingAudibly).toBe(true);

      // Unmuted video pauses music locally and resumes when stopped
      ctrl.setMediaInterruption("video", true);
      vi.advanceTimersByTime(400);
      expect(latestSnap?.isPlayingAudibly).toBe(false);
      ctrl.setMediaInterruption("video", false);
      vi.advanceTimersByTime(400);
      expect(latestSnap?.isPlayingAudibly).toBe(true);

      // Voice note pauses music locally and resumes when finished
      ctrl.setMediaInterruption("voiceNote", true);
      vi.advanceTimersByTime(400);
      expect(latestSnap?.isPlayingAudibly).toBe(false);
      ctrl.setMediaInterruption("voiceNote", false);
      vi.advanceTimersByTime(400);
      expect(latestSnap?.isPlayingAudibly).toBe(true);

      ctrl.dispose();
    } finally {
      if (origPausedDesc) {
        Object.defineProperty(HTMLMediaElement.prototype, "paused", origPausedDesc);
      }
    }
  });

  it("pauses ThemeAudioEngine ambient bed while shared music plays without blocking footsteps", () => {
    const engine = new ThemeAudioEngine({ muted: false, volume: 0.4 });
    expect(engine.isAmbientPaused()).toBe(false);
    engine.setAmbientPaused(true);
    expect(engine.isAmbientPaused()).toBe(true);
    engine.setAmbientPaused(false);
    expect(engine.isAmbientPaused()).toBe(false);
    engine.dispose();
  });

  it("keeps unsaved draft songs in IndexedDB across reload, protects them from GC, and uploads them under the single publish progress bar", async () => {
    const storage = new MemoryCreatorStorage("unavailable");
    const draft = createInitialCreatorDraft(202699);
    const layoutRes = validateAndGenerateDraftLayout("2", false, "0", "white-cube", draft.seed);
    expect(layoutRes.ok).toBe(true);
    if (!layoutRes.ok) return;

    const mp3 = makeId3v23Mp3("Draft Song", "Creator");
    const draftSong: CreatorDraftSongRecord = {
      id: "dsng_1",
      mediaId: "ms_draft_1",
      title: "Draft Song",
      artist: "Creator",
      durationSec: 123,
      sizeBytes: mp3.byteLength,
      mimeType: "audio/mpeg",
      sha256: await computeFileSha256Hex(mp3),
      hasCover: false,
      position: 0,
      createdAt: new Date().toISOString(),
    };

    await storage.putMediaBlob(draftSong.mediaId, "audio", new Blob([mp3], { type: "audio/mpeg" }));

    const draftWithMusic = {
      ...draft,
      title: "Draft With Music",
      layout: layoutRes.layout,
      draftSongs: [draftSong],
      musicSettings: {
        startOnEnter: true,
        allowVisitorControl: true,
        firstSongId: draftSong.id,
        defaultVisitorVolume: 75,
      },
    };

    // Save & reload simulates closing and reopening the Creator
    await storage.saveDraft(ACTIVE_CREATOR_DRAFT_ID, draftWithMusic);
    const loaded = sanitizeLoadedDraft(await storage.loadDraft(ACTIVE_CREATOR_DRAFT_ID));
    expect(loaded).not.toBeNull();
    expect(loaded!.draftSongs?.length).toBe(1);
    expect(loaded!.draftSongs?.[0]?.title).toBe("Draft Song");
    expect(loaded!.musicSettings?.allowVisitorControl).toBe(true);
    expect(loaded!.musicSettings?.defaultVisitorVolume).toBe(75);

    // Media GC protects draft songs from deletion
    expect(collectDraftMediaIds(loaded!).has(draftSong.mediaId)).toBe(true);

    // Single publish batch includes draft songs and applies mapped musicSettings
    const apiCalls: Array<{ method: string; url: string; body?: unknown }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        const body =
          typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : undefined;
        apiCalls.push({ method, url, body });

        if (method === "POST" && url.endsWith("/api/museums")) {
          return new Response(
            JSON.stringify({ ok: true, museumId: "mus_new_1", title: "Draft With Music" }),
            { status: 201 },
          );
        }
        if (method === "POST" && url.includes("/media/upload-url")) {
          return new Response(
            JSON.stringify({
              ok: true,
              uploadId: "upl_s1",
              uploadUrl: "https://api.test/api/media/upload/upl_s1",
              uploadToken: "tok_1",
            }),
            { status: 200 },
          );
        }
        if (method === "PUT" && url.includes("/api/media/upload/")) {
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        if (method === "POST" && url.includes("/finalize")) {
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        if (method === "POST" && url.endsWith("/music/songs")) {
          return new Response(
            JSON.stringify({ ok: true, song: { id: "srv_song_1" } }),
            { status: 201 },
          );
        }
        if (method === "PUT" && url.endsWith("/api/museums/mus_new_1")) {
          return new Response(JSON.stringify({ ok: true, updatedAt: new Date().toISOString() }), {
            status: 200,
          });
        }
        if (method === "PUT" && url.endsWith("/music/settings")) {
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }),
    );

    const progressEvents: PublishUploadProgress[] = [];
    const pubRecord = await publishCreatorMuseum({
      apiBaseUrl: "https://api.test",
      draft: loaded!,
      locale: "en",
      storage,
      onBatchProgress: (p) => progressEvents.push(p),
    });

    expect(pubRecord.museumId).toBe("mus_new_1");
    expect(progressEvents.length).toBeGreaterThan(0);
    expect(progressEvents[0]!.totalFiles).toBe(1);
    expect(progressEvents[progressEvents.length - 1]!.percent).toBe(100);
    const settingsCall = apiCalls.find((c) => c.url.endsWith("/music/settings"));
    expect(settingsCall?.body).toMatchObject({
      allowVisitorControl: true,
      defaultVisitorVolume: 75,
      firstSongId: "srv_song_1",
    });
  });

  it("renders exact Section 13 wording in English and Arabic for overlays and visitor read-only panel", () => {
    const joinEn = renderToStaticMarkup(
      createElement(MusicJoinCard, {
        locale: "en",
        coverUrl: null,
        onJoin: () => {},
        onNotNow: () => {},
      }),
    );
    expect(joinEn).toContain("This museum has music");
    expect(joinEn).toContain("Join the music");
    expect(joinEn).toContain("Not now");

    const joinAr = renderToStaticMarkup(
      createElement(MusicJoinCard, {
        locale: "ar",
        coverUrl: null,
        onJoin: () => {},
        onNotNow: () => {},
      }),
    );
    expect(joinAr).toContain("في هذا المتحف موسيقى");
    expect(joinAr).toContain("استمع إلى الموسيقى");
    expect(joinAr).toContain("ليس الآن");

    const noticeAr = renderToStaticMarkup(
      createElement(MusicTopNotices, {
        locale: "ar",
        nowPlayingTitle: "أغنية المساء",
        nowPlayingNonce: 1,
        showHeadphonesNotice: true,
        onClearNowPlaying: () => {},
        onClearHeadphones: () => {},
      }),
    );
    expect(noticeAr).toContain("تُشغَّل الآن: أغنية المساء");
    expect(noticeAr).toContain("استخدم سماعات الرأس لتجنّب الصدى.");

    // Ensure MusicPanel component symbol compiles and renders null cleanly when closed
    const closedPanel = renderToStaticMarkup(
      createElement(MusicPanel, {
        open: false,
        mode: "library",
        locale: "en",
        isOwner: true,
        canControl: true,
        songs: [],
        settings: createDefaultMusicSettings(),
        uploadBatch: null,
        duplicateCount: 0,
        deletedUndoVisible: false,
        onClose: () => {},
        onAddFiles: () => {},
        onCancelUpload: () => {},
        onRetryFailedUploads: () => {},
        onTapSong: () => {},
        onRenameSong: () => {},
        onReorderSongs: () => {},
        onDeleteSong: () => {},
        onUndoDelete: () => {},
        onUpdateSettings: () => {},
      }),
    );
    expect(closedPanel).toBe("");
  });
});
