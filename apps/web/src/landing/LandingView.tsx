import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  Button,
  Card,
  Dialog,
  MatFrame,
  Placard,
  TextField,
  formatNumber,
  formatRelativeTime,
  t,
  type MessageKey,
} from "@our-museum/ui";
import { parseVisitTokenFromHash } from "../lib/viewport.js";
import { useAppStore } from "../store.js";
import "./landing.css";

interface SavedDraftSummary {
  title: string;
  currentStep: string;
  updatedAt: string;
  hasRemotePublish: boolean;
}

const STEP_INDEX_MAP: Record<string, { num: number; key: MessageKey }> = {
  purpose: { num: 1, key: "creator.step.purpose" },
  size: { num: 2, key: "creator.step.size" },
  theme: { num: 3, key: "creator.step.theme" },
  upload: { num: 4, key: "creator.step.upload" },
  arrange: { num: 5, key: "creator.step.arrange" },
  walls: { num: 6, key: "creator.step.walls" },
  preview: { num: 7, key: "creator.step.preview" },
};

function extractInviteToken(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const hashIdx = trimmed.indexOf("#");
  if (hashIdx >= 0) {
    const parsed = parseVisitTokenFromHash(trimmed.slice(hashIdx));
    if (parsed) return parsed;
  }
  const visitIdx = trimmed.indexOf("visit/");
  if (visitIdx >= 0) {
    const parsed = parseVisitTokenFromHash(`#${trimmed.slice(visitIdx)}`);
    if (parsed) return parsed;
  }
  // Allow pasting bare share token (>= 16 URL-safe chars)
  if (/^[A-Za-z0-9_-]{16,128}$/.test(trimmed)) {
    return trimmed;
  }
  return null;
}

function FadeInShot({
  stem,
  locale,
  alt,
  localized = true,
}: {
  stem: string;
  locale: "en" | "ar";
  alt: string;
  localized?: boolean;
}) {
  const base = localized ? `${stem}-${locale === "ar" ? "ar" : "en"}` : stem;
  const src = `./landing/${base}-1600.webp`;
  const webpSrcSet = `./landing/${base}-800.webp 800w, ./landing/${base}-1600.webp 1600w`;
  const avifSrcSet = localized
    ? `./landing/${base}-800.avif 800w, ./landing/${base}-1600.avif 1600w`
    : null;
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setLoaded(false);
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      setLoaded(true);
    }
  }, [src]);

  return (
    <picture>
      {avifSrcSet && (
        <source
          type="image/avif"
          srcSet={avifSrcSet}
          sizes="(min-width: 1024px) 46vw, calc(100vw - 64px)"
        />
      )}
      <img
        ref={imgRef}
        src={src}
        srcSet={webpSrcSet}
        sizes="(min-width: 1024px) 46vw, calc(100vw - 64px)"
        width={1600}
        height={1000}
        loading="lazy"
        decoding="async"
        alt={alt}
        className="om-how-img"
        data-loaded={loaded ? "true" : undefined}
        onLoad={() => setLoaded(true)}
      />
    </picture>
  );
}

