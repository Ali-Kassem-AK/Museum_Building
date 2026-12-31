import type { WallTextStyleId } from "@our-museum/shared";

/**
 * Exact typography specifications for all 11 title styles (Section 2).
 * Loads Google Fonts on demand (reusing self-hosted Amiri 700 where present)
 * and awaits `document.fonts.load()` before drawing.
 */

export interface TitleStyleFontFaceSpec {
  family: string;
  weight: number;
  style: "normal" | "italic";
  size: number;
  googleSpec: string;
  fallback: string;
  selfHosted?: boolean;
}

export interface TitleStyleFontPair {
  en: TitleStyleFontFaceSpec;
  ar: TitleStyleFontFaceSpec;
}

export const TITLE_STYLE_FONTS: Readonly<Record<WallTextStyleId, TitleStyleFontPair>> = {
  "golden-engraved": {
    en: {
      family: "Cormorant SC",
      weight: 700,
      style: "normal",
      size: 210,
      googleSpec: "Cormorant+SC:wght@700",
      fallback: 'Georgia, "Times New Roman", serif',
    },
    ar: {
      family: "Amiri",
      weight: 700,
      style: "normal",
      size: 230,
      googleSpec: "Amiri:wght@700",
      fallback: '"Traditional Arabic", Georgia, serif',
      selfHosted: true,
    },
  },
  neon: {
    en: {
      family: "Tilt Neon",
      weight: 400,
      style: "normal",
      size: 260,
      googleSpec: "Tilt+Neon",
      fallback: '"Segoe UI", system-ui, sans-serif',
    },
    ar: {
      family: "Reem Kufi",
      weight: 600,
      style: "normal",
      size: 250,
      googleSpec: "Reem+Kufi:wght@600",
      fallback: '"IBM Plex Sans Arabic", Tahoma, sans-serif',
    },
  },
  chalkboard: {
    en: {
      family: "Caveat",
      weight: 700,
      style: "normal",
      size: 290,
      googleSpec: "Caveat:wght@700",
      fallback: '"Segoe Script", cursive',
    },
    ar: {
      family: "Mirza",
      weight: 600,
      style: "normal",
      size: 270,
      googleSpec: "Mirza:wght@600",
      fallback: '"Amiri", serif',
    },
  },
  "handwritten-ink": {
    en: {
      family: "Petit Formal Script",
      weight: 400,
      style: "normal",
      size: 220,
      googleSpec: "Petit+Formal+Script",
      fallback: '"Brush Script MT", Georgia, cursive',
    },
    ar: {
      family: "Gulzar",
      weight: 400,
      style: "normal",
      size: 210,
      googleSpec: "Gulzar",
      fallback: '"Amiri", Georgia, serif',
    },
  },
  calligraphy: {
    en: {
      family: "Pinyon Script",
      weight: 400,
      style: "normal",
      size: 300,
      googleSpec: "Pinyon+Script",
      fallback: 'Georgia, "Times New Roman", cursive',
    },
    ar: {
      family: "Aref Ruqaa",
      weight: 700,
      style: "normal",
      size: 260,
      googleSpec: "Aref+Ruqaa:wght@700",
      fallback: '"Amiri", serif',
    },
  },
  "animated-brush": {
    en: {
      family: "Caveat Brush",
      weight: 400,
      style: "normal",
      size: 290,
      googleSpec: "Caveat+Brush",
      fallback: '"Segoe Script", cursive',
    },
    ar: {
      family: "Rakkas",
      weight: 400,
      style: "normal",
      size: 250,
      googleSpec: "Rakkas",
      fallback: '"Amiri", serif',
    },
  },
  "flower-wreath": {
    en: {
      family: "EB Garamond",
      weight: 600,
      style: "italic",
      size: 200,
      googleSpec: "EB+Garamond:ital,wght@1,600",
      fallback: 'Georgia, "Times New Roman", serif',
    },
    ar: {
      family: "Scheherazade New",
      weight: 700,
      style: "normal",
      size: 230,
      googleSpec: "Scheherazade+New:wght@700",
      fallback: '"Amiri", serif',
    },
  },
  "string-lights": {
    en: {
      family: "Fraunces",
      weight: 600,
      style: "normal",
      size: 220,
      googleSpec: "Fraunces:opsz,wght@9..144,600",
      fallback: 'Georgia, serif',
    },
    ar: {
      family: "El Messiri",
      weight: 600,
      style: "normal",
      size: 230,
      googleSpec: "El+Messiri:wght@600",
      fallback: '"IBM Plex Sans Arabic", sans-serif',
    },
  },
  balloons: {
    en: {
      family: "Baloo 2",
      weight: 700,
      style: "normal",
      size: 230,
      googleSpec: "Baloo+2:wght@700",
      fallback: '"Inter", system-ui, sans-serif',
    },
    ar: {
      family: "Baloo Bhaijaan 2",
      weight: 700,
      style: "normal",
      size: 220,
      googleSpec: "Baloo+Bhaijaan+2:wght@700",
      fallback: '"IBM Plex Sans Arabic", sans-serif',
    },
  },
  "carved-stone": {
    en: {
      family: "Marcellus",
      weight: 400,
      style: "normal",
      size: 210,
      googleSpec: "Marcellus",
      fallback: 'Georgia, "Times New Roman", serif',
    },
    ar: {
      family: "Noto Naskh Arabic",
      weight: 700,
      style: "normal",
      size: 200,
      googleSpec: "Noto+Naskh+Arabic:wght@700",
      fallback: '"Amiri", serif',
    },
  },
  confetti: {
    en: {
      family: "Lilita One",
      weight: 400,
      style: "normal",
      size: 250,
      googleSpec: "Lilita+One",
      fallback: 'Impact, "Arial Black", sans-serif',
    },
    ar: {
      family: "Lalezar",
      weight: 400,
      style: "normal",
      size: 260,
      googleSpec: "Lalezar",
      fallback: '"IBM Plex Sans Arabic", sans-serif',
    },
  },
};

