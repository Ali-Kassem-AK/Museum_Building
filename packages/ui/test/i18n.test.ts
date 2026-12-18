import { describe, expect, it } from "vitest";
import { ar, en, getDirection, t } from "../src/i18n/index.js";

describe("@our-museum/ui i18n", () => {
  it("keeps English and Arabic message keys strictly aligned", () => {
    const enKeys = Object.keys(en).sort();
    const arKeys = Object.keys(ar).sort();
    expect(arKeys).toEqual(enKeys);
    for (const key of enKeys) {
      expect(en[key as keyof typeof en].trim().length).toBeGreaterThan(0);
      expect(ar[key as keyof typeof ar].trim().length).toBeGreaterThan(0);
    }
  });

  it("returns RTL for Arabic and LTR for English", () => {
    expect(getDirection("ar")).toBe("rtl");
    expect(getDirection("en")).toBe("ltr");
  });

  it("interpolates template variables", () => {
    expect(t("en", "spikeB.playersOnline", { count: 2 })).toBe("Visitors here: 2/2");
    expect(t("ar", "spikeB.playersOnline", { count: 1 })).toContain("1/2");
  });
});
