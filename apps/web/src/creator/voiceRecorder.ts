/**
 * Feature-detected basic voice-note recorder for Phase 4 per-picture customization.
 *
 * - Enforces AudioNoteSchema max duration (60 seconds).
 * - Handles missing microphone, permission denial, and unsupported browsers gracefully
 *   without throwing uncaught errors.
 * - Always releases MediaStream microphone tracks cleanly on stop, cancel, or unmount.
 */

export const MAX_VOICE_NOTE_DURATION_SEC = 60;

export type VoiceRecorderErrorCode =
  | "unsupported"
  | "permission_denied"
  | "not_found"
  | "recording_failed";

export interface RecordedVoiceResult {
  blob: Blob;
  durationSec: number;
  mimeType: string;
}

export function isVoiceRecordingSupported(): boolean {
  return (
    typeof navigator !== "undefined" &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== "undefined"
  );
}

export function pickSupportedAudioMimeType(): string {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") {
    return "audio/webm";
  }
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
  ];
  return candidates.find((m) => MediaRecorder.isTypeSupported(m)) ?? "";
}

export class VoiceNoteRecorder {
  private stream: MediaStream | null = null;
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private startedAtMs = 0;
  private stopTimer: number | null = null;
  private recording = false;

  public get isRecording(): boolean {
    return this.recording;
  }

  public async start(onAutoStop?: (res: RecordedVoiceResult) => void): Promise<
    { ok: true } | { ok: false; code: VoiceRecorderErrorCode }
  > {
    if (!isVoiceRecordingSupported()) {
      return { ok: false, code: "unsupported" };
    }
    if (this.recording) {
      return { ok: true };
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = pickSupportedAudioMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      this.stream = stream;
      this.recorder = recorder;
      this.chunks = [];
      this.startedAtMs = Date.now();
      this.recording = true;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          this.chunks.push(ev.data);
        }
      };

      recorder.start(250);

      // Enforce AudioNoteSchema <= 60s cap automatically
      this.stopTimer = window.setTimeout(() => {
        void this.stop().then((res) => {
          if (res && onAutoStop) onAutoStop(res);
        });
      }, MAX_VOICE_NOTE_DURATION_SEC * 1000);

      return { ok: true };
    } catch (err) {
      this.cleanupStream();
      const name = err instanceof Error ? err.name : "";
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        return { ok: false, code: "permission_denied" };
      }
      if (name === "NotFoundError" || name === "DevicesNotFoundError") {
        return { ok: false, code: "not_found" };
      }
      return { ok: false, code: "recording_failed" };
    }
  }

  public stop(): Promise<RecordedVoiceResult | null> {
    if (!this.recording || !this.recorder) {
      this.cleanupStream();
      return Promise.resolve(null);
    }

    const recorder = this.recorder;
    const elapsedSec = Math.max(
      1,
      Math.min(MAX_VOICE_NOTE_DURATION_SEC, Math.round((Date.now() - this.startedAtMs) / 1000)),
    );

    if (this.stopTimer !== null) {
      window.clearTimeout(this.stopTimer);
      this.stopTimer = null;
    }

    return new Promise((resolve) => {
      recorder.onstop = () => {
        const mimeType = recorder.mimeType || "audio/webm";
        const blob = new Blob(this.chunks, { type: mimeType });
        this.chunks = [];
        this.recording = false;
        this.recorder = null;
        this.cleanupStream();
        resolve(blob.size > 0 ? { blob, durationSec: elapsedSec, mimeType } : null);
      };
      try {
        if (recorder.state !== "inactive") {
          recorder.stop();
        } else {
          this.recording = false;
          this.recorder = null;
          this.cleanupStream();
          resolve(null);
        }
      } catch {
        this.recording = false;
        this.recorder = null;
        this.cleanupStream();
        resolve(null);
      }
    });
  }

  public cancel(): void {
    if (this.stopTimer !== null) {
      window.clearTimeout(this.stopTimer);
      this.stopTimer = null;
    }
    if (this.recorder && this.recorder.state !== "inactive") {
      this.recorder.onstop = null;
      try {
        this.recorder.stop();
      } catch {
        // Ignore stop errors
      }
    }
    this.chunks = [];
    this.recording = false;
    this.recorder = null;
    this.cleanupStream();
  }

  private cleanupStream(): void {
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      }
      this.stream = null;
    }
  }
}
