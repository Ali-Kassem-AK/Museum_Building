import { Component, type ErrorInfo, type ReactNode } from "react";
import { t } from "@our-museum/ui";
import { isChunkLoadError, triggerGuardedChunkReload } from "../lib/lazyWithRetry.js";
import { useAppStore } from "../store.js";

interface AppErrorBoundaryProps {
  children: ReactNode;
  /** When this key changes (e.g. route navigation), the boundary clears its error state. */
  resetKey?: string;
}

interface AppErrorBoundaryState {
  hasError: boolean;
  reloadingForChunk: boolean;
}

/**
 * Top-level & route-level React ErrorBoundary guaranteeing no uncaught runtime
 * or lazy-chunk error can ever unmount the app into a blank screen.
 * Uses the exact Section 8.8 ServerErrorPage styling and copy.
 */
export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  override state: AppErrorBoundaryState = {
    hasError: false,
    reloadingForChunk: false,
  };

  static getDerivedStateFromError(): AppErrorBoundaryState {
    return { hasError: true, reloadingForChunk: false };
  }

  override componentDidCatch(error: Error, _info: ErrorInfo): void {
    if (isChunkLoadError(error) && triggerGuardedChunkReload()) {
      this.setState({ hasError: true, reloadingForChunk: true });
    }
  }

  override componentDidUpdate(prevProps: AppErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, reloadingForChunk: false });
    }
  }

  override render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const locale = useAppStore.getState().locale;

    if (this.state.reloadingForChunk) {
      return (
        <div className="gal-page om-route-fallback" data-testid="chunk-reloading-state">
          <p className="gal-small-muted">{t(locale, "status.waking")}</p>
        </div>
      );
    }

    return (
      <div className="gal-page" data-testid="app-error-boundary">
        <div className="gal-narrow-wrap">
          <h1 tabIndex={-1} className="gal-title-page gal-focusable-h1">
            {t(locale, "errors.serverErrorTitle")}
          </h1>
          <div className="gal-mt-24">
            <button
              type="button"
              className="gal-btn gal-btn--secondary"
              onClick={() => window.location.reload()}
              data-testid="app-error-boundary-retry-btn"
            >
              {t(locale, "errors.tryAgain")}
            </button>
          </div>
        </div>
      </div>
    );
  }
}
