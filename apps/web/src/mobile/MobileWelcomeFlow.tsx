import { useCallback, useEffect, useRef, useState } from "react";
import { Maximize } from "lucide-react";
import type { Locale } from "@our-museum/shared";
import {
  markWelcomeCompleted,
  readMobileEntryCapabilities,
  readWelcomeCompleted,
  requestAppFullscreenAndLandscape,
  resolveStep2Variant,
  shouldStartMobileWelcome,
  type MobileEntryCapabilities,
  type WelcomeStep,
} from "./fullscreen.js";
import { getWelcomeCopy } from "./welcomeCopy.js";
import "./mobileWelcome.css";

export interface MobileWelcomeFlowProps {
  locale: Locale;
  onToggleLocale: () => void;
  onActiveChange: (active: boolean) => void;
}

export function RotatePhoneSvg() {
  return (
    <div dir="ltr" className="om-wf-phone-wrap">
      <svg
        className="om-wf-phone-svg"
        viewBox="0 0 160 160"
        width="160"
        height="160"
        aria-hidden="true"
      >
        {/* Non-rotating counterclockwise arc + arrowhead matching 0 -> -90deg phone turn (never mirrored in Arabic) */}
        <path
          d="M54.7 10.5 A74 74 0 0 0 10.5 54.7"
          fill="none"
          stroke="#8FA0F5"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <polyline
          points="17.1,50.1 10.5,54.7 8.4,47"
          fill="none"
          stroke="#8FA0F5"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Rotating phone group centered at 80,80 */}
        <g className="om-wf-phone-group">
          <rect
            x="44"
            y="12"
            width="72"
            height="136"
            rx="12"
            fill="none"
            stroke="#ECEEEB"
            strokeWidth="3"
          />
          <rect x="50" y="28" width="60" height="100" rx="2" fill="#1B1E21" />
          <line
            x1="70"
            y1="20"
            x2="90"
            y2="20"
            stroke="#ECEEEB"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <rect
            x="68"
            y="69"
            width="24"
            height="18"
            fill="none"
            stroke="#8FA0F5"
            strokeWidth="2"
          />
        </g>
      </svg>
    </div>
  );
}

/**
 * 240 x 120 drawing of the iOS Safari bottom browser bar with the Page Menu button
 * ringed in accent (#8FA0F5), pulsing opacity 0.4 to 1 every 1.6s.
 */
