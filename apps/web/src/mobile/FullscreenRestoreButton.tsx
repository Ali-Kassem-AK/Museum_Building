import { useEffect, useState } from "react";
import { Maximize } from "lucide-react";
import type { Locale } from "@our-museum/shared";
import {
  requestAppFullscreenAndLandscape,
  useFullscreenState,
} from "./fullscreen.js";
import { getWelcomeCopy } from "./welcomeCopy.js";

export interface FullscreenRestoreButtonProps {
  locale: Locale;
  welcomeOpen: boolean;
  isKeyboardOpen: boolean;
  isImmersiveWalk: boolean;
  isCreatorWizard: boolean;
}

function detectOpenOverlayOrBlockedCorner(isImmersiveWalk: boolean): boolean {
  if (typeof document === "undefined") return false;
  // Hide while any dialog, alertdialog, Look Closer, Guestbook, or Music panel is open
  if (
    document.querySelector(
      '[role="dialog"], [role="alertdialog"], .om-closer-backdrop, .om-gb-backdrop, .mu-panel--open',
    )
  ) {
    return true;
  }
  // In the museum, never cover an existing bottom-end control (multiplayer Chat or nearby video bar)
  if (
    isImmersiveWalk &&
    document.querySelector(".om-hud-chat-wrap, .om-nearby-video-bar, .om-walk-loading, .om-ml")
  ) {
    return true;
  }
  return false;
}

/**
 * Section 7: 44x44px Maximize button at bottom-end corner (12px + safe area) when fullscreen
 * was lost on a supported phone (back gesture, sign-in redirect, file picker).
 * Hidden while keyboard or any dialog is open, or when the museum bottom-end corner is occupied.
 */
export function FullscreenRestoreButton({
  locale,
  welcomeOpen,
  isKeyboardOpen,
  isImmersiveWalk,
  isCreatorWizard,
}: FullscreenRestoreButtonProps) {
  const fs = useFullscreenState();
  const [overlayBlocked, setOverlayBlocked] = useState(false);

  const eligible =
    fs.isPhone && fs.canFullscreen && fs.wanted && !fs.isFullscreen && !welcomeOpen && !isKeyboardOpen;

  useEffect(() => {
    if (!eligible || typeof document === "undefined") {
      setOverlayBlocked(false);
      return;
    }
    const check = () => setOverlayBlocked(detectOpenOverlayOrBlockedCorner(isImmersiveWalk));
    check();
    const obs = new MutationObserver(check);
    obs.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class", "role", "aria-modal"],
    });
    return () => obs.disconnect();
  }, [eligible, isImmersiveWalk]);

  if (!eligible || overlayBlocked) return null;

  const copy = getWelcomeCopy(locale);
  return (
    <button
      type="button"
      className={
        isCreatorWizard
          ? "om-fs-restore-btn om-fs-restore-btn--above-actionbar"
          : "om-fs-restore-btn"
      }
      aria-label={copy.enterFullscreen}
      title={copy.enterFullscreen}
      data-testid="fullscreen-restore-btn"
      onClick={() => {
        void requestAppFullscreenAndLandscape();
      }}
    >
      <Maximize size={20} strokeWidth={1.5} aria-hidden="true" />
    </button>
  );
}
