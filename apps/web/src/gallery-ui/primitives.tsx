import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
} from "react";
import { createPortal } from "react-dom";
import { Check, CircleAlert, Info, X } from "lucide-react";

/* ── Buttons (Section 6) ──────────────────────────────────────────────────── */

export type GalButtonVariant =
  | "primary"
  | "secondary"
  | "text"
  | "text-danger"
  | "danger"
  | "danger-secondary";

export interface GalButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: GalButtonVariant;
  fullWidth?: boolean;
  loading?: boolean;
  loadingLabel?: string;
  leadingIcon?: ReactNode;
}

export function GalButton({
  variant = "secondary",
  fullWidth = false,
  loading = false,
  loadingLabel,
  leadingIcon,
  disabled,
  className = "",
  children,
  type = "button",
  ...rest
}: GalButtonProps) {
  const classes = [
    "gal-btn",
    `gal-btn--${variant}`,
    fullWidth ? "gal-btn--full" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <button
      type={type}
      className={classes}
      disabled={Boolean(disabled || loading)}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? (
        <>
          <span className="gal-spinner" aria-hidden="true" />
          <span>{loadingLabel ?? children}</span>
        </>
      ) : (
        <>
          {leadingIcon}
          <span>{children}</span>
        </>
      )}
    </button>
  );
}

export interface GalIconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  bordered?: boolean;
  icon: ReactNode;
  buttonRef?: React.Ref<HTMLButtonElement>;
}

export function GalIconButton({
  label,
  bordered = false,
  icon,
  buttonRef,
  className = "",
  type = "button",
  ...rest
}: GalIconButtonProps) {
  return (
    <button
      ref={buttonRef}
      type={type}
      aria-label={label}
      title={label}
      className={["gal-icon-btn", bordered ? "gal-icon-btn--bordered" : "", className]
        .filter(Boolean)
        .join(" ")}
      {...rest}
    >
      {icon}
    </button>
  );
}

/* ── Avatar (Section 7) ───────────────────────────────────────────────────── */

export function GalAvatar({
  name,
  imageUrl,
}: {
  name: string;
  imageUrl?: string | null;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [imageUrl]);

  const initial = (name.trim().charAt(0) || "?").toUpperCase();

  return (
    <span className="gal-avatar" aria-hidden="true">
      {imageUrl && !imgFailed ? (
        <img
          src={imageUrl}
          alt=""
          className="gal-avatar-img"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
        />
      ) : (
        initial
      )}
    </span>
  );
}

/* ── Inputs & Native Select (Section 6) ───────────────────────────────────── */

export interface GalInputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  helpText?: string;
  error?: string | null;
  inputRef?: React.Ref<HTMLInputElement>;
}

export function GalInput({
  label,
  helpText,
  error,
  id: providedId,
  className = "",
  inputRef,
  ...rest
}: GalInputProps) {
  const autoId = useId();
  const id = providedId ?? autoId;
  const helpId = helpText ? `${id}-help` : undefined;
  const errId = error ? `${id}-err` : undefined;
  const describedBy = [errId, helpId].filter(Boolean).join(" ") || undefined;

  return (
    <div className="gal-field">
      <label htmlFor={id} className="gal-label">
        {label}
      </label>
      <input
        ref={inputRef}
        id={id}
        className={["gal-input", error ? "gal-input--error" : "", className].filter(Boolean).join(" ")}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        {...rest}
      />
      {error && (
        <p id={errId} className="gal-field-error" role="alert">
          <CircleAlert size={16} strokeWidth={1.5} className="gal-field-error-icon" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}
      {helpText && (
        <p id={helpId} className="gal-field-help">
          {helpText}
        </p>
      )}
    </div>
  );
}

export interface GalSelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
  helpText?: string;
  error?: string | null;
  options: Array<{ value: string; label: string }>;
}

