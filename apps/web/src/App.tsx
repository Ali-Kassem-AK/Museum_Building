import { Suspense, lazy, useEffect, useRef, useState } from "react";
import {
  InlineAlert,
  ProgressBar,
  SegmentedControl,
  ToastProvider,
  applyLocaleToDocument,
  t,
  useLowEndMode,
  useToast,
  useVisualViewport,
} from "@our-museum/ui";
import { LandingView } from "./landing/LandingView.js";
import { useAppStore, type ViewMode } from "./store.js";
import "./shell.css";

// Strict route-level code splitting: Landing never loads Three.js, Creator, Guest, or debug routes
const CreatorWizard = lazy(() =>
  import("./creator/components/CreatorWizard.js").then((m) => ({ default: m.CreatorWizard })),
);
const GuestVisitView = lazy(() =>
  import("./guest/GuestVisitView.js").then((m) => ({ default: m.GuestVisitView })),
);
const WalkDemo = lazy(() =>
  import("./walk/WalkDemo.js").then((m) => ({ default: m.WalkDemo })),
);
const SpikeA = lazy(() =>
  import("./spikes/SpikeA.js").then((m) => ({ default: m.SpikeA })),
);
const SpikeB = lazy(() =>
  import("./spikes/SpikeB.js").then((m) => ({ default: m.SpikeB })),
);
const UiGalleryView = lazy(() =>
  import("./debug/UiGalleryView.js").then((m) => ({ default: m.UiGalleryView })),
);
const LayoutDebugView = import.meta.env.DEV
  ? lazy(() => import("./debug/LayoutDebugView.js").then((m) => ({ default: m.LayoutDebugView })))
  : null;

function RouteLoadingFallback({ label }: { label: string }) {
  return (
    <div className="om-route-fallback">
      <p className="om-small">{label}</p>
      <div className="om-route-fallback-bar">
        <ProgressBar label={label} />
      </div>
    </div>
  );
}

function getTitleForView(view: ViewMode, locale: "en" | "ar"): string {
  switch (view) {
    case "create":
      return t(locale, "shell.pageTitleCreate");
    case "visit":
      return t(locale, "shell.pageTitleVisit");
    case "walk":
      return t(locale, "shell.pageTitleWalk");
    default:
      return t(locale, "app.name");
  }
}

