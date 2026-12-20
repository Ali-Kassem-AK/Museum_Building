import { useEffect, useMemo, useState } from "react";
import {
  GUESTBOOK_MAX_TEXT_LENGTH,
  detectTextDirection,
  type GuestbookEntry,
  type Locale,
} from "@our-museum/shared";
import { t } from "@our-museum/ui";

const GUESTBOOK_COLORS = [
  "#D65078",
  "#C48A28",
  "#6B4E9B",
  "#2F855A",
  "#2B6CB0",
  "#C05621",
] as const;

const MODAL_PAGE_SIZE = 12;

export interface GuestbookModalProps {
  locale: Locale;
  entries: readonly GuestbookEntry[];
  allowGuestbook: boolean;
  viewerRole: "host" | "guest" | "preview";
  canSubmit: boolean;
  submitting: boolean;
  deletingId: string | null;
  errorMessage: string | null;
  onClose: () => void;
  onSubmitEntry: (text: string, color: string) => Promise<boolean>;
  onDeleteEntry?: (entryId: string) => Promise<void>;
  onToggleAllowGuestbook?: (allow: boolean) => Promise<void>;
  wallPage: number;
  onChangeWallPage: (page: number) => void;
}

/**
 * Accessible companion modal for the 3D Guestbook Wall.
 * - Renders ALL persisted entries safely as text (never HTML/script execution).
 * - Supports bilingual EN + AR RTL, pagination for up to 1,000 entries, live submission,
 *   and owner-only moderation deletion + guestbook enable/disable toggle.
 */
