import {
  type CSSProperties,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Check, X } from "lucide-react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import {
  AVATAR_DISPLAY_NAME_MAX,
  AVATAR_HAIR_COLOR_OPTIONS,
  AVATAR_OUTFIT_COLOR_OPTIONS,
  AVATAR_SKIN_OPTIONS,
  createAvatarFromPreset,
  getDefaultAvatarAppearance,
  getHairStylesForBase,
  getOutfitsForBase,
  getPresetsForBase,
  resolveAvatarAppearance,
  sanitizeAvatarDisplayName,
  switchAvatarBase,
  type AvatarBase,
  type Locale,
  type ResolvedAvatarAppearance,
} from "@our-museum/shared";
import { Button, SegmentedControl, Tabs, TextField, t } from "@our-museum/ui";
import { resolvePublicAssetUrl } from "../lib/publicAssetUrl.js";
import { AvatarFigure } from "./AvatarFigure.js";
import { HairStyleThumb, OutfitStyleThumb } from "./avatarStyleThumbs.js";
import "./avatar.css";

export type CustomizerTabId = "presets" | "skin" | "hair" | "outfit";

export interface CharacterCustomizerProps {
  locale: Locale;
  mode: "creator" | "guest";
  initialValue: ResolvedAvatarAppearance;
  subtitle?: string;
  onConfirm: (appearance: ResolvedAvatarAppearance) => void;
  onClose?: () => void;
  /** Optional heading ref for focus management in GuestVisitView. */
  headingRef?: MutableRefObject<HTMLHeadingElement | null>;
}

const LIGHT_SWATCH_HEXES = new Set([
  "#F6D9C4",
  "#EBC2A0",
  "#DDA87E",
  "#D9BE86",
  "#F2EEE6",
  "#C9B79C",
  "#B98B4E",
]);

function checkWebGlAvailable(): boolean {
  if (typeof document === "undefined" || typeof window === "undefined") return false;
  try {
    const canvas = document.createElement("canvas");
    const ctx =
      canvas.getContext("webgl2", { failIfMajorPerformanceCaveat: false }) ||
      canvas.getContext("webgl", { failIfMajorPerformanceCaveat: false });
    if (!ctx) return false;
    const ext = (ctx as WebGLRenderingContext).getExtension("WEBGL_lose_context");
    ext?.loseContext();
    return true;
  } catch {
    return false;
  }
}

interface TurntableSceneProps {
  appearance: ResolvedAvatarAppearance;
  tab: CustomizerTabId;
  yawRef: MutableRefObject<number>;
  reducedMotion: boolean;
}

const CAMERA_TARGETS: Record<"full" | "head", { pos: [number, number, number]; look: [number, number, number] }> = {
  full: { pos: [0, 0.98, 3.05], look: [0, 0.86, 0] },
  head: { pos: [0, 1.5, 1.24], look: [0, 1.46, 0] },
};

