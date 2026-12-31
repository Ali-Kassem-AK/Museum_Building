import { t } from "@our-museum/ui";
import { useAppStore } from "../store.js";

const CONTACT_EMAIL = "johan.liebert.the.monster.anywhere@gmail.com";

/**
 * Public Privacy page (`/privacy`) — no sign-in required.
 * Normal header + one left-aligned 640px column (16px phone side padding + safe area),
 * existing design tokens and self-hosted fonts, light/dark, EN/AR, zero cards, icons or images.
 */
export function PrivacyPage() {
  const locale = useAppStore((s) => s.locale);

  return (
    <div className="gal-page" data-testid="privacy-page">
      <div className="gal-container">
        <div className="gal-page-head">
          <h1 tabIndex={-1} className="gal-title-page gal-focusable-h1">
            {t(locale, "privacy.title")}
          </h1>
        </div>

        <div className="gal-settings-col">
          <section className="gal-settings-section" aria-labelledby="privacy-what-h2">
            <h2 id="privacy-what-h2" className="gal-title-section">
              {t(locale, "privacy.whatHeading")}
            </h2>
            <ul className="gal-privacy-list">
              <li className="gal-body">
                <strong className="gal-privacy-lead">{t(locale, "privacy.whatAccountLabel")}: </strong>
                {t(locale, "privacy.whatAccountBody")}
              </li>
              <li className="gal-body">
                <strong className="gal-privacy-lead">{t(locale, "privacy.whatSessionsLabel")}: </strong>
                {t(locale, "privacy.whatSessionsBody")}
              </li>
              <li className="gal-body">
                <strong className="gal-privacy-lead">{t(locale, "privacy.whatMuseumsLabel")}: </strong>
                {t(locale, "privacy.whatMuseumsBody")}
              </li>
              <li className="gal-body">
                <strong className="gal-privacy-lead">{t(locale, "privacy.whatSharingLabel")}: </strong>
                {t(locale, "privacy.whatSharingBody")}
              </li>
              <li className="gal-body">
                <strong className="gal-privacy-lead">{t(locale, "privacy.whatGuestbookLabel")}: </strong>
                {t(locale, "privacy.whatGuestbookBody")}
              </li>
              <li className="gal-body">
                <strong className="gal-privacy-lead">{t(locale, "privacy.whatLiveLabel")}: </strong>
                {t(locale, "privacy.whatLiveBody")}
              </li>
            </ul>
          </section>

          <section className="gal-settings-section" aria-labelledby="privacy-why-h2">
            <h2 id="privacy-why-h2" className="gal-title-section">
              {t(locale, "privacy.whyHeading")}
            </h2>
            <p className="gal-body">{t(locale, "privacy.whyBody")}</p>
          </section>

          <section className="gal-settings-section" aria-labelledby="privacy-services-h2">
            <h2 id="privacy-services-h2" className="gal-title-section">
              {t(locale, "privacy.servicesHeading")}
            </h2>
            <ul className="gal-privacy-list">
              <li className="gal-body">
                <strong className="gal-privacy-lead">{t(locale, "privacy.svcCloudflareLabel")}: </strong>
                {t(locale, "privacy.svcCloudflareBody")}
              </li>
              <li className="gal-body">
                <strong className="gal-privacy-lead">{t(locale, "privacy.svcHfLabel")}: </strong>
                {t(locale, "privacy.svcHfBody")}
              </li>
              <li className="gal-body">
                <strong className="gal-privacy-lead">{t(locale, "privacy.svcGroqLabel")}: </strong>
                {t(locale, "privacy.svcGroqBody")}
              </li>
              <li className="gal-body">
                <strong className="gal-privacy-lead">{t(locale, "privacy.svcLivekitLabel")}: </strong>
                {t(locale, "privacy.svcLivekitBody")}
              </li>
              <li className="gal-body">
                <strong className="gal-privacy-lead">{t(locale, "privacy.svcGoogleLabel")}: </strong>
                {t(locale, "privacy.svcGoogleBody")}
              </li>
              <li className="gal-body">
                <strong className="gal-privacy-lead">{t(locale, "privacy.svcGithubLabel")}: </strong>
                {t(locale, "privacy.svcGithubBody")}
              </li>
            </ul>
          </section>

          <section className="gal-settings-section" aria-labelledby="privacy-cookies-h2">
            <h2 id="privacy-cookies-h2" className="gal-title-section">
              {t(locale, "privacy.cookiesHeading")}
            </h2>
            <p className="gal-body">{t(locale, "privacy.cookiesBody")}</p>
          </section>

          <section className="gal-settings-section" aria-labelledby="privacy-retention-h2">
            <h2 id="privacy-retention-h2" className="gal-title-section">
              {t(locale, "privacy.retentionHeading")}
            </h2>
            <ul className="gal-privacy-list">
              <li className="gal-body">{t(locale, "privacy.retentionKeep")}</li>
              <li className="gal-body">{t(locale, "privacy.retentionMuseum")}</li>
              <li className="gal-body">{t(locale, "privacy.retentionAccount")}</li>
              <li className="gal-body">{t(locale, "privacy.retentionAutoCleanup")}</li>
              <li className="gal-body">{t(locale, "privacy.retentionBackups")}</li>
            </ul>
          </section>

          <section className="gal-settings-section" aria-labelledby="privacy-contact-h2">
            <h2 id="privacy-contact-h2" className="gal-title-section">
              {t(locale, "privacy.contactHeading")}
            </h2>
            <p className="gal-body">
              {t(locale, "privacy.contactBody")}{" "}
              <a
                href={`mailto:${CONTACT_EMAIL}`}
                className="gal-inline-link"
                dir="ltr"
                data-testid="privacy-contact-email"
              >
                {CONTACT_EMAIL}
              </a>
              .
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
