import type { Locale } from "@our-museum/shared";
import { t } from "@our-museum/ui";

export interface StepPurposeProps {
  locale: Locale;
  purposeText: string;
  title: string;
  onChangePurpose: (val: string) => void;
  onChangeTitle: (val: string) => void;
}

export function StepPurpose({
  locale,
  purposeText,
  title,
  onChangePurpose,
  onChangeTitle,
}: StepPurposeProps) {
  return (
    <div className="flex flex-col gap-5" data-testid="step-purpose">
      <div className="flex flex-col gap-2">
        <h2 className="text-xl sm:text-2xl font-bold m-0 leading-snug" style={{ color: "var(--om-ink)" }}>
          {t(locale, "creator.purposeHeading")}
        </h2>
        <p className="text-xs sm:text-sm m-0" style={{ color: "var(--om-ink-muted)" }}>
          {t(locale, "creator.purposeHint")}
        </p>
      </div>

      <textarea
        data-testid="creator-purpose-input"
        rows={4}
        maxLength={2000}
        value={purposeText}
        onChange={(e) => onChangePurpose(e.target.value)}
        placeholder={t(locale, "creator.purposePlaceholder")}
        className="w-full rounded-2xl p-4 text-sm sm:text-base border outline-none transition-shadow focus:ring-2"
        style={{
          background: "#ffffff",
          borderColor: "var(--om-border-soft)",
          color: "var(--om-ink)",
        }}
      />

      <label className="flex flex-col gap-1.5">
        <span className="text-xs sm:text-sm font-bold" style={{ color: "var(--om-ink)" }}>
          {t(locale, "creator.purposeTitleLabel")}
        </span>
        <input
          type="text"
          data-testid="creator-title-input"
          maxLength={80}
          value={title}
          onChange={(e) => onChangeTitle(e.target.value)}
          placeholder={t(locale, "creator.purposeTitlePlaceholder")}
          className="w-full min-h-[48px] rounded-2xl px-4 text-sm sm:text-base border outline-none focus:ring-2"
          style={{
            background: "#ffffff",
            borderColor: "var(--om-border-soft)",
            color: "var(--om-ink)",
          }}
        />
      </label>
    </div>
  );
}