function TurntableScene({ appearance, tab, yawRef, reducedMotion }: TurntableSceneProps) {
  const { camera } = useThree();
  const pivotRef = useRef<THREE.Group>(null);
  const animRef = useRef({
    active: false,
    elapsed: 0,
    fromPos: new THREE.Vector3(0, 0.98, 3.05),
    fromLook: new THREE.Vector3(0, 0.86, 0),
    curLook: new THREE.Vector3(0, 0.86, 0),
    toPos: new THREE.Vector3(0, 0.98, 3.05),
    toLook: new THREE.Vector3(0, 0.86, 0),
  });

  const focusKey = tab === "skin" || tab === "hair" ? "head" : "full";
  const heightOffset = appearance.base === "female" ? -0.025 : 0;

  useEffect(() => {
    const target = CAMERA_TARGETS[focusKey];
    const anim = animRef.current;
    anim.fromPos.copy(camera.position);
    anim.fromLook.copy(anim.curLook);
    anim.toPos.set(target.pos[0], target.pos[1] + heightOffset, target.pos[2]);
    anim.toLook.set(target.look[0], target.look[1] + heightOffset, target.look[2]);
    if (reducedMotion) {
      camera.position.copy(anim.toPos);
      anim.curLook.copy(anim.toLook);
      camera.lookAt(anim.curLook);
      anim.active = false;
      return;
    }
    anim.elapsed = 0;
    anim.active = true;
  }, [camera, focusKey, heightOffset, reducedMotion]);

  useFrame((_, delta) => {
    const dt = Math.min(0.05, delta);
    if (pivotRef.current) {
      pivotRef.current.rotation.y = yawRef.current;
    }

    const anim = animRef.current;
    if (anim.active) {
      anim.elapsed += dt;
      const rawT = Math.min(1, anim.elapsed / 0.3);
      // Smooth cubic ease-out over 300 ms
      const eased = 1 - Math.pow(1 - rawT, 3);
      camera.position.lerpVectors(anim.fromPos, anim.toPos, eased);
      anim.curLook.lerpVectors(anim.fromLook, anim.toLook, eased);
      camera.lookAt(anim.curLook);
      if (rawT >= 1) anim.active = false;
    } else {
      camera.lookAt(anim.curLook);
    }
  });

  return (
    <>
      <color attach="background" args={["#F7F4EE"]} />
      <ambientLight intensity={1.1} color="#FFFBF4" />
      <directionalLight position={[2.4, 3.6, 2.8]} intensity={0.95} color="#FFF6E8" />
      <directionalLight position={[-2.2, 2.0, 1.6]} intensity={0.45} color="#E6EEF7" />
      <group ref={pivotRef}>
        <AvatarFigure appearance={appearance} showBlobShadow />
      </group>
    </>
  );
}

/**
 * Character Customizer Screen (Section 7.4):
 * Shared by Creator (Step 7 Share & Walk Menu "Your character") and Guest entry.
 * Single WebGL context disposed on leave, with automatic static WebP fallback.
 */
