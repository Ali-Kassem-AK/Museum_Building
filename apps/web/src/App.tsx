import { Suspense, useEffect, useRef, useState } from "react";
import {
  InlineAlert,
  ProgressBar,
  ToastProvider,
  applyLocaleToDocument,
  t,
  useLowEndMode,
  useToast,
  useVisualViewport,
} from "@our-museum/ui";
import {
  registerSessionExpiredNavigator,
  sanitizeReturnPath,
  useAuthStore,
} from "./auth/authStore.js";
import { AppErrorBoundary } from "./components/AppErrorBoundary.js";
import { AppHeader } from "./gallery-ui/AppHeader.js";
import { GalToastProvider } from "./gallery-ui/primitives.js";
import { LandingView } from "./landing/LandingView.js";
import { lazyWithRetry } from "./lib/lazyWithRetry.js";
import { FullscreenRestoreButton } from "./mobile/FullscreenRestoreButton.js";
import { MuseumLoadingScreen } from "./mobile/MuseumLoadingScreen.js";
import { useAppStore, type ViewMode } from "./store.js";
import "./shell.css";

// Strict route-level code splitting with automatic stale-chunk reload recovery
const SignInPage = lazyWithRetry(() =>
  import("./pages/SignInPage.js").then((m) => ({ default: m.SignInPage })),
);
const MuseumsDashboardPage = lazyWithRetry(() =>
  import("./pages/MuseumsDashboardPage.js").then((m) => ({ default: m.MuseumsDashboardPage })),
);
const SharedWithMePage = lazyWithRetry(() =>
  import("./pages/SharedWithMePage.js").then((m) => ({ default: m.SharedWithMePage })),
);
const AccountSettingsPage = lazyWithRetry(() =>
  import("./pages/AccountSettingsPage.js").then((m) => ({ default: m.AccountSettingsPage })),
);
const PrivacyPage = lazyWithRetry(() =>
  import("./pages/PrivacyPage.js").then((m) => ({ default: m.PrivacyPage })),
);
const AcceptInvitePage = lazyWithRetry(() =>
  import("./pages/AcceptInvitePage.js").then((m) => ({ default: m.AcceptInvitePage })),
);
const NotFoundPage = lazyWithRetry(() =>
  import("./pages/ErrorPages.js").then((m) => ({ default: m.NotFoundPage })),
);
const CreatorWizard = lazyWithRetry(() =>
  import("./creator/components/CreatorWizard.js").then((m) => ({ default: m.CreatorWizard })),
);
const GuestVisitView = lazyWithRetry(() =>
  import("./guest/GuestVisitView.js").then((m) => ({ default: m.GuestVisitView })),
);
const MuseumViewerPage = lazyWithRetry(() =>
  import("./pages/MuseumViewerPage.js").then((m) => ({ default: m.MuseumViewerPage })),
);
const WalkDemo = lazyWithRetry(() =>
  import("./walk/WalkDemo.js").then((m) => ({ default: m.WalkDemo })),
);
const SpikeA = import.meta.env.DEV
  ? lazyWithRetry(() => import("./spikes/SpikeA.js").then((m) => ({ default: m.SpikeA })))
  : null;
const UiGalleryView = import.meta.env.DEV
  ? lazyWithRetry(() => import("./debug/UiGalleryView.js").then((m) => ({ default: m.UiGalleryView })))
  : null;
const LayoutDebugView = import.meta.env.DEV
  ? lazyWithRetry(() => import("./debug/LayoutDebugView.js").then((m) => ({ default: m.LayoutDebugView })))
  : null;

function RouteLoadingFallback({ label, galleryTheme = false }: { label: string; galleryTheme?: boolean }) {
  return (
    <div className={galleryTheme ? "gal-page om-route-fallback" : "om-route-fallback"}>
      <p className={galleryTheme ? "gal-small-muted" : "om-small"}>{label}</p>
      <div className="om-route-fallback-bar">
        <ProgressBar label={label} />
      </div>
    </div>
  );
}

