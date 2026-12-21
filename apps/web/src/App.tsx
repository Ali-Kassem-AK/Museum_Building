import { Suspense, lazy, useEffect } from "react";
import {
  ToastProvider,
  applyLocaleToDocument,
  t,
  useLowEndMode,
  useVisualViewport,
} from "@our-museum/ui";
import { useAppStore } from "./store.js";
import { SpikeA } from "./spikes/SpikeA.js";
import { SpikeB } from "./spikes/SpikeB.js";
import { WalkDemo } from "./walk/WalkDemo.js";
import { InstallBanner } from "./components/InstallBanner.js";

// Code-split Creator Wizard, Guest Visit Flow, and Debug UI Gallery
const CreatorWizard = lazy(() =>
  import("./creator/components/CreatorWizard.js").then((m) => ({ default: m.CreatorWizard })),
);
const GuestVisitView = lazy(() =>
  import("./guest/GuestVisitView.js").then((m) => ({ default: m.GuestVisitView })),
);
const UiGalleryView = lazy(() =>
  import("./debug/UiGalleryView.js").then((m) => ({ default: m.UiGalleryView })),
);

// Strictly dev-only: Vite replaces import.meta.env.DEV with false in production builds,
// so Rollup tree-shakes LayoutDebugView and layoutDebugModel completely out of dist/.
const LayoutDebugView = import.meta.env.DEV
  ? lazy(() => import("./debug/LayoutDebugView.js").then((m) => ({ default: m.LayoutDebugView })))
  : null;