export function CharacterCustomizer({
  locale,
  mode,
  initialValue,
  subtitle,
  onConfirm,
  onClose,
  headingRef,
}: CharacterCustomizerProps) {
  const [draft, setDraft] = useState<ResolvedAvatarAppearance>(() =>
    resolveAvatarAppearance(initialValue, initialValue.base),
  );
  const [nameInput, setNameInput] = useState<string>(initialValue.displayName ?? "");
  const [tab, setTab] = useState<CustomizerTabId>("presets");
  const [webglOk, setWebglOk] = useState<boolean>(() => checkWebGlAvailable());
  const [previewFading, setPreviewFading] = useState(false);
  const firstRenderRef = useRef(true);
  const appearanceSig = `${draft.base}|${draft.skinTone}|${draft.hairStyleId}|${draft.hairColor}|${draft.outfitId}|${draft.outfitColor}|${draft.hijabColor ?? ""}`;

  useEffect(() => {
    if (firstRenderRef.current) {
      firstRenderRef.current = false;
      return;
    }
    setPreviewFading(true);
    const id = window.setTimeout(() => setPreviewFading(false), 160);
    return () => window.clearTimeout(id);
  }, [appearanceSig]);
  const yawRef = useRef<number>(0.24);
  const dragRef = useRef<{ active: boolean; lastX: number; pointerId: number | null }>({
    active: false,
    lastX: 0,
    pointerId: null,
  });

  const reducedMotion = useMemo(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }, []);

  const presets = useMemo(() => getPresetsForBase(draft.base), [draft.base]);
  const hairStyles = useMemo(() => getHairStylesForBase(draft.base), [draft.base]);
  const outfits = useMemo(() => getOutfitsForBase(draft.base), [draft.base]);

  const handleBaseChange = useCallback((nextBase: AvatarBase) => {
    setDraft((prev) => switchAvatarBase(prev, nextBase));
  }, []);

  const handleReset = useCallback(() => {
    const defaults = getDefaultAvatarAppearance(draft.base);
    setDraft(defaults);
    setNameInput("");
    yawRef.current = 0.24;
  }, [draft.base]);

  const handleConfirm = useCallback(() => {
    const cleanName = sanitizeAvatarDisplayName(nameInput).slice(0, AVATAR_DISPLAY_NAME_MAX);
    const finalized: ResolvedAvatarAppearance = {
      ...draft,
      ...(cleanName ? { displayName: cleanName } : { displayName: undefined }),
    };
    onConfirm(finalized);
  }, [draft, nameInput, onConfirm]);

  const handleStagePointerDown = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    dragRef.current = { active: true, lastX: e.clientX, pointerId: e.pointerId };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic pointer events may not support capture
    }
  }, []);

  const handleStagePointerMove = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.lastX;
    dragRef.current.lastX = e.clientX;
    yawRef.current += dx * 0.012;
  }, []);

  const handleStagePointerUp = useCallback(() => {
    dragRef.current.active = false;
    dragRef.current.pointerId = null;
  }, []);

  const handleStageKeyDown = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      yawRef.current -= 0.28;
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      yawRef.current += 0.28;
    }
  }, []);

  const fallbackImg = resolvePublicAssetUrl(
    draft.base === "male" ? "characters/male.webp" : "characters/female.webp",
  );

  return (
    <section
      className="om-avatar-screen"
      dir={locale === "ar" ? "rtl" : "ltr"}
      data-testid="character-customizer"
    >
      {/* Top header (creator modal / sheet or guest title) */}
      <header className="om-avatar-header">
        <div className="om-avatar-header-copy">
          <h1
            ref={headingRef}
            tabIndex={-1}
            className="om-h2 om-h1-focusable"
          >
            {t(locale, "avatar.yourCharacter")}
          </h1>
          <p className="om-small om-avatar-muted">
            {subtitle ?? t(locale, "avatar.subtitle")}
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            className="om-avatar-close-btn"
            onClick={onClose}
            aria-label={t(locale, "avatar.close")}
            data-testid="avatar-close-btn"
          >
            <X size={20} strokeWidth={1.5} aria-hidden="true" />
          </button>
        )}
      </header>

      {/* Main split: start half = 3D turntable preview (45% height on phone), end half = controls */}
      <div className="om-avatar-layout">
        <div
          className="om-avatar-stage"
          role="region"
          tabIndex={0}
          aria-label={t(locale, "avatar.dragHint")}
          data-testid="avatar-turntable-stage"
          onPointerDown={handleStagePointerDown}
          onPointerMove={handleStagePointerMove}
          onPointerUp={handleStagePointerUp}
          onPointerCancel={handleStagePointerUp}
          onKeyDown={handleStageKeyDown}
        >
          <div className={previewFading ? "om-avatar-stage-inner om-avatar-stage-inner--fade" : "om-avatar-stage-inner"}>
          {webglOk ? (
            <Canvas
              dpr={[1, 1.5]}
              camera={{ position: [0, 0.98, 3.05], fov: 36, near: 0.1, far: 30 }}
              gl={{ antialias: true, powerPreference: "low-power" }}
              onCreated={({ gl }) => {
                const handleContextLost = (ev: Event) => {
                  ev.preventDefault();
                  setWebglOk(false);
                };
                gl.domElement.addEventListener("webglcontextlost", handleContextLost, {
                  once: true,
                });
              }}
            >
              <TurntableScene
                appearance={draft}
                tab={tab}
                yawRef={yawRef}
                reducedMotion={reducedMotion}
              />
            </Canvas>
          ) : (
            <div className="om-avatar-fallback" data-testid="avatar-static-fallback">
              <img
                src={fallbackImg}
                alt={t(locale, draft.base === "male" ? "avatar.baseMale" : "avatar.baseFemale")}
                className="om-avatar-fallback-img"
              />
              <p className="om-caption om-avatar-muted">{t(locale, "avatar.fallbackNotice")}</p>
            </div>
          )}
          </div>
          <span className="om-avatar-drag-hint om-caption">{t(locale, "avatar.dragHint")}</span>
        </div>

        <div className="om-avatar-controls">
          <div className="om-avatar-controls-scroll">
            {/* Base toggle: Male | Female */}
            <div className="om-avatar-base-row">
              <SegmentedControl<AvatarBase>
                ariaLabel={t(locale, "avatar.baseLabel")}
                value={draft.base}
                onChange={handleBaseChange}
                options={[
                  {
                    value: "male",
                    label: t(locale, "avatar.baseMale"),
                    testId: mode === "guest" ? "guest-char-male" : "avatar-base-male",
                  },
                  {
                    value: "female",
                    label: t(locale, "avatar.baseFemale"),
                    testId: mode === "guest" ? "guest-char-female" : "avatar-base-female",
                  },
                ]}
              />
            </div>

            {/* Tabs: Presets | Skin | Hair | Outfit */}
            <Tabs<CustomizerTabId>
              ariaLabel={t(locale, "avatar.yourCharacter")}
              value={tab}
              onChange={setTab}
              items={[
                { value: "presets", label: t(locale, "avatar.tabPresets"), testId: "avatar-tab-presets" },
                { value: "skin", label: t(locale, "avatar.tabSkin"), testId: "avatar-tab-skin" },
                { value: "hair", label: t(locale, "avatar.tabHair"), testId: "avatar-tab-hair" },
                { value: "outfit", label: t(locale, "avatar.tabOutfit"), testId: "avatar-tab-outfit" },
              ]}
            />

            {/* Tab panels */}
            <div className="om-avatar-panel" role="tabpanel" data-testid={`avatar-panel-${tab}`}>
              {tab === "presets" && (
                <div className="om-avatar-preset-grid">
                  {presets.map((preset) => {
                    const selected =
                      draft.skinTone === preset.skinTone &&
                      draft.hairStyleId === preset.hairStyleId &&
                      draft.hairColor === preset.hairColor &&
                      draft.outfitId === preset.outfitId &&
                      draft.outfitColor === preset.outfitColor &&
                      (preset.hairStyleId !== "f-hijab" ||
                        draft.hijabColor === (preset.hijabColor ?? preset.outfitColor));
                    const label = locale === "ar" ? preset.name.ar : preset.name.en;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        aria-pressed={selected}
                        data-testid={`avatar-preset-${preset.id}`}
                        className={`om-avatar-tile om-avatar-preset-tile${selected ? " is-selected" : ""}`}
                        onClick={() =>
                          setDraft((prev) => createAvatarFromPreset(preset.id, prev.displayName))
                        }
                      >
                        <span className="om-avatar-preset-dots" aria-hidden="true">
                          <span
                            className="om-avatar-mini-dot"
                            style={{ "--om-swatch": preset.skinTone } as CSSProperties}
                          />
                          <span
                            className="om-avatar-mini-dot"
                            style={{ "--om-swatch": preset.hairColor } as CSSProperties}
                          />
                          <span
                            className="om-avatar-mini-dot"
                            style={{ "--om-swatch": preset.outfitColor } as CSSProperties}
                          />
                        </span>
                        <span className="om-avatar-tile-label">{label}</span>
                        {selected && (
                          <Check
                            size={14}
                            strokeWidth={2}
                            className="om-avatar-tile-check"
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {tab === "skin" && (
                <div className="om-avatar-group">
                  <p className="om-caption om-avatar-group-label">
                    {t(locale, "avatar.skinToneLabel")}
                  </p>
                  <div className="om-avatar-swatch-grid" role="radiogroup" aria-label={t(locale, "avatar.skinToneLabel")}>
                    {AVATAR_SKIN_OPTIONS.map((opt) => {
                      const selected = draft.skinTone === opt.hex;
                      const isLight = LIGHT_SWATCH_HEXES.has(opt.hex);
                      return (
                        <button
                          key={opt.hex}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          aria-label={locale === "ar" ? opt.name.ar : opt.name.en}
                          data-testid={`avatar-skin-${opt.hex.slice(1)}`}
                          className={`om-avatar-swatch${selected ? " is-selected" : ""}${isLight ? " is-light" : ""}`}
                          style={{ "--om-swatch": opt.hex } as CSSProperties}
                          onClick={() => setDraft((prev) => ({ ...prev, skinTone: opt.hex }))}
                        >
                          {selected && <Check size={16} strokeWidth={2.2} aria-hidden="true" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {tab === "hair" && (
                <>
                  <div className="om-avatar-group">
                    <p className="om-caption om-avatar-group-label">
                      {t(locale, "avatar.hairStyleLabel")}
                    </p>
                    <div className="om-avatar-style-grid" role="radiogroup" aria-label={t(locale, "avatar.hairStyleLabel")}>
                      {hairStyles.map((style) => {
                        const selected = draft.hairStyleId === style.id;
                        return (
                          <button
                            key={style.id}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            data-testid={`avatar-hair-style-${style.id}`}
                            className={`om-avatar-tile${selected ? " is-selected" : ""}`}
                            onClick={() =>
                              setDraft((prev) => ({ ...prev, hairStyleId: style.id }))
                            }
                          >
                            <HairStyleThumb id={style.id} />
                            <span className="om-avatar-tile-label">
                              {locale === "ar" ? style.name.ar : style.name.en}
                            </span>
                            {selected && (
                              <Check
                                size={14}
                                strokeWidth={2}
                                className="om-avatar-tile-check"
                                aria-hidden="true"
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {draft.hairStyleId === "f-hijab" ? (
                    <div className="om-avatar-group">
                      <p className="om-caption om-avatar-group-label">
                        {t(locale, "avatar.hijabColorLabel")}
                      </p>
                      <div
                        className="om-avatar-swatch-grid"
                        role="radiogroup"
                        aria-label={t(locale, "avatar.hijabColorLabel")}
                      >
                        {AVATAR_OUTFIT_COLOR_OPTIONS.map((opt) => {
                          const selected = draft.hijabColor === opt.hex;
                          const isLight = LIGHT_SWATCH_HEXES.has(opt.hex);
                          return (
                            <button
                              key={opt.hex}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              aria-label={locale === "ar" ? opt.name.ar : opt.name.en}
                              data-testid={`avatar-hijab-color-${opt.hex.slice(1)}`}
                              className={`om-avatar-swatch${selected ? " is-selected" : ""}${isLight ? " is-light" : ""}`}
                              style={{ "--om-swatch": opt.hex } as CSSProperties}
                              onClick={() =>
                                setDraft((prev) => ({ ...prev, hijabColor: opt.hex }))
                              }
                            >
                              {selected && <Check size={16} strokeWidth={2.2} aria-hidden="true" />}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    <div className="om-avatar-group">
                      <p className="om-caption om-avatar-group-label">
                        {t(locale, "avatar.hairColorLabel")}
                      </p>
                      <div
                        className="om-avatar-swatch-grid"
                        role="radiogroup"
                        aria-label={t(locale, "avatar.hairColorLabel")}
                      >
                        {AVATAR_HAIR_COLOR_OPTIONS.map((opt) => {
                          const selected = draft.hairColor === opt.hex;
                          const isLight = LIGHT_SWATCH_HEXES.has(opt.hex);
                          return (
                            <button
                              key={opt.hex}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              aria-label={locale === "ar" ? opt.name.ar : opt.name.en}
                              data-testid={`avatar-hair-color-${opt.hex.slice(1)}`}
                              className={`om-avatar-swatch${selected ? " is-selected" : ""}${isLight ? " is-light" : ""}`}
                              style={{ "--om-swatch": opt.hex } as CSSProperties}
                              onClick={() =>
                                setDraft((prev) => ({ ...prev, hairColor: opt.hex }))
                              }
                            >
                              {selected && <Check size={16} strokeWidth={2.2} aria-hidden="true" />}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </>
              )}

              {tab === "outfit" && (
                <>
                  <div className="om-avatar-group">
                    <p className="om-caption om-avatar-group-label">
                      {t(locale, "avatar.outfitStyleLabel")}
                    </p>
                    <div
                      className="om-avatar-style-grid"
                      role="radiogroup"
                      aria-label={t(locale, "avatar.outfitStyleLabel")}
                    >
                      {outfits.map((outfit) => {
                        const selected = draft.outfitId === outfit.id;
                        return (
                          <button
                            key={outfit.id}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            data-testid={`avatar-outfit-style-${outfit.id}`}
                            className={`om-avatar-tile${selected ? " is-selected" : ""}`}
                            onClick={() =>
                              setDraft((prev) => ({ ...prev, outfitId: outfit.id }))
                            }
                          >
                            <OutfitStyleThumb id={outfit.id} />
                            <span className="om-avatar-tile-label">
                              {locale === "ar" ? outfit.name.ar : outfit.name.en}
                            </span>
                            {selected && (
                              <Check
                                size={14}
                                strokeWidth={2}
                                className="om-avatar-tile-check"
                                aria-hidden="true"
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="om-avatar-group">
                    <p className="om-caption om-avatar-group-label">
                      {t(locale, "avatar.outfitColorLabel")}
                    </p>
                    <div
                      className="om-avatar-swatch-grid"
                      role="radiogroup"
                      aria-label={t(locale, "avatar.outfitColorLabel")}
                    >
                      {AVATAR_OUTFIT_COLOR_OPTIONS.map((opt) => {
                        const selected = draft.outfitColor === opt.hex;
                        const isLight = LIGHT_SWATCH_HEXES.has(opt.hex);
                        return (
                          <button
                            key={opt.hex}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            aria-label={locale === "ar" ? opt.name.ar : opt.name.en}
                            data-testid={`avatar-outfit-color-${opt.hex.slice(1)}`}
                            className={`om-avatar-swatch${selected ? " is-selected" : ""}${isLight ? " is-light" : ""}`}
                            style={{ "--om-swatch": opt.hex } as CSSProperties}
                            onClick={() =>
                              setDraft((prev) => ({ ...prev, outfitColor: opt.hex }))
                            }
                          >
                            {selected && <Check size={16} strokeWidth={2.2} aria-hidden="true" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Optional display name field (max 24 chars) */}
            <div className="om-avatar-name-row">
              <TextField
                label={t(locale, "avatar.nameLabel")}
                placeholder={t(locale, "avatar.namePlaceholder")}
                hint={t(locale, "avatar.nameHint")}
                maxLength={AVATAR_DISPLAY_NAME_MAX}
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value.slice(0, AVATAR_DISPLAY_NAME_MAX))}
                data-testid="avatar-name-input"
              />
            </div>
          </div>

          {/* Sticky footer actions */}
          <footer className="om-avatar-footer">
            <Button
              variant="secondary"
              size="lg"
              data-testid="avatar-reset-btn"
              onClick={handleReset}
            >
              {t(locale, "avatar.reset")}
            </Button>
            <Button
              variant="primary"
              size="lg"
              data-testid={mode === "guest" ? "guest-enter-3d-btn" : "avatar-save-btn"}
              onClick={handleConfirm}
              className="om-avatar-confirm-btn"
            >
              {mode === "guest" ? t(locale, "avatar.enterMuseum") : t(locale, "avatar.save")}
            </Button>
          </footer>
        </div>
      </div>
    </section>
  );
}
