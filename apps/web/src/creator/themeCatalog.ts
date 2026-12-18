import { ThemePackSchema, type Occasion, type ThemePack } from "@our-museum/shared";

/**
 * Data-driven theme pack catalog conforming strictly to @our-museum/shared ThemePackSchema.
 * Phase 9 will expand this catalog to 12-15 external JSON/asset packs without changing wizard code.
 */

const RAW_THEME_PACKS: readonly ThemePack[] = [
  {
    schemaVersion: "1.0.0",
    themeId: "cherry-blossom-garden",
    version: "0.1.0",
    name: { en: "Cherry Blossom Garden", ar: "حديقة أزهار الكرز" },
    description: {
      en: "A soft pink pavilion with warm spring light. Gentle, romantic, and calm.",
      ar: "جناح وردي ناعم مع ضوء ربيعي دافئ. هادئ ورومانسي.",
    },
    category: "dreamy",
    tags: ["romantic", "spring", "soft", "pink", "calm", "love", "gentle", "flowers"],
    occasions: ["valentine", "anniversary", "birthday", "wedding", "missYou"],
    previewAssetId: "preview",
    palette: {
      primary: "#F4A6B7",
      secondary: "#FFD9E2",
      accent: "#E86A8A",
      wall: "#FFF4F7",
      floor: "#E9D5C0",
      ceiling: "#FFFBFC",
      text: "#5B3A4A",
      background: "#FFEFF4",
    },
    lighting: {
      ambient: { color: "#FFE9F0", intensity: 0.8 },
      key: { color: "#FFF1DC", intensity: 1.1, direction: [-0.4, -1, -0.3], castShadows: false },
      artworkSpot: { color: "#FFF6E8", intensity: 2.2, angleDeg: 38, penumbra: 0.6 },
      fog: { color: "#FFEFF4", near: 14, far: 60 },
    },
    skybox: { type: "gradient", colorTop: "#FFD3E2", colorBottom: "#FFF8F2" },
    kit: {
      wall: "kit_wall_shoji",
      floor: "kit_floor_light_wood",
      ceiling: "kit_ceiling_soft",
      doorOpen: "kit_door_open",
      doorArch: "kit_door_moon_arch",
      baseboard: "kit_baseboard_wood",
      bench: "prop_bench_wood",
      cinemaScreen: "kit_cinema_screen",
    },
    frames: [
      { id: "frame_wood_thin", name: { en: "Soft wood", ar: "خشب ناعم" }, assetId: "frame_wood_thin", innerMargin: 0.04, default: true },
      { id: "frame_floral", name: { en: "Blossom border", ar: "إطار الأزهار" }, assetId: "frame_floral", innerMargin: 0.06 },
      { id: "frame_polaroid", name: { en: "Polaroid", ar: "بولارويد" }, assetId: "frame_polaroid", innerMargin: 0.04 },
      { id: "frame_gold", name: { en: "Classic Gold", ar: "إطار ذهبي" }, assetId: "frame_gold", innerMargin: 0.04 },
      { id: "frame_thin_modern", name: { en: "Thin Modern", ar: "عصري رفيع" }, assetId: "frame_thin_modern", innerMargin: 0.03 },
      { id: "frame_none", name: { en: "No frame", ar: "بدون إطار" }, assetId: "frame_none", innerMargin: 0 },
    ],
    props: [
      { id: "prop_bench", assetId: "prop_bench_wood", placement: "wallFloor", density: 0.3, roomKinds: ["nook", "gallery"] },
    ],
    fonts: {
      heading: "Quicksand",
      body: "Nunito",
      arabicHeading: "Aref Ruqaa",
      arabicBody: "Cairo",
    },
    layoutPreferences: {
      preferredShapes: ["loop", "hubSpoke", "rotunda"],
      roomHeight: 3.6,
      corridorWidth: 3,
      wallSpacingPerArtwork: 2.4,
      ceilingStyle: "open-sky",
      outdoorFeel: true,
    },
    budgets: { maxTriangles: 250000, maxTextureMemoryMB: 96, maxDownloadMB: 6, maxDrawCalls: 120 },
    assets: [
      { id: "preview", type: "jpg", path: "preview.jpg", license: "original", status: "placeholder" },
      { id: "kit_wall_shoji", type: "glb", path: "kit/wall.glb", license: "original", status: "placeholder" },
      { id: "kit_floor_light_wood", type: "ktx2", path: "kit/floor.ktx2", license: "CC0", status: "placeholder" },
      { id: "kit_ceiling_soft", type: "ktx2", path: "kit/ceil.ktx2", license: "original", status: "placeholder" },
      { id: "kit_door_open", type: "glb", path: "kit/door.glb", license: "original", status: "placeholder" },
      { id: "kit_door_moon_arch", type: "glb", path: "kit/arch.glb", license: "original", status: "placeholder" },
      { id: "kit_baseboard_wood", type: "glb", path: "kit/base.glb", license: "original", status: "placeholder" },
      { id: "prop_bench_wood", type: "glb", path: "props/bench.glb", license: "CC0", status: "placeholder" },
      { id: "kit_cinema_screen", type: "glb", path: "kit/cinema.glb", license: "original", status: "placeholder" },
      { id: "frame_wood_thin", type: "glb", path: "frames/wood.glb", license: "original", status: "placeholder" },
      { id: "frame_floral", type: "glb", path: "frames/floral.glb", license: "original", status: "placeholder" },
      { id: "frame_polaroid", type: "glb", path: "frames/polaroid.glb", license: "original", status: "placeholder" },
      { id: "frame_gold", type: "glb", path: "frames/gold.glb", license: "original", status: "placeholder" },
      { id: "frame_thin_modern", type: "glb", path: "frames/modern.glb", license: "original", status: "placeholder" },
      { id: "frame_none", type: "json", path: "frames/none.json", license: "original", status: "placeholder" },
    ],
  },
  {
    schemaVersion: "1.0.0",
    themeId: "grand-gallery",
    version: "0.1.0",
    name: { en: "Grand Classic Gallery", ar: "القاعة الكلاسيكية الفاخرة" },
    description: {
      en: "Warm ivory walls, tall ceilings, and gilded gold frames for timeless moments.",
      ar: "جدران عاجية دافئة وأسقف عالية وإطارات ذهبية للذكريات الخالدة.",
    },
    category: "classic",
    tags: ["classic", "elegant", "gold", "wedding", "anniversary", "formal", "museum", "timeless"],
    occasions: ["wedding", "anniversary", "graduation", "eid"],
    previewAssetId: "preview",
    palette: {
      primary: "#CFA349",
      secondary: "#F5E6C8",
      accent: "#B8842B",
      wall: "#FBF7F0",
      floor: "#D8C0A2",
      ceiling: "#FFFDF9",
      text: "#423326",
      background: "#F7EFE2",
    },
    lighting: {
      ambient: { color: "#FFF6E5", intensity: 0.78 },
      key: { color: "#FFF2D6", intensity: 1.15, direction: [-0.3, -1, -0.4], castShadows: false },
      artworkSpot: { color: "#FFF4DC", intensity: 2.4, angleDeg: 36, penumbra: 0.55 },
    },
    skybox: { type: "gradient", colorTop: "#EFE0C6", colorBottom: "#FFFBF4" },
    kit: {
      wall: "kit_wall_marble",
      floor: "kit_floor_parquet",
      ceiling: "kit_ceiling_vault",
      doorOpen: "kit_door_open",
      baseboard: "kit_baseboard_stone",
      bench: "prop_bench_wood",
      cinemaScreen: "kit_cinema_screen",
    },
    frames: [
      { id: "frame_gold", name: { en: "Classic Gold", ar: "إطار ذهبي كلاسيكي" }, assetId: "frame_gold", innerMargin: 0.045, default: true },
      { id: "frame_wood_thin", name: { en: "Soft wood", ar: "خشب ناعم" }, assetId: "frame_wood_thin", innerMargin: 0.04 },
      { id: "frame_thin_modern", name: { en: "Thin Modern", ar: "عصري رفيع" }, assetId: "frame_thin_modern", innerMargin: 0.03 },
      { id: "frame_floral", name: { en: "Blossom border", ar: "إطار الأزهار" }, assetId: "frame_floral", innerMargin: 0.05 },
      { id: "frame_polaroid", name: { en: "Polaroid", ar: "بولارويد" }, assetId: "frame_polaroid", innerMargin: 0.04 },
      { id: "frame_none", name: { en: "No frame", ar: "بدون إطار" }, assetId: "frame_none", innerMargin: 0 },
    ],
    props: [
      { id: "prop_bench", assetId: "prop_bench_wood", placement: "wallFloor", density: 0.35, roomKinds: ["hall", "gallery"] },
    ],
    fonts: {
      heading: "Quicksand",
      body: "Nunito",
      arabicHeading: "Aref Ruqaa",
      arabicBody: "Cairo",
    },
    layoutPreferences: {
      preferredShapes: ["hubSpoke", "grid"],
      roomHeight: 4.4,
      corridorWidth: 3.2,
      wallSpacingPerArtwork: 2.4,
      ceilingStyle: "vaulted",
      outdoorFeel: false,
    },
    budgets: { maxTriangles: 250000, maxTextureMemoryMB: 96, maxDownloadMB: 6, maxDrawCalls: 120 },
    assets: [
      { id: "preview", type: "jpg", path: "preview.jpg", license: "original", status: "placeholder" },
      { id: "kit_wall_marble", type: "glb", path: "kit/wall.glb", license: "original", status: "placeholder" },
      { id: "kit_floor_parquet", type: "ktx2", path: "kit/floor.ktx2", license: "CC0", status: "placeholder" },
      { id: "kit_ceiling_vault", type: "ktx2", path: "kit/ceil.ktx2", license: "original", status: "placeholder" },
      { id: "kit_door_open", type: "glb", path: "kit/door.glb", license: "original", status: "placeholder" },
      { id: "kit_baseboard_stone", type: "glb", path: "kit/base.glb", license: "original", status: "placeholder" },
      { id: "prop_bench_wood", type: "glb", path: "props/bench.glb", license: "CC0", status: "placeholder" },
      { id: "kit_cinema_screen", type: "glb", path: "kit/cinema.glb", license: "original", status: "placeholder" },
      { id: "frame_gold", type: "glb", path: "frames/gold.glb", license: "original", status: "placeholder" },
      { id: "frame_wood_thin", type: "glb", path: "frames/wood.glb", license: "original", status: "placeholder" },
      { id: "frame_thin_modern", type: "glb", path: "frames/modern.glb", license: "original", status: "placeholder" },
      { id: "frame_floral", type: "glb", path: "frames/floral.glb", license: "original", status: "placeholder" },
      { id: "frame_polaroid", type: "glb", path: "frames/polaroid.glb", license: "original", status: "placeholder" },
      { id: "frame_none", type: "json", path: "frames/none.json", license: "original", status: "placeholder" },
    ],
  },
  {
    schemaVersion: "1.0.0",
    themeId: "white-cube",
    version: "0.1.0",
    name: { en: "Modern White Cube", ar: "المعرض العصري الأبيض" },
    description: {
      en: "Clean sunlit rooms and slim modern frames that keep all focus on your photos.",
      ar: "قاعات مشرقة وبسيطة بإطارات عصرية رفيعة تبرز جمال صوركم.",
    },
    category: "modern",
    tags: ["modern", "clean", "minimal", "travel", "photography", "bright", "graduation", "friends"],
    occasions: ["graduation", "birthday", "custom", "none"],
    previewAssetId: "preview",
    palette: {
      primary: "#6E7E91",
      secondary: "#E6ECF2",
      accent: "#3A4E66",
      wall: "#F9FAFB",
      floor: "#E2DED8",
      ceiling: "#FFFFFF",
      text: "#29323D",
      background: "#F2F5F8",
    },
    lighting: {
      ambient: { color: "#FFFFFF", intensity: 0.85 },
      key: { color: "#F7FAFF", intensity: 1.05, direction: [-0.2, -1, -0.2], castShadows: false },
      artworkSpot: { color: "#FFFDF8", intensity: 2.1, angleDeg: 40, penumbra: 0.6 },
    },
    skybox: { type: "gradient", colorTop: "#E8EFF6", colorBottom: "#FFFFFF" },
    kit: {
      wall: "kit_wall_white",
      floor: "kit_floor_concrete",
      ceiling: "kit_ceiling_flat",
      doorOpen: "kit_door_open",
      baseboard: "kit_baseboard_minimal",
      bench: "prop_bench_wood",
      cinemaScreen: "kit_cinema_screen",
    },
    frames: [
      { id: "frame_thin_modern", name: { en: "Thin Modern", ar: "إطار عصري رفيع" }, assetId: "frame_thin_modern", innerMargin: 0.03, default: true },
      { id: "frame_none", name: { en: "No frame", ar: "بدون إطار" }, assetId: "frame_none", innerMargin: 0 },
      { id: "frame_wood_thin", name: { en: "Soft wood", ar: "خشب ناعم" }, assetId: "frame_wood_thin", innerMargin: 0.04 },
      { id: "frame_polaroid", name: { en: "Polaroid", ar: "بولارويد" }, assetId: "frame_polaroid", innerMargin: 0.04 },
      { id: "frame_gold", name: { en: "Classic Gold", ar: "إطار ذهبي" }, assetId: "frame_gold", innerMargin: 0.04 },
      { id: "frame_floral", name: { en: "Blossom border", ar: "إطار الأزهار" }, assetId: "frame_floral", innerMargin: 0.05 },
    ],
    props: [
      { id: "prop_bench", assetId: "prop_bench_wood", placement: "wallFloor", density: 0.25, roomKinds: ["gallery", "nook"] },
    ],
    fonts: {
      heading: "Quicksand",
      body: "Nunito",
      arabicHeading: "Cairo",
      arabicBody: "Cairo",
    },
    layoutPreferences: {
      preferredShapes: ["grid", "corridor"],
      roomHeight: 3.8,
      corridorWidth: 3.0,
      wallSpacingPerArtwork: 2.4,
      ceilingStyle: "flat",
      outdoorFeel: false,
    },
    budgets: { maxTriangles: 250000, maxTextureMemoryMB: 96, maxDownloadMB: 6, maxDrawCalls: 120 },
    assets: [
      { id: "preview", type: "jpg", path: "preview.jpg", license: "original", status: "placeholder" },
      { id: "kit_wall_white", type: "glb", path: "kit/wall.glb", license: "original", status: "placeholder" },
      { id: "kit_floor_concrete", type: "ktx2", path: "kit/floor.ktx2", license: "CC0", status: "placeholder" },
      { id: "kit_ceiling_flat", type: "ktx2", path: "kit/ceil.ktx2", license: "original", status: "placeholder" },
      { id: "kit_door_open", type: "glb", path: "kit/door.glb", license: "original", status: "placeholder" },
      { id: "kit_baseboard_minimal", type: "glb", path: "kit/base.glb", license: "original", status: "placeholder" },
      { id: "prop_bench_wood", type: "glb", path: "props/bench.glb", license: "CC0", status: "placeholder" },
      { id: "kit_cinema_screen", type: "glb", path: "kit/cinema.glb", license: "original", status: "placeholder" },
      { id: "frame_thin_modern", type: "glb", path: "frames/modern.glb", license: "original", status: "placeholder" },
      { id: "frame_none", type: "json", path: "frames/none.json", license: "original", status: "placeholder" },
      { id: "frame_wood_thin", type: "glb", path: "frames/wood.glb", license: "original", status: "placeholder" },
      { id: "frame_polaroid", type: "glb", path: "frames/polaroid.glb", license: "original", status: "placeholder" },
      { id: "frame_gold", type: "glb", path: "frames/gold.glb", license: "original", status: "placeholder" },
      { id: "frame_floral", type: "glb", path: "frames/floral.glb", license: "original", status: "placeholder" },
    ],
  },
  {
    schemaVersion: "1.0.0",
    themeId: "starry-night",
    version: "0.1.0",
    name: { en: "Starry Night Pavilion", ar: "جناح الليلة المرصعة بالنجوم" },
    description: {
      en: "Dreamy twilight indigo tones with golden lanterns and cozy midnight glow.",
      ar: "أجواء ليلية حالمة بلون النيلي وفوانيس ذهبية دافئة.",
    },
    category: "dreamy",
    tags: ["night", "stars", "dreamy", "ramadan", "eid", "newyear", "christmas", "romantic", "lantern"],
    occasions: ["ramadan", "eid", "newyear", "christmas", "missYou", "valentine"],
    previewAssetId: "preview",
    palette: {
      primary: "#6B74B8",
      secondary: "#D8DCF5",
      accent: "#F3C669",
      wall: "#F1F0FA",
      floor: "#CFC8DB",
      ceiling: "#E6E4F5",
      text: "#2A2B4C",
      background: "#E8E8F8",
    },
    lighting: {
      ambient: { color: "#E2E4FF", intensity: 0.75 },
      key: { color: "#FFE8B8", intensity: 1.0, direction: [-0.35, -1, -0.35], castShadows: false },
      artworkSpot: { color: "#FFF0CC", intensity: 2.5, angleDeg: 38, penumbra: 0.65 },
    },
    skybox: { type: "gradient", colorTop: "#282E5C", colorBottom: "#6B74B8" },
    kit: {
      wall: "kit_wall_twilight",
      floor: "kit_floor_slate",
      ceiling: "kit_ceiling_stars",
      doorOpen: "kit_door_open",
      baseboard: "kit_baseboard_wood",
      bench: "prop_bench_wood",
      cinemaScreen: "kit_cinema_screen",
    },
    frames: [
      { id: "frame_gold", name: { en: "Classic Gold", ar: "إطار ذهبي" }, assetId: "frame_gold", innerMargin: 0.04, default: true },
      { id: "frame_thin_modern", name: { en: "Thin Modern", ar: "عصري رفيع" }, assetId: "frame_thin_modern", innerMargin: 0.03 },
      { id: "frame_polaroid", name: { en: "Polaroid", ar: "بولارويد" }, assetId: "frame_polaroid", innerMargin: 0.04 },
      { id: "frame_wood_thin", name: { en: "Soft wood", ar: "خشب ناعم" }, assetId: "frame_wood_thin", innerMargin: 0.04 },
      { id: "frame_floral", name: { en: "Blossom border", ar: "إطار الأزهار" }, assetId: "frame_floral", innerMargin: 0.05 },
      { id: "frame_none", name: { en: "No frame", ar: "بدون إطار" }, assetId: "frame_none", innerMargin: 0 },
    ],
    props: [
      { id: "prop_bench", assetId: "prop_bench_wood", placement: "wallFloor", density: 0.3, roomKinds: ["nook", "gallery"] },
    ],
    fonts: {
      heading: "Quicksand",
      body: "Nunito",
      arabicHeading: "Aref Ruqaa",
      arabicBody: "Cairo",
    },
    layoutPreferences: {
      preferredShapes: ["loop", "hubSpoke"],
      roomHeight: 3.6,
      corridorWidth: 3.0,
      wallSpacingPerArtwork: 2.4,
      ceilingStyle: "domed",
      outdoorFeel: false,
    },
    budgets: { maxTriangles: 250000, maxTextureMemoryMB: 96, maxDownloadMB: 6, maxDrawCalls: 120 },
    assets: [
      { id: "preview", type: "jpg", path: "preview.jpg", license: "original", status: "placeholder" },
      { id: "kit_wall_twilight", type: "glb", path: "kit/wall.glb", license: "original", status: "placeholder" },
      { id: "kit_floor_slate", type: "ktx2", path: "kit/floor.ktx2", license: "CC0", status: "placeholder" },
      { id: "kit_ceiling_stars", type: "ktx2", path: "kit/ceil.ktx2", license: "original", status: "placeholder" },
      { id: "kit_door_open", type: "glb", path: "kit/door.glb", license: "original", status: "placeholder" },
      { id: "kit_baseboard_wood", type: "glb", path: "kit/base.glb", license: "original", status: "placeholder" },
      { id: "prop_bench_wood", type: "glb", path: "props/bench.glb", license: "CC0", status: "placeholder" },
      { id: "kit_cinema_screen", type: "glb", path: "kit/cinema.glb", license: "original", status: "placeholder" },
      { id: "frame_gold", type: "glb", path: "frames/gold.glb", license: "original", status: "placeholder" },
      { id: "frame_thin_modern", type: "glb", path: "frames/modern.glb", license: "original", status: "placeholder" },
      { id: "frame_polaroid", type: "glb", path: "frames/polaroid.glb", license: "original", status: "placeholder" },
      { id: "frame_wood_thin", type: "glb", path: "frames/wood.glb", license: "original", status: "placeholder" },
      { id: "frame_floral", type: "glb", path: "frames/floral.glb", license: "original", status: "placeholder" },
      { id: "frame_none", type: "json", path: "frames/none.json", license: "original", status: "placeholder" },
    ],
  },
  {
    schemaVersion: "1.0.0",
    themeId: "cozy-cottage",
    version: "0.1.0",
    name: { en: "Cozy Keepsake Cottage", ar: "كوخ الذكريات الدافئ" },
    description: {
      en: "Warm cream plaster, honey wood, and instant Polaroid charm for everyday memories.",
      ar: "جدران كريمية دافئة وخشب عسلي مع لمسة بولارويد لذكرياتنا اليومية.",
    },
    category: "occasion",
    tags: ["cozy", "warm", "family", "birthday", "polaroid", "home", "cute", "friends"],
    occasions: ["birthday", "christmas", "anniversary", "missYou", "custom"],
    previewAssetId: "preview",
    palette: {
      primary: "#E59F71",
      secondary: "#FCEAD8",
      accent: "#C8734A",
      wall: "#FFF8F0",
      floor: "#DFC3A5",
      ceiling: "#FFFDF9",
      text: "#4E3426",
      background: "#FDF3E7",
    },
    lighting: {
      ambient: { color: "#FFF0DF", intensity: 0.82 },
      key: { color: "#FFE8C8", intensity: 1.05, direction: [-0.3, -1, -0.3], castShadows: false },
      artworkSpot: { color: "#FFF3DC", intensity: 2.1, angleDeg: 40, penumbra: 0.65 },
    },
    skybox: { type: "gradient", colorTop: "#F8DFC6", colorBottom: "#FFF9F2" },
    kit: {
      wall: "kit_wall_plaster",
      floor: "kit_floor_honey",
      ceiling: "kit_ceiling_warm",
      doorOpen: "kit_door_open",
      baseboard: "kit_baseboard_wood",
      bench: "prop_bench_wood",
      cinemaScreen: "kit_cinema_screen",
    },
    frames: [
      { id: "frame_polaroid", name: { en: "Polaroid", ar: "بولارويد" }, assetId: "frame_polaroid", innerMargin: 0.04, default: true },
      { id: "frame_wood_thin", name: { en: "Soft wood", ar: "خشب ناعم" }, assetId: "frame_wood_thin", innerMargin: 0.04 },
      { id: "frame_floral", name: { en: "Blossom border", ar: "إطار الأزهار" }, assetId: "frame_floral", innerMargin: 0.05 },
      { id: "frame_gold", name: { en: "Classic Gold", ar: "إطار ذهبي" }, assetId: "frame_gold", innerMargin: 0.04 },
      { id: "frame_thin_modern", name: { en: "Thin Modern", ar: "عصري رفيع" }, assetId: "frame_thin_modern", innerMargin: 0.03 },
      { id: "frame_none", name: { en: "No frame", ar: "بدون إطار" }, assetId: "frame_none", innerMargin: 0 },
    ],
    props: [
      { id: "prop_bench", assetId: "prop_bench_wood", placement: "wallFloor", density: 0.35, roomKinds: ["nook", "lobby"] },
    ],
    fonts: {
      heading: "Quicksand",
      body: "Nunito",
      arabicHeading: "Aref Ruqaa",
      arabicBody: "Cairo",
    },
    layoutPreferences: {
      preferredShapes: ["single", "corridor", "loop"],
      roomHeight: 3.3,
      corridorWidth: 2.8,
      wallSpacingPerArtwork: 2.2,
      ceilingStyle: "flat",
      outdoorFeel: false,
    },
    budgets: { maxTriangles: 250000, maxTextureMemoryMB: 96, maxDownloadMB: 6, maxDrawCalls: 120 },
    assets: [
      { id: "preview", type: "jpg", path: "preview.jpg", license: "original", status: "placeholder" },
      { id: "kit_wall_plaster", type: "glb", path: "kit/wall.glb", license: "original", status: "placeholder" },
      { id: "kit_floor_honey", type: "ktx2", path: "kit/floor.ktx2", license: "CC0", status: "placeholder" },
      { id: "kit_ceiling_warm", type: "ktx2", path: "kit/ceil.ktx2", license: "original", status: "placeholder" },
      { id: "kit_door_open", type: "glb", path: "kit/door.glb", license: "original", status: "placeholder" },
      { id: "kit_baseboard_wood", type: "glb", path: "kit/base.glb", license: "original", status: "placeholder" },
      { id: "prop_bench_wood", type: "glb", path: "props/bench.glb", license: "CC0", status: "placeholder" },
      { id: "kit_cinema_screen", type: "glb", path: "kit/cinema.glb", license: "original", status: "placeholder" },
      { id: "frame_polaroid", type: "glb", path: "frames/polaroid.glb", license: "original", status: "placeholder" },
      { id: "frame_wood_thin", type: "glb", path: "frames/wood.glb", license: "original", status: "placeholder" },
      { id: "frame_floral", type: "glb", path: "frames/floral.glb", license: "original", status: "placeholder" },
      { id: "frame_gold", type: "glb", path: "frames/gold.glb", license: "original", status: "placeholder" },
      { id: "frame_thin_modern", type: "glb", path: "frames/modern.glb", license: "original", status: "placeholder" },
      { id: "frame_none", type: "json", path: "frames/none.json", license: "original", status: "placeholder" },
    ],
  },
];

