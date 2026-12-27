import type { WallTextStyleId } from "@our-museum/shared";
import type { TitleStyleDefinition } from "./types.js";
import { goldenEngravedStyle } from "./styles/goldenEngraved.js";
import { neonGlowStyle } from "./styles/neonGlow.js";
import { chalkboardStyle } from "./styles/chalkboard.js";
import { handwrittenInkStyle } from "./styles/handwrittenInk.js";
import { calligraphyStyle } from "./styles/calligraphy.js";
import { animatedBrushStyle } from "./styles/animatedBrush.js";
import { flowerWreathStyle } from "./styles/flowerWreath.js";
import { stringLightsStyle } from "./styles/stringLights.js";
import { festiveBalloonsStyle } from "./styles/festiveBalloons.js";
import { carvedStoneStyle } from "./styles/carvedStone.js";
import { createPendingStyleStub } from "./styles/placeholderStyle.js";

const REGISTRY: Readonly<Record<WallTextStyleId, TitleStyleDefinition>> = {
  "golden-engraved": goldenEngravedStyle,
  neon: neonGlowStyle,
  chalkboard: chalkboardStyle,
  "handwritten-ink": handwrittenInkStyle,
  calligraphy: calligraphyStyle,
  "animated-brush": animatedBrushStyle,
  "flower-wreath": flowerWreathStyle,
  "string-lights": stringLightsStyle,
  balloons: festiveBalloonsStyle,
  "carved-stone": carvedStoneStyle,
  confetti: createPendingStyleStub("confetti", "#0F4C5C", "#FFF8E7"),
};

export function getTitleStyleDefinition(styleId: string): TitleStyleDefinition {
  return REGISTRY[styleId as WallTextStyleId] ?? REGISTRY["golden-engraved"];
}