function SafariToolbarSvg() {
  return (
    <svg
      className="om-wf-safari-svg"
      viewBox="0 0 240 120"
      width="240"
      height="120"
      aria-hidden="true"
    >
      {/* Phone viewport frame */}
      <rect
        x="1"
        y="1"
        width="238"
        height="118"
        rx="8"
        fill="#121416"
        stroke="#30353A"
        strokeWidth="2"
      />
      {/* Subtle page preview line */}
      <rect x="20" y="16" width="84" height="8" rx="2" fill="#1B1E21" />
      <rect x="20" y="32" width="144" height="6" rx="2" fill="#1B1E21" />
      {/* Safari browser bar */}
      <rect
        x="2"
        y="62"
        width="236"
        height="56"
        fill="#1B1E21"
      />
      <line x1="2" y1="62" x2="238" y2="62" stroke="#30353A" strokeWidth="1" />
      {/* Search / address field */}
      <rect
        x="18"
        y="74"
        width="204"
        height="32"
        rx="6"
        fill="#121416"
        stroke="#30353A"
        strokeWidth="1"
      />
      {/* Page Menu icon (rectangle + lines) inside left side of address field */}
      <rect
        x="30"
        y="83"
        width="12"
        height="7"
        rx="1"
        fill="none"
        stroke="#ECEEEB"
        strokeWidth="1.5"
      />
      <line x1="30" y1="94" x2="42" y2="94" stroke="#ECEEEB" strokeWidth="1.5" strokeLinecap="round" />
      <line x1="30" y1="98" x2="38" y2="98" stroke="#ECEEEB" strokeWidth="1.5" strokeLinecap="round" />
      {/* Pulsing accent ring around Page Menu button */}
      <circle
        className="om-wf-pulse-ring"
        cx="36"
        cy="90"
        r="16"
        fill="none"
        stroke="#8FA0F5"
        strokeWidth="2"
      />
      {/* Address text placeholder */}
      <line x1="76" y1="90" x2="164" y2="90" stroke="#6B727A" strokeWidth="2" strokeLinecap="round" />
      {/* Reload icon on right */}
      <path
        d="M 204 86 A 5 5 0 1 1 200 94"
        fill="none"
        stroke="#A9AFB6"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function MobileWelcomeFlow({
  locale,
  onToggleLocale,
  onActiveChange,
}: MobileWelcomeFlowProps) {
  const [caps, setCaps] = useState<MobileEntryCapabilities>(() => readMobileEntryCapabilities());
  const [step, setStep] = useState<WelcomeStep | null>(() =>
    shouldStartMobileWelcome(readMobileEntryCapabilities(), readWelcomeCompleted()),
  );
  const [switching, setSwitching] = useState(false);
  const [fadingOut, setFadingOut] = useState(false);
  const [refused, setRefused] = useState(false);
  const finishedRef = useRef(false);
  const rotateTimerRef = useRef<number | null>(null);
  const switchTimerRef = useRef<number | null>(null);
  const fadeTimerRef = useRef<number | null>(null);

  const isVisible = step !== null;

  useEffect(() => {
    onActiveChange(isVisible && !fadingOut);
  }, [isVisible, fadingOut, onActiveChange]);

  useEffect(() => {
    return () => {
      if (rotateTimerRef.current !== null) window.clearTimeout(rotateTimerRef.current);
      if (switchTimerRef.current !== null) window.clearTimeout(switchTimerRef.current);
      if (fadeTimerRef.current !== null) window.clearTimeout(fadeTimerRef.current);
    };
  }, []);

  const finishFlow = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    markWelcomeCompleted();
    const reduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      setStep(null);
      return;
    }
    setFadingOut(true);
    fadeTimerRef.current = window.setTimeout(() => {
      setStep(null);
      setFadingOut(false);
    }, 220);
  }, []);

  // Section 4: Detect turning with matchMedia('(orientation: landscape)'). Wait 250ms, crossfade to Step 2.
  useEffect(() => {
    if (step !== "rotate" || typeof window === "undefined") return;

    const handleOrientationCheck = () => {
      const latest = readMobileEntryCapabilities();
      setCaps(latest);
      if (!latest.isLandscape) {
        if (rotateTimerRef.current !== null) {
          window.clearTimeout(rotateTimerRef.current);
          rotateTimerRef.current = null;
        }
        return;
      }
      if (rotateTimerRef.current !== null) return;
      rotateTimerRef.current = window.setTimeout(() => {
        rotateTimerRef.current = null;
        const fresh = readMobileEntryCapabilities();
        setCaps(fresh);
        if (!fresh.isLandscape) return;
        const nextVariant = resolveStep2Variant(fresh);
        if (nextVariant === "skip") {
          finishFlow();
          return;
        }
        setSwitching(true);
        switchTimerRef.current = window.setTimeout(() => {
          setStep("fullscreen");
          setSwitching(false);
        }, 120);
      }, 250);
    };

    const mq =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(orientation: landscape)")
        : null;
    mq?.addEventListener?.("change", handleOrientationCheck);
    window.addEventListener("resize", handleOrientationCheck);
    window.addEventListener("orientationchange", handleOrientationCheck);

    return () => {
      mq?.removeEventListener?.("change", handleOrientationCheck);
      window.removeEventListener("resize", handleOrientationCheck);
      window.removeEventListener("orientationchange", handleOrientationCheck);
      if (rotateTimerRef.current !== null) {
        window.clearTimeout(rotateTimerRef.current);
        rotateTimerRef.current = null;
      }
    };
  }, [step, finishFlow]);

  if (!isVisible) return null;

  const copy = getWelcomeCopy(locale);
  const step2Variant = resolveStep2Variant(caps);

  const handleRotateForMe = () => {
    void requestAppFullscreenAndLandscape().then((ok) => {
      if (ok) {
        finishFlow();
      } else {
        setStep("fullscreen");
        setRefused(true);
      }
    });
  };

  const handleEnterFullscreen = () => {
    void requestAppFullscreenAndLandscape().then((ok) => {
      if (ok) {
        finishFlow();
      } else {
        setRefused(true);
      }
    });
  };

  return (
    <div
      className={fadingOut ? "om-wf om-wf--fading" : "om-wf"}
      dir={locale === "ar" ? "rtl" : "ltr"}
      role="dialog"
      aria-modal="true"
      aria-labelledby="om-wf-heading"
      data-testid="mobile-welcome-flow"
      data-welcome-step={step}
    >
      <div className="om-wf-top">
        <span className="om-wf-brand" data-testid="welcome-brand">
          {copy.appName}
        </span>
        <button
          type="button"
          className="om-wf-lang"
          lang={locale === "en" ? "ar" : "en"}
          onClick={onToggleLocale}
          data-testid="welcome-lang-btn"
        >
          {copy.langSwitch}
        </button>
      </div>

      <div
        className={switching ? "om-wf-stage om-wf-stage--switching" : "om-wf-stage"}
      >
        {step === "rotate" && (
          <>
            <RotatePhoneSvg />
            <h1 id="om-wf-heading" className="om-wf-title om-wf-rotate-title">
              {copy.rotateTitle}
            </h1>
            <p className="om-wf-sub">{copy.rotateHint}</p>
            <div className="om-wf-rotate-actions">
              {caps.canFullscreen && caps.canOrientationLock && (
                <button
                  type="button"
                  className="om-wf-btn-outline"
                  onClick={handleRotateForMe}
                  data-testid="welcome-rotate-for-me-btn"
                >
                  {copy.rotateForMe}
                </button>
              )}
              <button
                type="button"
                className="om-wf-btn-text"
                onClick={finishFlow}
                data-testid="welcome-continue-upright-btn"
              >
                {copy.continueUpright}
              </button>
            </div>
          </>
        )}

        {step === "fullscreen" && step2Variant === "android-fullscreen" && !refused && (
          <>
            <h1 id="om-wf-heading" className="om-wf-title">
              {copy.fullscreenTitle}
            </h1>
            <button
              type="button"
              className="om-wf-fs-cta"
              onClick={handleEnterFullscreen}
              data-testid="welcome-enter-fullscreen-btn"
            >
              <Maximize size={20} strokeWidth={1.5} aria-hidden="true" />
              <span>{copy.enterFullscreen}</span>
            </button>
            <button
              type="button"
              className="om-wf-btn-text om-wf-fs-notnow"
              onClick={finishFlow}
              data-testid="welcome-not-now-btn"
            >
              {copy.notNow}
            </button>
          </>
        )}

        {step === "fullscreen" && refused && (
          <>
            <h1 id="om-wf-heading" className="om-wf-refused-msg" data-testid="welcome-fs-refused">
              {copy.fullscreenUnavailable}
            </h1>
            <button
              type="button"
              className="om-wf-fs-cta"
              onClick={finishFlow}
              data-testid="welcome-continue-btn"
            >
              {copy.continueLabel}
            </button>
          </>
        )}

        {step === "fullscreen" && step2Variant === "iphone-safari" && !refused && (
          <>
            <h1 id="om-wf-heading" className="om-wf-title">
              {copy.iphoneTitle}
            </h1>
            <div className="om-wf-iphone-row">
              <SafariToolbarSvg />
              <div className="om-wf-iphone-side">
                <ol className="om-wf-steps" data-testid="welcome-iphone-steps">
                  <li>{copy.iphoneStep1}</li>
                  <li>{copy.iphoneStep2}</li>
                </ol>
                <button
                  type="button"
                  className="om-wf-fs-cta om-wf-iphone-cta"
                  onClick={finishFlow}
                  data-testid="welcome-continue-btn"
                >
                  {copy.continueLabel}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