// Validate every pack once against the shared ThemePackSchema contract
export const CREATOR_THEME_CATALOG: readonly ThemePack[] = RAW_THEME_PACKS.map((pack) =>
  ThemePackSchema.parse(pack),
);

export function getThemePackById(themeId: string): ThemePack {
  return (
    CREATOR_THEME_CATALOG.find((t) => t.themeId === themeId) ??
    CREATOR_THEME_CATALOG[0]!
  );
}

const OCCASION_KEYWORDS: ReadonlyArray<{ occasion: Occasion; keywords: readonly string[] }> = [
  { occasion: "valentine", keywords: ["valentine", "love", "girlfriend", "boyfriend", "wife", "husband", "romantic", "حب", "حبيبتي", "حبيبي", "فالنتاين", "رومانسي"] },
  { occasion: "anniversary", keywords: ["anniversary", "year together", "years together", "ذكرى", "سنوية", "زواجنا"] },
  { occasion: "birthday", keywords: ["birthday", "bday", "born", "ميلاد", "عيد ميلاد"] },
  { occasion: "wedding", keywords: ["wedding", "bride", "groom", "married", "زفاف", "فرح", "عرس"] },
  { occasion: "graduation", keywords: ["graduation", "graduate", "university", "college", "تخرج", "جامعة"] },
  { occasion: "ramadan", keywords: ["ramadan", "رمضان", "فانوس", "فوانيس"] },
  { occasion: "eid", keywords: ["eid", "عيد", "عيد مبارك"] },
  { occasion: "christmas", keywords: ["christmas", "xmas", "winter", "كريسماس", "شتاء"] },
  { occasion: "newyear", keywords: ["new year", "2026", "2027", "سنة جديدة", "عام جديد"] },
  { occasion: "missYou", keywords: ["miss you", "far apart", "long distance", "وحشتيني", "اشتقت"] },
];

