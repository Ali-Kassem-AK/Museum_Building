/**
 * Minimal Service Worker registration and browser install-prompt suppression.
 * Per spec Section 0: no install, "Add to Home Screen", or app-store prompt anywhere.
 */

let suppressAttached = false;

export function suppressNativeInstallPrompt(): void {
  if (suppressAttached || typeof window === "undefined") return;
  suppressAttached = true;
  window.addEventListener("beforeinstallprompt", (ev) => {
    ev.preventDefault();
  });
}

export function registerPwaServiceWorker(): void {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  const isSecureContext =
    window.location.protocol === "https:" ||
    window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1";
  if (!isSecureContext) return;

  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
      // Ordinary browser mode remains functional
    });
  });
}
