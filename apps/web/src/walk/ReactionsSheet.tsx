import { memo, useEffect } from "react";
import { X } from "lucide-react";
import type {
  HoldHandsStatus,
  Locale,
  MuseumEmoteId,
} from "@our-museum/shared";
import { t } from "@our-museum/ui";

export type HoldHandsDisableReason = "no_partner" | "move_closer" | "wall_blocked" | null;

export interface ReactionsSheetProps {
  open: boolean;
  onClose: () => void;
  locale: Locale;
  activeEmote: MuseumEmoteId | null;
  holdStatus: HoldHandsStatus;
  holdDisabledReason: HoldHandsDisableReason;
  onTriggerEmote: (emoteId: MuseumEmoteId) => void;
  onTriggerHoldHands: () => void;
}

/**
 * Custom 24px line icons in Lucide style (1.5px stroke, rounded caps/joins) per Section 8.3.
 */
function ReactionIcon({ kind }: { kind: MuseumEmoteId | "hold_hands" }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {kind === "wave" && (
        <>
          <path d="M18 11V6a2 2 0 0 0-4 0v4" />
          <path d="M14 10V4a2 2 0 0 0-4 0v6" />
          <path d="M10 10V6a2 2 0 0 0-4 0v8a6 6 0 0 0 12 0v-3a2 2 0 0 0-4 0" />
          <path d="M4 5.5A4.5 4.5 0 0 1 6.5 3" />
        </>
      )}
      {kind === "heart" && (
        <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
      )}
      {kind === "happy" && (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M8.5 14.5c1 1.4 2.2 2 3.5 2s2.5-.6 3.5-2" />
          <path d="M9 9.5h.01M15 9.5h.01" strokeWidth="2.2" />
        </>
      )}
      {kind === "dance" && (
        <>
          <path d="M9 18V5l12-2v13" />
          <circle cx="6" cy="18" r="3" />
          <circle cx="18" cy="16" r="3" />
        </>
      )}
      {kind === "sit" && (
        <>
          <path d="M6 5v9h12" />
          <path d="M6 14v5M18 14v5" />
          <path d="M4 11h16" />
        </>
      )}
      {kind === "hold_hands" && (
        <>
          <path d="M3 12h4.5l2.5 2.5a2 2 0 0 0 2.8 0L16 11.3" />
          <path d="M21 12h-4.5L14 9.5a2 2 0 0 0-2.8 0L9.5 11.2" />
          <path d="M8 15.5l2 2a2 2 0 0 0 2.8 0l3.2-3.2" />
        </>
      )}
    </svg>
  );
}

const EMOTE_TILES: ReadonlyArray<{
  id: MuseumEmoteId;
  labelKey: "emote.wave" | "emote.heart" | "emote.happy" | "emote.dance" | "emote.sit";
  shortcut: string;
}> = [
  { id: "wave", labelKey: "emote.wave", shortcut: "1" },
  { id: "heart", labelKey: "emote.heart", shortcut: "2" },
  { id: "happy", labelKey: "emote.happy", shortcut: "3" },
  { id: "dance", labelKey: "emote.dance", shortcut: "4" },
  { id: "sit", labelKey: "emote.sit", shortcut: "5" },
];

/**
 * Compact Reactions Bottom Sheet (Section 8.3):
 * Max 40% height, 3x2 grid of 72px tiles with custom 24px line icons,
 * disabled Hold hands explains why ("Move closer"), active tile uses accent-soft,
 * closes immediately after choosing.
 */
export const ReactionsSheet = memo(function ReactionsSheet({
  open,
  onClose,
  locale,
  activeEmote,
  holdStatus,
  holdDisabledReason,
  onTriggerEmote,
  onTriggerHoldHands,
}: ReactionsSheetProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const isHoldActive = holdStatus === "holding" || holdStatus === "requesting";
  const holdDisabled = !isHoldActive && holdDisabledReason !== null;
  const holdDisabledText =
    holdDisabledReason === "move_closer"
      ? t(locale, "emote.moveCloser")
      : holdDisabledReason === "wall_blocked"
        ? t(locale, "emote.holdClearView")
        : holdDisabledReason === "no_partner"
          ? t(locale, "emote.holdNeedPartner")
          : null;

  return (
    <div
      className="om-reactions-sheet-backdrop"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-label={t(locale, "emote.sheetTitle")}
        data-testid="reactions-sheet"
        dir={locale === "ar" ? "rtl" : "ltr"}
        className="om-reactions-sheet"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <header className="om-reactions-sheet-head">
          <h2 className="om-h3 om-reactions-sheet-title">{t(locale, "emote.sheetTitle")}</h2>
          <button
            type="button"
            className="om-reactions-sheet-close"
            aria-label={t(locale, "avatar.close")}
            onClick={onClose}
          >
            <X size={18} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </header>

        <div className="om-reactions-sheet-grid">
          {EMOTE_TILES.map((tile) => {
            const active = activeEmote === tile.id;
            return (
              <button
                key={tile.id}
                type="button"
                aria-pressed={active}
                data-testid={`reaction-tile-${tile.id}`}
                className={`om-reactions-sheet-tile${active ? " is-active" : ""}`}
                onClick={() => {
                  onTriggerEmote(tile.id);
                  onClose();
                }}
              >
                <ReactionIcon kind={tile.id} />
                <span className="om-reactions-sheet-label">{t(locale, tile.labelKey)}</span>
              </button>
            );
          })}

          <button
            type="button"
            disabled={holdDisabled}
            aria-pressed={isHoldActive}
            data-testid="reaction-tile-hold-hands"
            className={`om-reactions-sheet-tile${isHoldActive ? " is-active" : ""}`}
            onClick={() => {
              onTriggerHoldHands();
              onClose();
            }}
          >
            <ReactionIcon kind="hold_hands" />
            <span className="om-reactions-sheet-label">{t(locale, "emote.holdHands")}</span>
            {holdDisabled && holdDisabledText && (
              <span className="om-reactions-sheet-reason" data-testid="hold-disabled-reason">
                {holdDisabledText}
              </span>
            )}
          </button>
        </div>
      </section>
    </div>
  );
});