export function GalSelect({
  label,
  helpText,
  error,
  options,
  id: providedId,
  className = "",
  ...rest
}: GalSelectProps) {
  const autoId = useId();
  const id = providedId ?? autoId;
  const helpId = helpText ? `${id}-help` : undefined;
  const errId = error ? `${id}-err` : undefined;
  const describedBy = [errId, helpId].filter(Boolean).join(" ") || undefined;

  return (
    <div className="gal-field">
      <label htmlFor={id} className="gal-label">
        {label}
      </label>
      <select
        id={id}
        className={["gal-select", error ? "gal-select--error" : "", className].filter(Boolean).join(" ")}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        {...rest}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
      {error && (
        <p id={errId} className="gal-field-error" role="alert">
          <CircleAlert size={16} strokeWidth={1.5} className="gal-field-error-icon" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}
      {helpText && (
        <p id={helpId} className="gal-field-help">
          {helpText}
        </p>
      )}
    </div>
  );
}

/* ── Notice (Section 6) ───────────────────────────────────────────────────── */

export function GalNotice({
  tone = "info",
  children,
  testId,
}: {
  tone?: "info" | "error";
  children: ReactNode;
  testId?: string;
}) {
  return (
    <div
      className={tone === "error" ? "gal-notice gal-notice--error" : "gal-notice"}
      role={tone === "error" ? "alert" : "status"}
      data-testid={testId}
    >
      {tone === "error" ? (
        <CircleAlert size={20} strokeWidth={1.5} className="gal-notice-icon" aria-hidden="true" />
      ) : (
        <Info size={20} strokeWidth={1.5} className="gal-notice-icon" aria-hidden="true" />
      )}
      <div className="gal-notice-body">{children}</div>
    </div>
  );
}

/* ── Menu (Section 6) ─────────────────────────────────────────────────────── */

export interface GalMenuItem {
  id: string;
  label: string;
  onSelect: () => void;
  danger?: boolean;
  active?: boolean;
  dividerBefore?: boolean;
  testId?: string;
}

export function GalMenu({
  trigger,
  header,
  items,
  menuLabel,
  testId,
}: {
  trigger: (props: {
    open: boolean;
    onClick: () => void;
    buttonRef: React.RefObject<HTMLButtonElement>;
    ariaProps: {
      "aria-haspopup": "menu";
      "aria-expanded": boolean;
      "aria-controls": string;
    };
  }) => ReactNode;
  header?: ReactNode;
  items: GalMenuItem[];
  menuLabel: string;
  testId?: string;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
        buttonRef.current?.focus();
      } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        const focusables = menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]');
        if (!focusables || focusables.length === 0) return;
        e.preventDefault();
        const currentIdx = Array.from(focusables).indexOf(document.activeElement as HTMLButtonElement);
        const delta = e.key === "ArrowDown" ? 1 : -1;
        const nextIdx =
          currentIdx < 0
            ? delta > 0
              ? 0
              : focusables.length - 1
            : (currentIdx + delta + focusables.length) % focusables.length;
        focusables[nextIdx]?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className="gal-menu-wrap">
      {trigger({
        open,
        onClick: () => setOpen((v) => !v),
        buttonRef,
        ariaProps: {
          "aria-haspopup": "menu",
          "aria-expanded": open,
          "aria-controls": menuId,
        },
      })}
      {open && (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label={menuLabel}
          className="gal-menu"
          data-testid={testId}
        >
          {header && (
            <>
              {header}
              <div className="gal-menu-divider" role="separator" />
            </>
          )}
          {items.map((item) => (
            <div key={item.id}>
              {(item.dividerBefore || item.danger) && (
                <div className="gal-menu-divider" role="separator" />
              )}
              <button
                type="button"
                role="menuitem"
                data-testid={item.testId}
                className={[
                  "gal-menu-item",
                  item.danger ? "gal-menu-item--danger" : "",
                  item.active ? "gal-menu-item--active" : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                onClick={() => {
                  setOpen(false);
                  item.onSelect();
                }}
              >
                <span>{item.label}</span>
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ── Dialog (Section 6 + Phone Addendum) ──────────────────────────────────── */

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface GalDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  closeLabel: string;
  /** When true, clicking the dimmed overlay does NOT close the dialog (Section 6). */
  hasTypedText?: boolean;
  children: ReactNode;
  footer?: ReactNode;
  testId?: string;
}

export function GalDialog({
  open,
  onClose,
  title,
  closeLabel,
  hasTypedText = false,
  children,
  footer,
  testId,
}: GalDialogProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    openerRef.current = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    window.requestAnimationFrame(() => {
      const dialog = dialogRef.current;
      if (!dialog) return;
      const firstInput = dialog.querySelector<HTMLElement>("input, select, textarea");
      const firstFocusable = firstInput ?? dialog.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
      firstFocusable?.focus();
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === "Tab") {
        const dialog = dialogRef.current;
        if (!dialog) return;
        const focusables = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
        if (focusables.length === 0) return;
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKeyDown);
      openerRef.current?.focus();
    };
  }, [open, onClose]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="gal-dialog-backdrop"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget && !hasTypedText) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="gal-dialog"
        data-testid={testId}
      >
        <div className="gal-dialog-head">
          <h2 id={titleId} className="gal-title-section">
            {title}
          </h2>
          <GalIconButton
            label={closeLabel}
            icon={<X size={20} strokeWidth={1.5} aria-hidden="true" />}
            onClick={onClose}
            data-testid={testId ? `${testId}-close` : undefined}
          />
        </div>
        <div className="gal-dialog-body">{children}</div>
        {footer && <div className="gal-dialog-foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

/* ── Toasts (Section 6) ───────────────────────────────────────────────────── */

export interface GalToastItem {
  id: string;
  tone: "success" | "error";
  message: string;
}

interface GalToastContextValue {
  showSuccess: (message: string) => void;
  showError: (message: string) => void;
}

const GalToastContext = createContext<GalToastContextValue>({
  showSuccess: () => {},
  showError: () => {},
});

export function useGalToast(): GalToastContextValue {
  return useContext(GalToastContext);
}

export function GalToastProvider({
  closeLabel,
  children,
}: {
  closeLabel: string;
  children: ReactNode;
}) {
  const [toasts, setToasts] = useState<GalToastItem[]>([]);
  const timersRef = useRef<Map<string, number>>(new Map());

  const dismiss = useCallback((id: string) => {
    const tId = timersRef.current.get(id);
    if (tId !== undefined) {
      window.clearTimeout(tId);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const push = useCallback(
    (tone: "success" | "error", message: string) => {
      const id = `gt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-2), { id, tone, message }]);
      if (tone === "success") {
        const timer = window.setTimeout(() => {
          dismiss(id);
        }, 4000);
        timersRef.current.set(id, timer);
      }
    },
    [dismiss],
  );

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const timer of timers.values()) {
        window.clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  const showSuccess = useCallback((msg: string) => push("success", msg), [push]);
  const showError = useCallback((msg: string) => push("error", msg), [push]);

  return (
    <GalToastContext.Provider value={{ showSuccess, showError }}>
      {children}
      <div className="gal-toast-region" aria-live="polite" aria-relevant="additions">
        {toasts.map((item) => (
          <div
            key={item.id}
            role={item.tone === "error" ? "alert" : "status"}
            aria-live={item.tone === "error" ? "assertive" : "polite"}
            className="gal-toast"
            data-testid={`gal-toast-${item.tone}`}
          >
            {item.tone === "success" ? (
              <Check size={20} strokeWidth={1.5} className="gal-toast-icon--success" aria-hidden="true" />
            ) : (
              <CircleAlert size={20} strokeWidth={1.5} className="gal-toast-icon--error" aria-hidden="true" />
            )}
            <span className="gal-toast-msg">{item.message}</span>
            {item.tone === "error" && (
              <GalIconButton
                label={closeLabel}
                icon={<X size={16} strokeWidth={1.5} aria-hidden="true" />}
                onClick={() => dismiss(item.id)}
              />
            )}
          </div>
        ))}
      </div>
    </GalToastContext.Provider>
  );
}
