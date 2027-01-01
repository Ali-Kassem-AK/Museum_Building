import { StrictMode, startTransition, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { applyLocaleToDocument, ensureLocaleLoaded, isLocaleLoaded } from "@our-museum/ui";
import "./index.css";
import { App } from "./App.js";
import { useAppStore } from "./store.js";
import { installVitePreloadErrorHandler } from "./lib/lazyWithRetry.js";
import { registerPwaServiceWorker, suppressNativeInstallPrompt } from "./lib/pwa.js";
import { MobileWelcomeFlow } from "./mobile/MobileWelcomeFlow.js";

installVitePreloadErrorHandler();
suppressNativeInstallPrompt();
registerPwaServiceWorker();

const initialLocale = useAppStore.getState().locale;
applyLocaleToDocument(initialLocale);

// Start loading the active locale chunk immediately in parallel without blocking the phone welcome layer.
const initialLocalePromise = ensureLocaleLoaded(initialLocale);

function BootstrapRoot() {
  const locale = useAppStore((s) => s.locale);
  const toggleLocale = useAppStore((s) => s.toggleLocale);
  const welcomeOpen = useAppStore((s) => s.welcomeOpen);
  const setWelcomeOpen = useAppStore((s) => s.setWelcomeOpen);
  const [localeReady, setLocaleReady] = useState<boolean>(() => isLocaleLoaded(initialLocale));
  const [appMountAllowed, setAppMountAllowed] = useState<boolean>(false);

  useEffect(() => {
    if (localeReady) return;
    let active = true;
    void initialLocalePromise.finally(() => {
      if (active) {
        startTransition(() => {
          setLocaleReady(true);
        });
      }
    });
    return () => {
      active = false;
    };
  }, [localeReady]);

  // Let the welcome layer paint & stay <100ms interactive on first taps, then mount App behind it
  // in an interruptible transition so the page finishes loading before the user leaves the flow.
  useEffect(() => {
    if (!localeReady || appMountAllowed) return;
    if (!welcomeOpen) {
      setAppMountAllowed(true);
      return;
    }
    const timer = window.setTimeout(() => {
      startTransition(() => {
        setAppMountAllowed(true);
      });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [localeReady, welcomeOpen, appMountAllowed]);

  return (
    <>
      <MobileWelcomeFlow
        locale={locale}
        onToggleLocale={toggleLocale}
        onActiveChange={setWelcomeOpen}
      />
      {localeReady && appMountAllowed ? <App /> : null}
    </>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BootstrapRoot />
  </StrictMode>,
);