export function LandingView() {
  const locale = useAppStore((s) => s.locale);
  const toggleLocale = useAppStore((s) => s.toggleLocale);
  const setView = useAppStore((s) => s.setView);
  const syncViewFromHash = useAppStore((s) => s.syncViewFromHash);

  const [draftSummary, setDraftSummary] = useState<SavedDraftSummary | null>(null);
  const [startOverOpen, setStartOverOpen] = useState(false);
  const [clearingDraft, setClearingDraft] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteInput, setInviteInput] = useState("");
  const [inviteError, setInviteError] = useState<string | undefined>(undefined);
  const [contactOpen, setContactOpen] = useState(false);

  // Check IndexedDB draft asynchronously after mount so Landing never blocks or pulls creator chunks eagerly
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const { getCreatorStorage } = await import("../creator/storageAdapter.js");
        const storage = await getCreatorStorage();
        const rawDraft = await storage.loadDraft<{
          title?: string;
          currentStep?: string;
          updatedAt?: string;
          purposeText?: string;
          artworks?: unknown[];
        }>("active-creator-draft-v1");
        if (!active || !rawDraft) return;
        const hasProgress =
          Boolean(rawDraft.title?.trim()) ||
          Boolean(rawDraft.purposeText?.trim()) ||
          (Array.isArray(rawDraft.artworks) && rawDraft.artworks.length > 0) ||
          (rawDraft.currentStep && rawDraft.currentStep !== "purpose");
        if (!hasProgress) return;
        const remote = await storage.loadDraft<{ museumId?: string; ownerToken?: string }>(
          "creator-remote-publish-v1",
        );
        if (!active) return;
        setDraftSummary({
          title: rawDraft.title?.trim() || "",
          currentStep: rawDraft.currentStep || "purpose",
          updatedAt: rawDraft.updatedAt || new Date().toISOString(),
          hasRemotePublish: Boolean(remote?.museumId && remote?.ownerToken),
        });
      } catch {
        // Ignore storage read failures on Landing
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleStartOver = async () => {
    setClearingDraft(true);
    try {
      const { getCreatorStorage } = await import("../creator/storageAdapter.js");
      const storage = await getCreatorStorage();
      await storage.clearAll();
      setDraftSummary(null);
      setStartOverOpen(false);
      setView("create");
    } finally {
      setClearingDraft(false);
    }
  };

  const submitInvite = () => {
    const token = extractInviteToken(inviteInput);
    if (!token) {
      setInviteError(t(locale, "landing.inviteDialogError"));
      return;
    }
    setInviteError(undefined);
    setInviteOpen(false);
    const nextHash = `#visit/${encodeURIComponent(token)}`;
    window.location.hash = nextHash;
    syncViewFromHash(nextHash);
  };

  const handleInviteSubmit = (e: FormEvent) => {
    e.preventDefault();
    submitInvite();
  };

  const stepMeta = draftSummary
    ? STEP_INDEX_MAP[draftSummary.currentStep] ?? STEP_INDEX_MAP.purpose!
    : null;

  return (
    <div className="om-landing">
      {/* Hero (12-col asymmetric desktop, single-col phone) */}
      <section className="om-hero" aria-labelledby="landing-hero-h1">
        <div className="om-hero-copy">
          <Placard label={t(locale, "landing.placard")} />
          <h1
            id="landing-hero-h1"
            tabIndex={-1}
            className="om-display om-hero-headline om-h1-focusable"
          >
            <span className="om-hero-line">{t(locale, "landing.headlineLine1")}</span>
            <span className="om-hero-line om-hero-line--2">{t(locale, "landing.headlineLine2")}</span>
            <span className="om-hero-line om-hero-line--3">{t(locale, "landing.headlineLine3")}</span>
          </h1>
          <p className="om-hero-lead">{t(locale, "landing.lead")}</p>

          {draftSummary && stepMeta ? (
            <Card className="om-draft-card" testId="landing-draft-card">
              <Placard
                label={t(locale, "landing.draftPlacard")}
                title={
                  <h2 className="om-h2">
                    {draftSummary.title || t(locale, "landing.draftUntitled")}
                  </h2>
                }
                subtitle={
                  <span className="om-tabular">
                    {t(locale, "landing.draftMeta", {
                      when: formatRelativeTime(locale, draftSummary.updatedAt),
                      current: formatNumber(locale, stepMeta.num),
                      total: formatNumber(locale, 7),
                      step: t(locale, stepMeta.key),
                    })}
                  </span>
                }
              />
              <div className="om-draft-actions">
                <Button
                  variant="primary"
                  size="lg"
                  data-testid="home-create-card"
                  onClick={() => setView("create")}
                >
                  {t(locale, "landing.draftContinue")}
                </Button>
                <Button
                  variant="secondary"
                  size="md"
                  data-testid="landing-start-over-btn"
                  onClick={() => setStartOverOpen(true)}
                >
                  {t(locale, "landing.draftStartOver")}
                </Button>
              </div>
            </Card>
          ) : (
            <div className="om-hero-actions">
              <Button
                variant="primary"
                size="lg"
                className="om-hero-cta"
                data-testid="home-create-card"
                onClick={() => setView("create")}
              >
                {t(locale, "landing.ctaCreate")}
              </Button>
              <button
                type="button"
                className="om-text-link"
                data-testid="landing-invite-link-btn"
                onClick={() => {
                  setInviteError(undefined);
                  setInviteOpen(true);
                }}
              >
                {t(locale, "landing.ctaInvite")}
              </button>
            </div>
          )}
        </div>

        <figure className="om-hero-media">
          <MatFrame innerClassName="om-hero-frame-inner">
            <picture>
              <source
                media="(max-width: 640px)"
                type="image/avif"
                srcSet="./hero/hero-phone-540.avif 540w, ./hero/hero-phone-720.avif 720w"
                sizes="(max-width: 640px) calc(100vw - 64px), 720px"
              />
              <source
                media="(max-width: 640px)"
                type="image/webp"
                srcSet="./hero/hero-phone-540.webp 540w, ./hero/hero-phone-720.webp 720w"
                sizes="(max-width: 640px) calc(100vw - 64px), 720px"
              />
              <source
                media="(max-width: 1023px)"
                type="image/avif"
                srcSet="./hero/hero-tablet-1200.avif 1200w"
                sizes="(max-width: 1023px) calc(100vw - 88px), 1200px"
              />
              <source
                media="(max-width: 1023px)"
                type="image/webp"
                srcSet="./hero/hero-tablet-1200.webp 1200w"
                sizes="(max-width: 1023px) calc(100vw - 88px), 1200px"
              />
              <source
                type="image/avif"
                srcSet="./hero/hero-desktop-1200.avif 1200w, ./hero/hero-desktop-1600.avif 1600w"
                sizes="(min-width: 1024px) 50vw, 100vw"
              />
              <img
                src="./hero/hero-desktop-1600.webp"
                srcSet="./hero/hero-desktop-1200.webp 1200w, ./hero/hero-desktop-1600.webp 1600w"
                sizes="(min-width: 1024px) 50vw, 100vw"
                width={1600}
                height={1000}
                fetchPriority="high"
                decoding="sync"
                alt={t(locale, "landing.heroAlt")}
                className="om-hero-img"
              />
            </picture>
          </MatFrame>
          <figcaption className="om-caption om-hero-caption">
            <span>{t(locale, "landing.heroCaptionTitle")}</span>
            <span className="om-tabular">{t(locale, "landing.heroCaptionSub")}</span>
          </figcaption>
        </figure>
      </section>

      {/* How it works — 3 alternating real product screenshot rows */}
      <section className="om-section" aria-labelledby="landing-how-h2">
        <h2 id="landing-how-h2" className="om-h2">
          {t(locale, "landing.howTitle")}
        </h2>
        <div className="om-how-list">
          <div className="om-how-row om-how-row--end">
            <div className="om-how-copy">
              <div className="om-how-copy-header">
                <span className="om-numeral" aria-hidden="true">01</span>
                <h3 className="om-h3">{t(locale, "landing.how1Title")}</h3>
              </div>
              <p className="om-body om-privacy-text">{t(locale, "landing.how1Body")}</p>
            </div>
            <div className="om-how-media">
              <MatFrame innerClassName="om-how-frame-inner">
                <FadeInShot
                  stem="how-01-look"
                  locale={locale}
                  alt={t(locale, "landing.how1Alt")}
                />
              </MatFrame>
            </div>
          </div>

          <div className="om-how-row om-how-row--start">
            <div className="om-how-copy">
              <div className="om-how-copy-header">
                <span className="om-numeral" aria-hidden="true">02</span>
                <h3 className="om-h3">{t(locale, "landing.how2Title")}</h3>
              </div>
              <p className="om-body om-privacy-text">{t(locale, "landing.how2Body")}</p>
            </div>
            <div className="om-how-media">
              <MatFrame innerClassName="om-how-frame-inner">
                <FadeInShot
                  stem="how-02-arrange"
                  locale={locale}
                  alt={t(locale, "landing.how2Alt")}
                />
              </MatFrame>
            </div>
          </div>

          <div className="om-how-row om-how-row--end">
            <div className="om-how-copy">
              <div className="om-how-copy-header">
                <span className="om-numeral" aria-hidden="true">03</span>
                <h3 className="om-h3">{t(locale, "landing.how3Title")}</h3>
              </div>
              <p className="om-body om-privacy-text">{t(locale, "landing.how3Body")}</p>
            </div>
            <div className="om-how-media">
              <MatFrame innerClassName="om-how-frame-inner">
                <FadeInShot
                  stem="how-03-walk"
                  locale={locale}
                  localized={false}
                  alt={t(locale, "landing.how3Alt")}
                />
              </MatFrame>
            </div>
          </div>
        </div>
      </section>

      {/* Privacy strip */}
      <section id="privacy-section" className="om-section" aria-labelledby="landing-privacy-h2">
        <div className="om-privacy-grid">
          <h2 id="landing-privacy-h2" className="om-h2 om-privacy-heading">
            {t(locale, "landing.privacyTitle")}
          </h2>
          <p className="om-body om-privacy-body om-privacy-text">
            {t(locale, "landing.privacyBody")}
          </p>
        </div>
      </section>

      {/* Quiet Landing Footer */}
      <footer className="om-footer">
        <nav className="om-footer-nav" aria-label="Footer">
          <a href="#privacy-section" className="om-footer-link">
            {t(locale, "landing.footerPrivacy")}
          </a>
          <button
            type="button"
            className="om-footer-link"
            onClick={() => setContactOpen(true)}
          >
            {t(locale, "landing.footerContact")}
          </button>
          <button
            type="button"
            className="om-footer-link"
            onClick={toggleLocale}
          >
            {t(locale, "landing.footerLanguage")}
          </button>
        </nav>
      </footer>

      {/* Invitation Link Dialog */}
      <Dialog
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title={t(locale, "landing.inviteDialogTitle")}
        confirmLabel={t(locale, "landing.inviteDialogSubmit")}
        cancelLabel={t(locale, "creator.uploadCancel")}
        onConfirm={submitInvite}
        testId="landing-invite-dialog"
      >
        <form className="om-invite-form" onSubmit={handleInviteSubmit}>
          <TextField
            label={t(locale, "landing.inviteDialogLabel")}
            placeholder={t(locale, "landing.inviteDialogPlaceholder")}
            hint={t(locale, "landing.inviteDialogHint")}
            error={inviteError}
            value={inviteInput}
            onChange={(e) => {
              setInviteInput(e.target.value);
              if (inviteError) setInviteError(undefined);
            }}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            enterKeyHint="go"
            data-testid="landing-invite-input"
          />
        </form>
      </Dialog>

      {/* Start Over Confirmation Dialog */}
      <Dialog
        open={startOverOpen}
        onClose={() => setStartOverOpen(false)}
        title={
          draftSummary?.hasRemotePublish
            ? t(locale, "creator.startFreshRemoteTitle")
            : t(locale, "landing.draftStartOver")
        }
        confirmLabel={
          draftSummary?.hasRemotePublish
            ? t(locale, "creator.startFreshRemoteConfirm")
            : t(locale, "landing.draftStartOver")
        }
        cancelLabel={t(locale, "creator.startFreshRemoteCancel")}
        onConfirm={() => void handleStartOver()}
        confirmLoading={clearingDraft}
        destructive
        testId="landing-start-over-dialog"
      >
        {draftSummary?.hasRemotePublish
          ? t(locale, "creator.startFreshRemoteBody")
          : t(locale, "creator.resumeSubtitle")}
      </Dialog>

      {/* Contact Dialog */}
      <Dialog
        open={contactOpen}
        onClose={() => setContactOpen(false)}
        title={t(locale, "landing.contactTitle")}
        cancelLabel={t(locale, "artwork.close")}
      >
        {t(locale, "landing.contactBody")}
      </Dialog>
    </div>
  );
}
