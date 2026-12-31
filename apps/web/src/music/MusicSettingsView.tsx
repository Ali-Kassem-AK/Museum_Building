import { useRef, useState } from "react";
import { ArrowLeft, X } from "lucide-react";
import type { Locale, MuseumMusicSettings, MuseumMusicSettingsPatch } from "@our-museum/shared";
import { t } from "@our-museum/ui";

export interface MusicSettingsSongOption {
  id: string;
  title: string;
}

export interface MusicSettingsViewProps {
  locale: Locale;
  settings: MuseumMusicSettings;
  songs: readonly MusicSettingsSongOption[];
  onUpdateSettings: (patch: MuseumMusicSettingsPatch) => void;
  onBack: () => void;
  onClose: () => void;
}

/**
 * Exact Section 9 Music Settings (owner only):
 * Replaces panel content, with arrow-left to return.
 * Rows 56px; switches 44×26px (--mu-control off, --mu-accent on, 22px white knob).
 */
export function MusicSettingsView({
  locale,
  settings,
  songs,
  onUpdateSettings,
  onBack,
  onClose,
}: MusicSettingsViewProps) {
  const sliderRef = useRef<HTMLDivElement | null>(null);
  const [draggingVol, setDraggingVol] = useState(false);

  const setVolumeFromPointer = (clientX: number) => {
    const el = sliderRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    onUpdateSettings({ defaultVisitorVolume: Math.round(ratio * 100) });
  };

  return (
    <>
      <div className="mu-header">
        <div className="mu-header-start">
          <button
            type="button"
            className="mu-icon-btn"
            aria-label={t(locale, "music.back")}
            data-testid="music-settings-back-btn"
            onClick={onBack}
          >
            <ArrowLeft size={20} strokeWidth={1.5} className="om-icon-mirror" aria-hidden="true" />
          </button>
          <h2 className="mu-header-title">{t(locale, "music.settingsTitle")}</h2>
        </div>
        <div className="mu-header-actions">
          <button
            type="button"
            className="mu-icon-btn"
            aria-label={t(locale, "music.close")}
            data-testid="music-close-btn"
            onClick={onClose}
          >
            <X size={20} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="mu-settings-body" data-testid="music-settings-view">
        {/* Start music when someone enters (default On) */}
        <div className="mu-settings-row">
          <span className="mu-settings-label" id="mu-set-start-lbl">
            {t(locale, "music.startOnEnter")}
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={settings.startOnEnter}
            aria-labelledby="mu-set-start-lbl"
            data-testid="music-setting-start-on-enter"
            className={settings.startOnEnter ? "mu-switch mu-switch--on" : "mu-switch"}
            onClick={() => onUpdateSettings({ startOnEnter: !settings.startOnEnter })}
          >
            <span className="mu-switch-knob" aria-hidden="true" />
          </button>
        </div>

        {/* Let visitors control music (default Off) */}
        <div className="mu-settings-row">
          <span className="mu-settings-label" id="mu-set-ctrl-lbl">
            {t(locale, "music.letVisitorsControl")}
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={settings.allowVisitorControl}
            aria-labelledby="mu-set-ctrl-lbl"
            data-testid="music-setting-allow-visitors"
            className={settings.allowVisitorControl ? "mu-switch mu-switch--on" : "mu-switch"}
            onClick={() => onUpdateSettings({ allowVisitorControl: !settings.allowVisitorControl })}
          >
            <span className="mu-switch-knob" aria-hidden="true" />
          </button>
        </div>

        {/* First song (select, default First in the list) */}
        <div className="mu-settings-row mu-settings-row--stacked">
          <label className="mu-settings-label" htmlFor="mu-set-first-song">
            {t(locale, "music.firstSong")}
          </label>
          <select
            id="mu-set-first-song"
            className="mu-select"
            data-testid="music-setting-first-song"
            value={settings.firstSongId ?? ""}
            onChange={(e) =>
              onUpdateSettings({ firstSongId: e.target.value ? e.target.value : null })
            }
          >
            <option value="">{t(locale, "music.firstInList")}</option>
            {songs.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>
        </div>

        {/* Starting volume for visitors (slider 0..100, default 60) */}
        <div className="mu-settings-row mu-settings-row--stacked">
          <div className="mu-settings-label-row">
            <span className="mu-settings-label" id="mu-set-vol-lbl">
              {t(locale, "music.visitorStartVolume")}
            </span>
            <span className="mu-settings-value" dir="ltr">
              {settings.defaultVisitorVolume}%
            </span>
          </div>
          <div
            ref={sliderRef}
            role="slider"
            tabIndex={0}
            aria-labelledby="mu-set-vol-lbl"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={settings.defaultVisitorVolume}
            data-testid="music-setting-visitor-volume"
            className={draggingVol ? "mu-slider-hit mu-slider-hit--dragging" : "mu-slider-hit"}
            dir="ltr"
            onPointerDown={(e) => {
              e.stopPropagation();
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                // Ignore
              }
              setDraggingVol(true);
              setVolumeFromPointer(e.clientX);
            }}
            onPointerMove={(e) => {
              if (!draggingVol) return;
              setVolumeFromPointer(e.clientX);
            }}
            onPointerUp={(e) => {
              if (!draggingVol) return;
              setVolumeFromPointer(e.clientX);
              setDraggingVol(false);
            }}
            onPointerCancel={() => setDraggingVol(false)}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight" || e.key === "ArrowUp") {
                e.preventDefault();
                onUpdateSettings({
                  defaultVisitorVolume: Math.min(100, settings.defaultVisitorVolume + 5),
                });
              } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
                e.preventDefault();
                onUpdateSettings({
                  defaultVisitorVolume: Math.max(0, settings.defaultVisitorVolume - 5),
                });
              }
            }}
          >
            <div className="mu-slider-track">
              <div
                className="mu-slider-fill"
                style={{ width: `${settings.defaultVisitorVolume}%` }}
              />
              <div
                className="mu-slider-thumb"
                style={{ left: `${settings.defaultVisitorVolume}%` }}
              />
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