export function GuestbookModal({
  locale,
  entries,
  allowGuestbook,
  viewerRole,
  canSubmit,
  submitting,
  deletingId,
  errorMessage,
  onClose,
  onSubmitEntry,
  onDeleteEntry,
  onToggleAllowGuestbook,
  wallPage,
  onChangeWallPage,
}: GuestbookModalProps) {
  const [text, setText] = useState("");
  const [color, setColor] = useState<string>(GUESTBOOK_COLORS[0]);
  const [page, setPage] = useState(0);
  const [togglingAllow, setTogglingAllow] = useState(false);

  // Close on Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const sortedNewestFirst = useMemo(() => [...entries].reverse(), [entries]);
  const totalPages = Math.max(1, Math.ceil(sortedNewestFirst.length / MODAL_PAGE_SIZE));
  const safePage = Math.max(0, Math.min(totalPages - 1, page));
  const pageEntries = useMemo(
    () =>
      sortedNewestFirst.slice(
        safePage * MODAL_PAGE_SIZE,
        (safePage + 1) * MODAL_PAGE_SIZE,
      ),
    [sortedNewestFirst, safePage],
  );

  const wallTotalPages = Math.max(1, Math.ceil(entries.length / 6));
  const trimmedLen = text.trim().length;
  const isOverLimit = trimmedLen > GUESTBOOK_MAX_TEXT_LENGTH;
  const showWriteForm =
    canSubmit && (viewerRole === "host" || (viewerRole === "guest" && allowGuestbook));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = text.trim();
    if (!cleaned || cleaned.length > GUESTBOOK_MAX_TEXT_LENGTH || submitting) return;
    const ok = await onSubmitEntry(cleaned, color);
    if (ok) {
      setText("");
      setPage(0);
      onChangeWallPage(0);
    }
  };

  const handleToggleAllow = async () => {
    if (!onToggleAllowGuestbook || togglingAllow) return;
    setTogglingAllow(true);
    try {
      await onToggleAllowGuestbook(!allowGuestbook);
    } finally {
      setTogglingAllow(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t(locale, "guestbook.title")}
      data-testid="guestbook-modal"
      dir={locale === "ar" ? "rtl" : "ltr"}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5"
      style={{ background: "rgba(32, 18, 28, 0.58)", backdropFilter: "blur(6px)" }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl max-h-[88dvh] rounded-3xl flex flex-col overflow-hidden"
        style={{
          background: "var(--om-surface)",
          border: "1px solid var(--om-border-soft)",
          boxShadow: "0 20px 50px rgba(42, 20, 34, 0.32)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="px-5 py-4 flex items-center justify-between gap-3 border-b"
          style={{ borderColor: "var(--om-border-soft)", background: "var(--om-surface-soft)" }}
        >
          <div className="flex flex-col gap-0.5 min-w-0">
            <h2 className="m-0 text-base sm:text-lg font-bold" style={{ color: "var(--om-ink)" }}>
              ✍️ {t(locale, "guestbook.title")}
            </h2>
            <span className="text-xs" style={{ color: "var(--om-ink-muted)" }}>
              {t(locale, "guestbook.count", { count: entries.length })}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {viewerRole === "host" && onToggleAllowGuestbook && (
              <button
                type="button"
                data-testid="guestbook-toggle-allow-btn"
                disabled={togglingAllow}
                onClick={() => void handleToggleAllow()}
                className="min-h-[44px] rounded-full px-3 text-xs font-bold border"
                style={{
                  background: allowGuestbook ? "var(--om-mint-soft)" : "#fff1f2",
                  borderColor: allowGuestbook ? "#86efac" : "#fda4af",
                  color: allowGuestbook ? "var(--om-mint-text)" : "#9f1239",
                }}
              >
                {allowGuestbook
                  ? t(locale, "guestbook.guestWritingOn")
                  : t(locale, "guestbook.guestWritingOff")}
              </button>
            )}
            <button
              type="button"
              data-testid="guestbook-close-btn"
              onClick={onClose}
              aria-label={t(locale, "guestbook.close")}
              className="min-h-[44px] min-w-[44px] rounded-full text-sm font-bold border"
              style={{
                background: "#ffffff",
                borderColor: "var(--om-border-soft)",
                color: "var(--om-ink)",
              }}
            >
              ✕
            </button>
          </div>
        </div>

        {/* Write Form */}
        <div className="px-5 py-3.5 border-b" style={{ borderColor: "var(--om-border-soft)" }}>
          {showWriteForm ? (
            <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-2.5">
              <label
                htmlFor="guestbook-note-input"
                className="text-xs font-bold"
                style={{ color: "var(--om-ink)" }}
              >
                {t(locale, "guestbook.writePrompt")}
              </label>
              <textarea
                id="guestbook-note-input"
                data-testid="guestbook-input"
                rows={3}
                dir="auto"
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={t(locale, "guestbook.placeholder")}
                maxLength={GUESTBOOK_MAX_TEXT_LENGTH + 20}
                className="w-full rounded-2xl p-3 text-sm border resize-none focus:outline-none"
                style={{
                  background: "#ffffff",
                  borderColor: isOverLimit ? "#e11d48" : "var(--om-border-soft)",
                  color: "var(--om-ink)",
                }}
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5" role="radiogroup" aria-label={t(locale, "guestbook.noteColor")}>
                  {GUESTBOOK_COLORS.map((swatch) => (
                    <button
                      key={swatch}
                      type="button"
                      onClick={() => setColor(swatch)}
                      aria-label={swatch}
                      aria-checked={color === swatch}
                      role="radio"
                      className="w-7 h-7 rounded-full border-2 transition-transform"
                      style={{
                        background: swatch,
                        borderColor: color === swatch ? "#2c1b24" : "#ffffff",
                        transform: color === swatch ? "scale(1.12)" : "scale(1)",
                      }}
                    />
                  ))}
                  <span
                    className="text-[11px] font-semibold ms-2"
                    style={{ color: isOverLimit ? "#be123c" : "var(--om-ink-muted)" }}
                  >
                    {trimmedLen}/{GUESTBOOK_MAX_TEXT_LENGTH}
                  </span>
                </div>
                <button
                  type="submit"
                  data-testid="guestbook-submit-btn"
                  disabled={submitting || trimmedLen === 0 || isOverLimit}
                  className="min-h-[44px] rounded-full px-5 text-sm font-bold text-white disabled:opacity-45"
                  style={{ background: "var(--om-primary-deep)" }}
                >
                  {submitting ? t(locale, "guestbook.sending") : t(locale, "guestbook.submit")}
                </button>
              </div>
            </form>
          ) : (
            <p
              data-testid="guestbook-disabled-notice"
              className="m-0 text-xs sm:text-sm font-semibold py-1"
              style={{ color: "var(--om-ink-muted)" }}
            >
              {viewerRole === "preview"
                ? t(locale, "guestbook.previewOnlyNotice")
                : t(locale, "guestbook.disabledNotice")}
            </p>
          )}

          {errorMessage && (
            <div
              role="alert"
              data-testid="guestbook-error"
              className="mt-2 rounded-2xl px-3.5 py-2 text-xs font-bold"
              style={{ background: "#fff1f2", color: "#9f1239", border: "1px solid #fda4af" }}
            >
              {errorMessage}
            </div>
          )}
        </div>

        {/* Entries List */}
        <div
          data-testid="guestbook-entries-list"
          className="flex-1 overflow-y-auto px-5 py-4 flex flex-col gap-2.5"
        >
          {pageEntries.length === 0 ? (
            <div
              className="rounded-2xl p-6 text-center text-sm"
              style={{ background: "var(--om-surface-soft)", color: "var(--om-ink-muted)" }}
            >
              {t(locale, "guestbook.empty")}
            </div>
          ) : (
            pageEntries.map((entry) => {
              const entryDir = detectTextDirection(entry.text);
              const isHost = entry.authorRole === "host";
              const accent = entry.color || (isHost ? "#C48A28" : "#D65078");
              return (
                <article
                  key={entry.id}
                  data-testid={`guestbook-entry-${entry.id}`}
                  className="rounded-2xl p-3.5 border flex flex-col gap-1.5"
                  style={{
                    background: isHost ? "#FFF8EB" : "#FFF3F7",
                    borderColor: `${accent}55`,
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="rounded-full px-2.5 py-0.5 text-[11px] font-bold text-white"
                      style={{ background: accent }}
                    >
                      {isHost ? t(locale, "guestbook.roleHost") : t(locale, "guestbook.roleGuest")}
                    </span>
                    <div className="flex items-center gap-2">
                      <time className="text-[11px]" style={{ color: "var(--om-ink-muted)" }}>
                        {new Date(entry.createdAt).toLocaleString(
                          locale === "ar" ? "ar-EG" : "en-US",
                          { dateStyle: "short", timeStyle: "short" },
                        )}
                      </time>
                      {viewerRole === "host" && onDeleteEntry && (
                        <button
                          type="button"
                          data-testid={`guestbook-delete-${entry.id}`}
                          disabled={deletingId === entry.id}
                          onClick={() => void onDeleteEntry(entry.id)}
                          className="min-h-[34px] rounded-full px-2.5 text-[11px] font-bold border"
                          style={{
                            background: "#ffffff",
                            borderColor: "#fda4af",
                            color: "#be123c",
                          }}
                        >
                          {deletingId === entry.id ? "…" : t(locale, "guestbook.delete")}
                        </button>
                      )}
                    </div>
                  </div>
                  <p
                    dir={entryDir}
                    className="m-0 text-sm leading-relaxed whitespace-pre-wrap break-words"
                    style={{
                      color: "var(--om-ink)",
                      textAlign: entryDir === "rtl" ? "right" : "left",
                    }}
                  >
                    {entry.text}
                  </p>
                </article>
              );
            })
          )}
        </div>

        {/* Pagination Footer (Modal + 3D Wall Page Sync) */}
        {(totalPages > 1 || wallTotalPages > 1) && (
          <div
            className="px-5 py-3 border-t flex flex-wrap items-center justify-between gap-2 text-xs"
            style={{ borderColor: "var(--om-border-soft)", background: "var(--om-surface-soft)" }}
          >
            {totalPages > 1 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safePage <= 0}
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                  className="min-h-[40px] rounded-full px-3 font-bold border disabled:opacity-40"
                  style={{ background: "#ffffff", borderColor: "var(--om-border-soft)" }}
                >
                  {t(locale, "guestbook.prevPage")}
                </button>
                <span className="font-semibold" style={{ color: "var(--om-ink)" }}>
                  {safePage + 1} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages - 1}
                  onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                  className="min-h-[40px] rounded-full px-3 font-bold border disabled:opacity-40"
                  style={{ background: "#ffffff", borderColor: "var(--om-border-soft)" }}
                >
                  {t(locale, "guestbook.nextPage")}
                </button>
              </div>
            )}

            {wallTotalPages > 1 && (
              <div className="flex items-center gap-2">
                <span style={{ color: "var(--om-ink-muted)" }}>
                  {t(locale, "guestbook.wallPage", {
                    current: wallPage + 1,
                    total: wallTotalPages,
                  })}
                </span>
                <button
                  type="button"
                  disabled={wallPage <= 0}
                  onClick={() => onChangeWallPage(Math.max(0, wallPage - 1))}
                  className="min-h-[38px] rounded-full px-2.5 font-bold border disabled:opacity-40"
                  style={{ background: "#ffffff", borderColor: "var(--om-border-soft)" }}
                >
                  ‹
                </button>
                <button
                  type="button"
                  disabled={wallPage >= wallTotalPages - 1}
                  onClick={() => onChangeWallPage(Math.min(wallTotalPages - 1, wallPage + 1))}
                  className="min-h-[38px] rounded-full px-2.5 font-bold border disabled:opacity-40"
                  style={{ background: "#ffffff", borderColor: "var(--om-border-soft)" }}
                >
                  ›
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
