import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Trash2, X } from "lucide-react";
import {
  GUESTBOOK_MAX_TEXT_LENGTH,
  detectTextDirection,
  type GuestbookEntry,
  type Locale,
} from "@our-museum/shared";
import {
  Button,
  IconButton,
  InlineAlert,
  Switch,
  TextArea,
  formatNumber,
  t,
  useFocusTrap,
} from "@our-museum/ui";

const DEFAULT_NOTE_COLOR = "#8E2F2F";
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
 * Quiet-gallery Guestbook companion (Section 8.4, R-168, R-243):
 * - Desktop: centered 520px dialog; Mobile: full-height bottom sheet.
 * - Hairline-separated list (no colored cards inside cards), preserves user emoji safely without HTML execution.
 * - Owner moderation Switch + Delete button + modal/3D wall pagination preserved.
 * - Write form pinned at bottom (`Add to the guestbook`).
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
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [text, setText] = useState("");
  const [page, setPage] = useState(0);
  const [togglingAllow, setTogglingAllow] = useState(false);

  useFocusTrap({
    open: true,
    containerRef: panelRef,
    initialFocusRef: panelRef,
    onClose,
    lockScroll: false,
  });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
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
    const ok = await onSubmitEntry(cleaned, DEFAULT_NOTE_COLOR);
    if (ok) {
      setText("");
      setPage(0);
      onChangeWallPage(0);
    }
  };

  const handleToggleAllow = async (next: boolean) => {
    if (!onToggleAllowGuestbook || togglingAllow) return;
    setTogglingAllow(true);
    try {
      await onToggleAllowGuestbook(next);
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
      className="om-gb-backdrop"
      onPointerDown={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className="om-gb-panel"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="om-gb-header">
          <div className="om-gb-head-meta">
            <h2 className="om-h2">{t(locale, "guestbook.title")}</h2>
            <p className="om-caption om-gb-count">
              {t(locale, "guestbook.count", { count: formatNumber(locale, entries.length) })}
            </p>
          </div>
          <IconButton
            icon={<X size={20} strokeWidth={1.5} />}
            label={t(locale, "guestbook.close")}
            data-testid="guestbook-close-btn"
            onClick={onClose}
          />
        </div>

        {viewerRole === "host" && onToggleAllowGuestbook && (
          <div className="om-gb-moderation">
            <Switch
              checked={allowGuestbook}
              disabled={togglingAllow}
              onChange={(next) => void handleToggleAllow(next)}
              label={
                allowGuestbook
                  ? t(locale, "guestbook.guestWritingOn")
                  : t(locale, "guestbook.guestWritingOff")
              }
              testId="guestbook-toggle-allow-btn"
            />
          </div>
        )}

        {/* Hairline-separated entries list */}
        <div data-testid="guestbook-entries-list" className="om-gb-list">
          {pageEntries.length === 0 ? (
            <p className="om-small om-gb-empty">{t(locale, "guestbook.empty")}</p>
          ) : (
            pageEntries.map((entry) => {
              const entryDir = detectTextDirection(entry.text);
              const isHost = entry.authorRole === "host";
              return (
                <article
                  key={entry.id}
                  data-testid={`guestbook-entry-${entry.id}`}
                  className="om-gb-entry"
                >
                  <div className="om-gb-entry-head">
                    <span className="om-gb-entry-author">
                      {isHost ? t(locale, "guestbook.roleHost") : t(locale, "guestbook.roleGuest")}
                    </span>
                    <div className="om-gb-entry-meta">
                      <time className="om-caption om-gb-entry-date">
                        {new Date(entry.createdAt).toLocaleString(
                          locale === "ar" ? "ar-EG-u-nu-latn" : "en-US",
                          { dateStyle: "short", timeStyle: "short" },
                        )}
                      </time>
                      {viewerRole === "host" && onDeleteEntry && (
                        <Button
                          variant="ghost"
                          size="md"
                          data-testid={`guestbook-delete-${entry.id}`}
                          disabled={deletingId === entry.id}
                          leadingIcon={<Trash2 size={14} strokeWidth={1.5} />}
                          onClick={() => void onDeleteEntry(entry.id)}
                        >
                          {deletingId === entry.id ? "…" : t(locale, "guestbook.delete")}
                        </Button>
                      )}
                    </div>
                  </div>
                  <p dir={entryDir} className="om-small om-gb-entry-body">
                    {entry.text}
                  </p>
                </article>
              );
            })
          )}
        </div>

        {/* Modal & 3D Wall Pagination */}
        {(totalPages > 1 || wallTotalPages > 1) && (
          <div className="om-gb-pagination">
            {totalPages > 1 && (
              <div className="om-gb-page-group">
                <Button
                  variant="secondary"
                  size="md"
                  disabled={safePage <= 0}
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                >
                  {t(locale, "guestbook.prevPage")}
                </Button>
                <span className="om-caption om-tabular">
                  {formatNumber(locale, safePage + 1)} / {formatNumber(locale, totalPages)}
                </span>
                <Button
                  variant="secondary"
                  size="md"
                  disabled={safePage >= totalPages - 1}
                  onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                >
                  {t(locale, "guestbook.nextPage")}
                </Button>
              </div>
            )}

            {wallTotalPages > 1 && (
              <div className="om-gb-page-group">
                <span className="om-caption om-tabular">
                  {t(locale, "guestbook.wallPage", {
                    current: formatNumber(locale, wallPage + 1),
                    total: formatNumber(locale, wallTotalPages),
                  })}
                </span>
                <IconButton
                  icon={<ChevronLeft size={16} strokeWidth={1.5} className="om-icon-mirror" />}
                  label={t(locale, "guestbook.prevPage")}
                  disabled={wallPage <= 0}
                  onClick={() => onChangeWallPage(Math.max(0, wallPage - 1))}
                />
                <IconButton
                  icon={<ChevronRight size={16} strokeWidth={1.5} className="om-icon-mirror" />}
                  label={t(locale, "guestbook.nextPage")}
                  disabled={wallPage >= wallTotalPages - 1}
                  onClick={() => onChangeWallPage(Math.min(wallTotalPages - 1, wallPage + 1))}
                />
              </div>
            )}
          </div>
        )}

        {/* Pinned Bottom Write Form (Section 8.4, R-168) */}
        <div className="om-gb-form-wrap">
          {errorMessage && (
            <InlineAlert tone="danger" testId="guestbook-error">
              {errorMessage}
            </InlineAlert>
          )}

          {showWriteForm ? (
            <form onSubmit={(e) => void handleSubmit(e)} className="om-gb-form">
              <TextArea
                id="guestbook-note-input"
                data-testid="guestbook-input"
                label={t(locale, "guestbook.writePrompt")}
                placeholder={t(locale, "guestbook.placeholder")}
                dir="auto"
                value={text}
                onChange={(e) => setText(e.target.value)}
                maxLength={GUESTBOOK_MAX_TEXT_LENGTH}
                showCounter
                error={isOverLimit ? t(locale, "guestbook.errInvalid") : undefined}
              />
              <div className="om-gb-form-actions">
                <Button
                  type="submit"
                  variant="primary"
                  size="md"
                  loading={submitting}
                  disabled={submitting || trimmedLen === 0 || isOverLimit}
                  data-testid="guestbook-submit-btn"
                >
                  {submitting ? t(locale, "guestbook.sending") : t(locale, "guestbook.submit")}
                </Button>
              </div>
            </form>
          ) : (
            <p data-testid="guestbook-disabled-notice" className="om-small om-gb-count">
              {viewerRole === "preview"
                ? t(locale, "guestbook.previewOnlyNotice")
                : t(locale, "guestbook.disabledNotice")}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