export interface ThemeSuggestionMatch {
  themeId: string;
  matchedOccasion: Occasion | null;
  score: number;
}

/**
 * Pure rule-based keyword matcher against real ThemePack occasions & tags.
 * Never calls external AI services (Phase 8); returns empty array when purposeText has no matches
 * so suggestions are ONLY shown when actual data supports them.
 */
export function suggestThemesFromPurpose(
  purposeText: string,
  catalog: readonly ThemePack[] = CREATOR_THEME_CATALOG,
): ThemeSuggestionMatch[] {
  const normalized = purposeText.trim().toLowerCase();
  if (normalized.length < 2) return [];

  const detectedOccasions = new Set<Occasion>();
  for (const rule of OCCASION_KEYWORDS) {
    if (rule.keywords.some((kw) => normalized.includes(kw))) {
      detectedOccasions.add(rule.occasion);
    }
  }

  const matches: ThemeSuggestionMatch[] = [];
  for (const pack of catalog) {
    let score = 0;
    let matchedOccasion: Occasion | null = null;
    for (const occ of pack.occasions ?? []) {
      if (detectedOccasions.has(occ)) {
        score += 3;
        matchedOccasion ??= occ;
      }
    }
    for (const tag of pack.tags ?? []) {
      if (normalized.includes(tag.toLowerCase())) {
        score += 1;
      }
    }
    if (score > 0) {
      matches.push({ themeId: pack.themeId, matchedOccasion, score });
    }
  }

  matches.sort((a, b) => b.score - a.score || a.themeId.localeCompare(b.themeId));
  return matches.slice(0, 2);
}