const FONT_TIMEOUT_MS = 4_500;
const loadedKeys = new Set<string>();
const inFlight = new Map<string, Promise<boolean>>();
const linkPromises = new Map<string, Promise<void>>();

function fontKey(spec: TitleStyleFontFaceSpec): string {
  return `${spec.family}|${spec.style}|${spec.weight}`;
}

export function getTitleStyleFontSpec(
  styleId: WallTextStyleId,
  isArabic: boolean,
): TitleStyleFontFaceSpec {
  const pair = TITLE_STYLE_FONTS[styleId] ?? TITLE_STYLE_FONTS["golden-engraved"];
  return isArabic ? pair.ar : pair.en;
}

export function formatCssFontFamily(spec: TitleStyleFontFaceSpec): string {
  return `"${spec.family}", ${spec.fallback}`;
}

function ensureGoogleFontsLink(specs: readonly TitleStyleFontFaceSpec[]): Promise<void> {
  if (typeof document === "undefined" || !document.head) return Promise.resolve();
  const toInject: TitleStyleFontFaceSpec[] = [];
  const waitList: Promise<void>[] = [];

  for (const spec of specs) {
    if (spec.selfHosted) continue;
    const existing = linkPromises.get(spec.googleSpec);
    if (existing) {
      waitList.push(existing);
    } else {
      toInject.push(spec);
    }
  }

  if (toInject.length > 0) {
    const query = toInject.map((s) => `family=${s.googleSpec}`).join("&");
    const href = `https://fonts.googleapis.com/css2?${query}&display=swap`;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.dataset.titleStyleFonts = toInject.map((s) => s.family).join(",");
    link.href = href;

    const batchPromise = new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        resolve();
      };
      if (typeof link.addEventListener === "function") {
        link.addEventListener("load", finish, { once: true });
        link.addEventListener("error", finish, { once: true });
        globalThis.setTimeout(finish, FONT_TIMEOUT_MS);
      } else {
        finish();
      }
    });

    for (const s of toInject) {
      linkPromises.set(s.googleSpec, batchPromise);
    }
    document.head.appendChild(link);
    waitList.push(batchPromise);
  }

  return waitList.length === 0 ? Promise.resolve() : Promise.all(waitList).then(() => undefined);
}

export function ensureTitleStyleFontLoaded(
  styleId: WallTextStyleId,
  isArabic: boolean,
): Promise<boolean> {
  const spec = getTitleStyleFontSpec(styleId, isArabic);
  const key = fontKey(spec);
  if (loadedKeys.has(key)) return Promise.resolve(true);
  const pending = inFlight.get(key);
  if (pending) return pending;

  const linkReady = ensureGoogleFontsLink([spec]);

  if (typeof document === "undefined" || !("fonts" in document) || !document.fonts) {
    return Promise.resolve(false);
  }

  const descriptor = `${spec.style} ${spec.weight} 48px "${spec.family}"`;
  const sample = isArabic ? "ذكريات أهلاً" : "Memories";

  const promise = linkReady
    .then(() =>
      Promise.race([
        document.fonts.load(descriptor, sample).then((faces) => faces.length > 0),
        new Promise<boolean>((resolve) => {
          globalThis.setTimeout(() => resolve(false), FONT_TIMEOUT_MS);
        }),
      ]),
    )
    .then((ok) => {
      if (ok) loadedKeys.add(key);
      return ok;
    })
    .catch(() => false)
    .finally(() => {
      inFlight.delete(key);
    });

  inFlight.set(key, promise);
  return promise;
}

export function preloadAllTitleStyleFonts(isArabic: boolean): Promise<boolean[]> {
  const ids = Object.keys(TITLE_STYLE_FONTS) as WallTextStyleId[];
  const specs = ids.map((id) => getTitleStyleFontSpec(id, isArabic));
  ensureGoogleFontsLink(specs);
  return Promise.all(ids.map((id) => ensureTitleStyleFontLoaded(id, isArabic)));
}