function getTitleForView(view: ViewMode, locale: "en" | "ar"): string {
  switch (view) {
    case "sign-in":
      return t(locale, "shell.pageTitleSignIn");
    case "museums":
      return t(locale, "shell.pageTitleMuseums");
    case "shared":
      return t(locale, "shell.pageTitleShared");
    case "settings":
      return t(locale, "shell.pageTitleSettings");
    case "privacy":
      return t(locale, "shell.pageTitlePrivacy");
    case "invite":
      return t(locale, "shell.pageTitleInvite");
    case "create":
      return t(locale, "shell.pageTitleCreate");
    case "museum-edit":
      return t(locale, "shell.pageTitleEdit");
    case "visit":
      return t(locale, "shell.pageTitleVisit");
    case "walk":
    case "museum-view":
      return t(locale, "shell.pageTitleWalk");
    case "not-found":
      return t(locale, "shell.pageTitleNotFound");
    default:
      return t(locale, "app.name");
  }
}

const PROTECTED_VIEWS = new Set<ViewMode>([
  "museums",
  "shared",
  "settings",
  "create",
  "museum-edit",
  "museum-view",
]);

function AppShell() {
  const locale = useAppStore((s) => s.locale);
  useAppStore((s) => s.localeLoadedVersion);
  const welcomeOpen = useAppStore((s) => s.welcomeOpen);
  const route = useAppStore((s) => s.route);
  const view = useAppStore((s) => s.view);
  const walkSession = useAppStore((s) => s.walkSession);
  const toggleLocale = useAppStore((s) => s.toggleLocale);
  const navigate = useAppStore((s) => s.navigate);
  const syncFromLocation = useAppStore((s) => s.syncFromLocation);

  const authInitialized = useAuthStore((s) => s.initialized);
  const user = useAuthStore((s) => s.user);
  const refreshSession = useAuthStore((s) => s.refreshSession);
  const signOut = useAuthStore((s) => s.signOut);

  useLowEndMode();
  const vvMetrics = useVisualViewport();
  const { showToast } = useToast();

  const shellRef = useRef<HTMLDivElement | null>(null);
  const [isOffline, setIsOffline] = useState(
    () => typeof navigator !== "undefined" && navigator.onLine === false,
  );
  const [routeAnnouncement, setRouteAnnouncement] = useState("");
  const prevViewRef = useRef<ViewMode>(view);

  useEffect(() => {
    const el = shellRef.current as (HTMLDivElement & { inert?: boolean }) | null;
    if (el) {
      el.inert = welcomeOpen;
    }
  }, [welcomeOpen]);

  // Keep focused form inputs visible above virtual keyboard on short/landscape viewports (Section 7)
  useEffect(() => {
    if (typeof window === "undefined") return;
    let timer: number | null = null;
    const ensureFocusedVisible = () => {
      const active = document.activeElement;
      if (
        !(active instanceof HTMLElement) ||
        !(active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.tagName === "SELECT")
      ) {
        return;
      }
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = null;
        if (document.activeElement === active && typeof active.scrollIntoView === "function") {
          active.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "auto" });
        }
      }, 120);
    };
    const vv = window.visualViewport;
    document.addEventListener("focusin", ensureFocusedVisible);
    vv?.addEventListener("resize", ensureFocusedVisible);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      document.removeEventListener("focusin", ensureFocusedVisible);
      vv?.removeEventListener("resize", ensureFocusedVisible);
    };
  }, []);

  useEffect(() => {
    applyLocaleToDocument(locale);
  }, [locale]);

  // Bootstrap server-verified session on load
  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  // Wire global 401 session-expired navigation
  useEffect(() => {
    registerSessionExpiredNavigator((signInUrl) => {
      navigate(signInUrl, { replace: true });
    });
  }, [navigate]);

  // History API + hash routing listeners
  useEffect(() => {
    const onLocationChange = () => syncFromLocation();
    window.addEventListener("popstate", onLocationChange);
    window.addEventListener("hashchange", onLocationChange);
    return () => {
      window.removeEventListener("popstate", onLocationChange);
      window.removeEventListener("hashchange", onLocationChange);
    };
  }, [syncFromLocation]);

  // Auth route guards & Ruling #4 signed-in `/` -> `/museums` redirect
  useEffect(() => {
    if (!authInitialized) return;
    if (view === "home" && user) {
      navigate("/museums", { replace: true });
      return;
    }
    if (route.kind === "sign-in" && user && !route.expired) {
      navigate(sanitizeReturnPath(route.next, "/museums"), { replace: true });
      return;
    }
    if (PROTECTED_VIEWS.has(view) && !user) {
      const currentPath =
        typeof window !== "undefined"
          ? `${window.location.pathname}${window.location.search}`
          : "/museums";
      const safeNext = sanitizeReturnPath(currentPath, "/museums");
      navigate(`/sign-in?next=${encodeURIComponent(safeNext)}`, { replace: true });
    }
  }, [authInitialized, navigate, route, user, view]);

  // Network lifecycle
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

  // Dynamic page title, polite route announcement, scroll reset, and H1 focus
  useEffect(() => {
    const title = getTitleForView(view, locale);
    document.title = title;

    if (prevViewRef.current !== view) {
      prevViewRef.current = view;
      setRouteAnnouncement(t(locale, "shell.routeAnnounced", { title }));
      if (view !== "walk" && view !== "museum-view") {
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

  const handleSignOut = async () => {
    await signOut();
    navigate("/");
  };

  const isImmersiveWalk = view === "walk" || (view === "museum-view" && Boolean(walkSession));
  const isCreatorWizard = view === "create" || view === "museum-edit";
  const isGalleryDebug = import.meta.env.DEV && view === "ui-gallery";
  const activePathname =
    typeof window !== "undefined" ? window.location.pathname : "/";

  const waitingForAuth =
    !authInitialized && (PROTECTED_VIEWS.has(view) || view === "home" || view === "sign-in");

  return (
    <div
      ref={shellRef}
      aria-hidden={welcomeOpen || undefined}
      className={isImmersiveWalk ? "om-shell om-shell--immersive" : "om-shell"}
    >
      {!isImmersiveWalk && (
        <a href="#main-content" className="om-skip-link">
          {t(locale, "shell.skipToContent")}
        </a>
      )}

      <div className="om-sr-only" aria-live="polite" aria-atomic="true">
        {routeAnnouncement}
      </div>

      {!isImmersiveWalk && !isGalleryDebug && (
        <AppHeader
          locale={locale}
          onToggleLocale={toggleLocale}
          user={user}
          activePath={activePathname}
          onNavigate={(path) => navigate(path)}
          onSignOut={() => void handleSignOut()}
        />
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
        className={isImmersiveWalk ? "om-main om-main--immersive" : "om-main"}
      >
        <AppErrorBoundary resetKey={`${route.kind}:${activePathname}`}>
        {waitingForAuth ? (
          <RouteLoadingFallback
            label={t(locale, "status.waking")}
            galleryTheme={view !== "home" && view !== "create" && view !== "museum-edit"}
          />
        ) : (
          <>
            {route.kind === "home" && !user && <LandingView />}

            {route.kind === "sign-in" && (
              <Suspense
                fallback={<RouteLoadingFallback label={t(locale, "status.waking")} galleryTheme />}
              >
                <SignInPage
                  nextPath={route.next}
                  expired={route.expired}
                  hasAuthError={route.error}
                />
              </Suspense>
            )}

            {route.kind === "museums" && user && (
              <Suspense
                fallback={<RouteLoadingFallback label={t(locale, "status.waking")} galleryTheme />}
              >
                <MuseumsDashboardPage />
              </Suspense>
            )}

            {route.kind === "shared" && user && (
              <Suspense
                fallback={<RouteLoadingFallback label={t(locale, "status.waking")} galleryTheme />}
              >
                <SharedWithMePage />
              </Suspense>
            )}

            {route.kind === "settings" && user && (
              <Suspense
                fallback={<RouteLoadingFallback label={t(locale, "status.waking")} galleryTheme />}
              >
                <AccountSettingsPage hasLinkError={route.linkError} />
              </Suspense>
            )}

            {route.kind === "privacy" && (
              <Suspense
                fallback={<RouteLoadingFallback label={t(locale, "status.waking")} galleryTheme />}
              >
                <PrivacyPage />
              </Suspense>
            )}

            {route.kind === "invite" && (
              <Suspense
                fallback={<RouteLoadingFallback label={t(locale, "status.waking")} galleryTheme />}
              >
                <AcceptInvitePage tokenFromUrl={route.token} />
              </Suspense>
            )}

            {route.kind === "create" && user && (
              <Suspense fallback={<RouteLoadingFallback label={t(locale, "status.waking")} />}>
                <CreatorWizard />
              </Suspense>
            )}

            {route.kind === "museum-edit" && user && (
              <Suspense fallback={<RouteLoadingFallback label={t(locale, "status.waking")} />}>
                <CreatorWizard key={route.museumId} editMuseumId={route.museumId} />
              </Suspense>
            )}

            {route.kind === "museum-view" && user && (
              <Suspense
                fallback={
                  <MuseumLoadingScreen
                    locale={locale}
                    title={useAppStore.getState().pendingMuseumTitle || t(locale, "app.name")}
                    stage="opening"
                    percent={0}
                  />
                }
              >
                <MuseumViewerPage key={route.museumId} museumId={route.museumId} />
              </Suspense>
            )}

            {route.kind === "visit" && (
              <Suspense fallback={<RouteLoadingFallback label={t(locale, "guest.wakingTitle")} />}>
                <GuestVisitView />
              </Suspense>
            )}

            {route.kind === "walk" && (
              <Suspense
                fallback={
                  <MuseumLoadingScreen
                    locale={locale}
                    title={walkSession?.museumTitle || t(locale, "app.name")}
                    stage="opening"
                    percent={0}
                  />
                }
              >
                <WalkDemo />
              </Suspense>
            )}

            {route.kind === "not-found" && (
              <Suspense
                fallback={<RouteLoadingFallback label={t(locale, "status.waking")} galleryTheme />}
              >
                <NotFoundPage />
              </Suspense>
            )}

            {import.meta.env.DEV && route.kind === "spike-a" && SpikeA && (
              <Suspense fallback={<RouteLoadingFallback label={t(locale, "status.waking")} />}>
                <SpikeA />
              </Suspense>
            )}

            {import.meta.env.DEV && route.kind === "ui-gallery" && UiGalleryView && (
              <Suspense fallback={<RouteLoadingFallback label={t(locale, "status.waking")} />}>
                <UiGalleryView />
              </Suspense>
            )}

            {import.meta.env.DEV && route.kind === "layout-debug" && LayoutDebugView && (
              <Suspense fallback={<RouteLoadingFallback label="Loading layout debugger" />}>
                <LayoutDebugView />
              </Suspense>
            )}
          </>
        )}
        </AppErrorBoundary>
      </main>

      <FullscreenRestoreButton
        locale={locale}
        welcomeOpen={welcomeOpen}
        isKeyboardOpen={vvMetrics.isKeyboardOpen}
        isImmersiveWalk={isImmersiveWalk}
        isCreatorWizard={isCreatorWizard}
      />
    </div>
  );
}

export function App() {
  const locale = useAppStore((s) => s.locale);
  return (
    <AppErrorBoundary>
      <GalToastProvider closeLabel={t(locale, "shareDlg.close")}>
        <ToastProvider>
          <AppShell />
        </ToastProvider>
      </GalToastProvider>
    </AppErrorBoundary>
  );
}