export function App() {
  const locale = useAppStore((s) => s.locale);
  const view = useAppStore((s) => s.view);
  const toggleLocale = useAppStore((s) => s.toggleLocale);
  const setView = useAppStore((s) => s.setView);
  const syncViewFromHash = useAppStore((s) => s.syncViewFromHash);

  useLowEndMode();
  useVisualViewport();

  useEffect(() => {
    applyLocaleToDocument(locale);
  }, [locale]);

  useEffect(() => {
    const onHash = () => {
      syncViewFromHash(window.location.hash);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [syncViewFromHash]);

  const isImmersiveWalk = view === "walk";
  const isGalleryDebug = view === "ui-gallery";

  return (
    <ToastProvider>
    <div
      className={isImmersiveWalk ? "h-dvh w-full overflow-hidden" : "min-h-dvh flex flex-col"}
      style={{ background: "var(--om-bg-cream)" }}
    >
      {!isImmersiveWalk && !isGalleryDebug && (
        <header
          className="h-16 px-4 flex items-center justify-between gap-2 shrink-0"
          style={{
            background: "var(--om-surface)",
            borderBottom: "1px solid var(--om-border-soft)",
          }}
        >
        <button
          type="button"
          onClick={() => setView("home")}
          className="flex items-center gap-2 font-bold text-base bg-transparent border-0 px-1"
          style={{ color: "var(--om-ink)" }}
        >
          <span aria-hidden="true">🌸</span>
          <span>{t(locale, "app.name")}</span>
        </button>

        <nav className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="nav-create-btn"
            onClick={() => setView("create")}
            className="rounded-full px-3 text-xs sm:text-sm font-bold"
            style={{
              background: view === "create" ? "var(--om-primary-deep)" : "var(--om-secondary)",
              color: view === "create" ? "#ffffff" : "var(--om-ink)",
            }}
          >
            ✨ {t(locale, "nav.create")}
          </button>
          <button
            type="button"
            onClick={() => setView("walk")}
            className="rounded-full px-3 text-xs sm:text-sm font-semibold"
            style={{
              background: "var(--om-surface-soft)",
              color: "var(--om-ink)",
            }}
          >
            {t(locale, "nav.walk")}
          </button>
          <button
            type="button"
            onClick={() => setView("spike-a")}
            className="hidden sm:inline-flex items-center rounded-full px-3 text-xs sm:text-sm font-semibold"
            style={{
              background: view === "spike-a" ? "var(--om-primary)" : "var(--om-surface-soft)",
              color: "var(--om-ink)",
            }}
          >
            {t(locale, "nav.spikeA")}
          </button>
          <button
            type="button"
            onClick={() => setView("spike-b")}
            className="hidden sm:inline-flex items-center rounded-full px-3 text-xs sm:text-sm font-semibold"
            style={{
              background: view === "spike-b" ? "var(--om-primary)" : "var(--om-surface-soft)",
              color: "var(--om-ink)",
            }}
          >
            {t(locale, "nav.spikeB")}
          </button>
          <button
            type="button"
            onClick={toggleLocale}
            className="rounded-full px-3 text-xs sm:text-sm font-bold border"
            style={{
              background: "var(--om-surface)",
              borderColor: "var(--om-border-soft)",
              color: "var(--om-primary-deep)",
            }}
          >
            {locale === "en" ? t(locale, "lang.switchToAr") : t(locale, "lang.switchToEn")}
          </button>
          </nav>
        </header>
      )}

      <main className={isImmersiveWalk ? "h-full w-full" : "flex-1"}>
        {view === "create" && (
          <Suspense
            fallback={
              <div className="p-10 text-center text-sm font-semibold" style={{ color: "var(--om-ink-muted)" }}>
                {t(locale, "status.waking")}
              </div>
            }
          >
            <CreatorWizard />
          </Suspense>
        )}
        {view === "visit" && (
          <Suspense
            fallback={
              <div className="p-10 text-center text-sm font-semibold" style={{ color: "var(--om-ink-muted)" }}>
                {t(locale, "guest.wakingTitle")}
              </div>
            }
          >
            <GuestVisitView />
          </Suspense>
        )}
        {view === "walk" && <WalkDemo />}
        {view === "spike-a" && <SpikeA />}
        {view === "spike-b" && <SpikeB />}
        {view === "ui-gallery" && (
          <Suspense fallback={<div className="p-8 om-small">{t(locale, "status.waking")}</div>}>
            <UiGalleryView />
          </Suspense>
        )}
        {import.meta.env.DEV && view === "layout-debug" && LayoutDebugView && (
          <Suspense
            fallback={
              <div className="p-8 text-center text-sm" style={{ color: "var(--om-ink-muted)" }}>
                Loading layout debugger…
              </div>
            }
          >
            <LayoutDebugView />
          </Suspense>
        )}
        {view === "home" && (
          <div className="max-w-2xl mx-auto px-4 py-10">
            <div className="text-center mb-8">
              <div className="text-4xl mb-2" aria-hidden="true">
                🏛️💌
              </div>
              <h1 className="text-2xl sm:text-3xl font-bold mb-2">
                {t(locale, "home.welcome")}
              </h1>
              <p className="text-sm sm:text-base" style={{ color: "var(--om-ink-muted)" }}>
                {t(locale, "home.subtitle")}
              </p>
            </div>

            <InstallBanner locale={locale} />

            <button
              type="button"
              data-testid="home-create-card"
              onClick={() => setView("create")}
              className="w-full text-start rounded-3xl p-6 mb-4 transition-transform active:scale-[0.98]"
              style={{
                background: "linear-gradient(135deg, #fff4f7, #ffffff)",
                border: "2px solid var(--om-primary-deep)",
                boxShadow: "var(--om-shadow-soft)",
              }}
            >
              <div className="text-2xl mb-2" aria-hidden="true">
                ✨🖼️🏛️
              </div>
              <div className="font-bold text-lg mb-1" style={{ color: "var(--om-ink)" }}>
                {t(locale, "home.createCardTitle")}
              </div>
              <p className="text-sm m-0" style={{ color: "var(--om-ink-muted)" }}>
                {t(locale, "home.createCardDesc")}
              </p>
            </button>

            <button
              type="button"
              onClick={() => setView("walk")}
              className="w-full text-start rounded-3xl p-6 mb-4 transition-transform active:scale-[0.98]"
              style={{
                background: "var(--om-surface)",
                border: "2px solid var(--om-primary)",
                boxShadow: "var(--om-shadow-soft)",
              }}
            >
              <div className="text-2xl mb-2" aria-hidden="true">
                🚶‍♀️🏛️
              </div>
              <div className="font-bold text-base mb-1">
                {t(locale, "home.walkCardTitle")}
              </div>
              <p className="text-sm m-0" style={{ color: "var(--om-ink-muted)" }}>
                {t(locale, "home.walkCardDesc")}
              </p>
            </button>

            <div className="grid gap-4 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setView("spike-a")}
                className="text-start rounded-3xl p-6 transition-transform active:scale-[0.98]"
                style={{
                  background: "var(--om-surface)",
                  border: "1px solid var(--om-border-soft)",
                  boxShadow: "var(--om-shadow-soft)",
                }}
              >
                <div className="text-2xl mb-2" aria-hidden="true">
                  🖼️
                </div>
                <div className="font-bold text-base mb-1">
                  {t(locale, "home.spikeACardTitle")}
                </div>
                <p className="text-sm m-0" style={{ color: "var(--om-ink-muted)" }}>
                  {t(locale, "home.spikeACardDesc")}
                </p>
              </button>

              <button
                type="button"
                onClick={() => setView("spike-b")}
                className="text-start rounded-3xl p-6 transition-transform active:scale-[0.98]"
                style={{
                  background: "var(--om-surface)",
                  border: "1px solid var(--om-border-soft)",
                  boxShadow: "var(--om-shadow-soft)",
                }}
              >
                <div className="text-2xl mb-2" aria-hidden="true">
                  💞
                </div>
                <div className="font-bold text-base mb-1">
                  {t(locale, "home.spikeBCardTitle")}
                </div>
                <p className="text-sm m-0" style={{ color: "var(--om-ink-muted)" }}>
                  {t(locale, "home.spikeBCardDesc")}
                </p>
              </button>
            </div>
          </div>
        )}
      </main>
    </div>
    </ToastProvider>
  );
}
