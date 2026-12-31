import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { applyLocaleToDocument, ensureLocaleLoaded } from "@our-museum/ui";
import "./index.css";
import { App } from "./App.js";
import { useAppStore } from "./store.js";
import { installVitePreloadErrorHandler } from "./lib/lazyWithRetry.js";
import { initPwaListeners, registerPwaServiceWorker } from "./lib/pwa.js";

installVitePreloadErrorHandler();
initPwaListeners();
registerPwaServiceWorker();

const initialLocale = useAppStore.getState().locale;
applyLocaleToDocument(initialLocale);

void ensureLocaleLoaded(initialLocale).finally(() => {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