function AppShell() {
  const locale = useAppStore((s) => s.locale);
  const view = useAppStore((s) => s.view);
  const setLocale = useAppStore((s) => s.setLocale);
  const setView = useAppStore((s) => s.setView);
  const syncViewFromHash = useAppStore((s) => s.syncViewFromHash);

  const { isLowEnd } = useLowEndMode();
  useVisualViewport();
  const { showToast } = useToast();

  const [isOffline, setIsOffline] = useState(
    () => typeof navigator !== "undefined" && navigator.onLine === false,
  );
  const [routeAnnouncement, setRouteAnnouncement] = useState("");
  const prevViewRef = useRef<ViewMode>(view);

  useEffect(() => {
    applyLocaleToDocument(locale);
  }, [locale]);

  useEffect(() => {
    const onHash = () => {
      const next = () => syncViewFromHash(window.location.hash);
      const docWithVt = document as Document & {
        startViewTransition?: (cb: () => void) => { ready?: Promise<unknown>; finished?: Promise<unknown> };
      };
      if (!isLowEnd && typeof docWithVt.startViewTransition === "function") {
        try {
          const vt = docWithVt.startViewTransition(next);
          vt?.ready?.catch(() => {});
          vt?.finished?.catch(() => {});
        } catch {
          next();
        }
      } else {
        next();
      }
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [syncViewFromHash, isLowEnd]);

  // Network lifecycle: offline top alert & reconnected toast (Section 2A.4 & Section 9)
  useEffect(() => {
    const onOffline = () => setIsOffline(true);
    const onOnline = () => {
      setIsOffline(false);
      showToast({ message: t(locale, "shell.reconnectedToast") });
    };
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
    };
  }, [locale, showToast]);

  // Dynamic page title, polite route announcement, scroll reset, and H1 focus on route transitions
  useEffect(() => {
    const title = getTitleForView(view, locale);
    document.title = title;

    if (prevViewRef.current !== view) {
      prevViewRef.current = view;
      setRouteAnnouncement(t(locale, "shell.routeAnnounced", { title }));
      if (view !== "walk") {
        window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
        window.requestAnimationFrame(() => {
          const h1 = document.querySelector<HTMLElement>("main h1");
          if (h1) {
            if (!h1.hasAttribute("tabindex")) h1.setAttribute("tabindex", "-1");
            h1.focus({ preventScroll: true });
          }
        });
      }
    }
  }, [view, locale]);

  const isImmersiveWalk = view === "walk";
  const isGalleryDebug = view === "ui-gallery";

  return (
    <div className={isImmersiveWalk ? "om-shell om-shell--immersive" : "om-shell"}>
      {!isImmersiveWalk && (
        <a href="#main-content" className="om-skip-link">
          {t(locale, "shell.skipToContent")}
        </a>
      )}

      <div className="om-sr-only" aria-live="polite" aria-atomic="true">
        {routeAnnouncement}
      </div>

      {!isImmersiveWalk && !isGalleryDebug && (
        <header className="om-topbar">
          <div className="om-topbar-inner">
            <button
              type="button"
              onClick={() => setView("home")}
              className="om-wordmark-btn"
              data-testid="topbar-wordmark"
            >
              <span className="om-wordmark">Our Museum</span>
            </button>

            <div className="om-topbar-end">
              <div id="om-topbar-context" className="om-topbar-context" />
              <SegmentedControl
                ariaLabel={t(locale, "shell.language")}
                value={locale}
                onChange={setLocale}
                options={[
                  { value: "en", label: "EN", testId: "lang-btn-en" },
                  { value: "ar", label: "العربية", testId: "lang-btn-ar" },
                ]}
              />
            </div>
          </div>
        </header>
      )}

      {!isImmersiveWalk && isOffline && (
        <div className="om-offline-bar">
          <InlineAlert tone="warning" testId="global-offline-alert">
            {t(locale, "shell.offlineAlert")}
          </InlineAlert>
        </div>
      )}

      <main
        id="main-content"
        className={isImmersiveWalk ? "om-main om-main--immersive" : "om-main om-route-fade"}
      >
        {view === "home" && <LandingView />}
        {view === "create" && (
          <Suspense fallback={<RouteLoadingFallback label={t(locale, "status.waking")} />}>
            <CreatorWizard />
          </Suspense>
        )}
        {view === "visit" && (
          <Suspense fallback={<RouteLoadingFallback label={t(locale, "guest.wakingTitle")} />}>
            <GuestVisitView />
          </Suspense>
        )}
        {view === "walk" && (
          <Suspense fallback={<RouteLoadingFallback label={t(locale, "status.waking")} />}>
            <WalkDemo />
          </Suspense>
        )}
        {view === "spike-a" && (
          <Suspense fallback={<RouteLoadingFallback label={t(locale, "status.waking")} />}>
            <SpikeA />
          </Suspense>
        )}
        {view === "spike-b" && (
          <Suspense fallback={<RouteLoadingFallback label={t(locale, "status.waking")} />}>
            <SpikeB />
          </Suspense>
        )}
        {view === "ui-gallery" && (
          <Suspense fallback={<RouteLoadingFallback label={t(locale, "status.waking")} />}>
            <UiGalleryView />
          </Suspense>
        )}
        {import.meta.env.DEV && view === "layout-debug" && LayoutDebugView && (
          <Suspense fallback={<RouteLoadingFallback label="Loading layout debugger" />}>
            <LayoutDebugView />
          </Suspense>
        )}
      </main>
    </div>
  );
}

export function App() {
  return (
    <ToastProvider>
      <AppShell />
    </ToastProvider>
  );
}
