import searcherImg from "@/assets/store-story/neon-searcher.webp";

/**
 * Pieces for the "find the store" scroll story in StoreShowcaseSection.
 * Everything here is decorative (aria-hidden) and starts hidden; the scroll timeline reveals it.
 */

// The scene is the neon wireframe artwork (1473 × 1068); coordinates below are in its pixels.
export const SCENE_VIEWBOX = { w: 1473, h: 1068 };
export const SCENE_PIN_TIP = { x: 1074, y: 477 };
/** svgOrigin for the pin pop / pulse (the pin's tip). */
export const PIN_ORIGIN = `${SCENE_PIN_TIP.x} ${SCENE_PIN_TIP.y}`;
// Typing sits inside the artwork's own (tilted) search bar.
export const TYPED_X = 1036;
export const TYPED_TEXT_WIDTH = 156;
const SEARCH_TILT = "rotate(-13.5 1036 318)";

// Regions of the artwork: the floating map panel, the phone that overlaps its lower edge, and the pin.
const MAP_PANEL = "M902 318 L1242 396 L1160 602 L808 512 Z";
const PHONE = { x: 950, y: 515, w: 78, h: 95 };
const PIN = { cx: 1077, cy: 415, rx: 50, ry: 72 };

// Fade the artwork's edges (its light beams run off the bottom of the image).
const EDGE_FADE = {
  WebkitMaskImage:
    "linear-gradient(to right, transparent, #000 4%, #000 96%, transparent), linear-gradient(to bottom, #000 78%, transparent 97%)",
  maskImage:
    "linear-gradient(to right, transparent, #000 4%, #000 96%, transparent), linear-gradient(to bottom, #000 78%, transparent 97%)",
  WebkitMaskComposite: "source-in",
  maskComposite: "intersect",
} as const;

const Art = (props: { mask?: string; clipPath?: string }) => (
  <image href={searcherImg} x={0} y={0} width={SCENE_VIEWBOX.w} height={SCENE_VIEWBOX.h} filter="url(#pb-story-glow-alpha)" {...props} />
);

/** Neon wireframe man searching for ProBikers; the map and pin are revealed by the timeline. */
export const SearchScene = () => (
  <div
    data-story="scene"
    className="pointer-events-none absolute inset-0 !mt-0 text-primary"
    style={{ visibility: "hidden" }}
    aria-hidden="true"
  >
    <svg
      viewBox={`0 0 ${SCENE_VIEWBOX.w} ${SCENE_VIEWBOX.h}`}
      preserveAspectRatio="xMidYMid meet"
      className="h-full w-full overflow-visible"
      fontFamily="'Open Sans', Arial, sans-serif"
      style={EDGE_FADE}
    >
      <defs>
        {/* Brightness → alpha: the artwork's dark backdrop becomes transparent, the glowing wireframe stays. */}
        <filter id="pb-story-glow-alpha" colorInterpolationFilters="sRGB">
          <feColorMatrix type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0.553 1.86 0.188 0 -0.25" />
        </filter>
        {/* Everything except the map panel (the phone stays visible) */}
        <mask id="pb-story-base" maskUnits="userSpaceOnUse" x={0} y={0} width={SCENE_VIEWBOX.w} height={SCENE_VIEWBOX.h}>
          <rect width={SCENE_VIEWBOX.w} height={SCENE_VIEWBOX.h} fill="#fff" />
          <path d={MAP_PANEL} fill="#000" />
          <rect x={PHONE.x} y={PHONE.y} width={PHONE.w} height={PHONE.h} fill="#fff" />
        </mask>
        {/* The map panel without the phone and without the pin */}
        <mask id="pb-story-map" maskUnits="userSpaceOnUse" x={0} y={0} width={SCENE_VIEWBOX.w} height={SCENE_VIEWBOX.h}>
          <path d={MAP_PANEL} fill="#fff" />
          <rect x={PHONE.x} y={PHONE.y} width={PHONE.w} height={PHONE.h} fill="#000" />
          <ellipse cx={PIN.cx} cy={PIN.cy} rx={PIN.rx} ry={PIN.ry} fill="#000" />
        </mask>
        <clipPath id="pb-story-pin">
          <ellipse cx={PIN.cx} cy={PIN.cy} rx={PIN.rx} ry={PIN.ry} />
        </clipPath>
        <clipPath id="pb-story-typed">
          <rect data-story="typed-clip" x={TYPED_X} y={302} width={0} height={24} />
        </clipPath>
      </defs>

      {/* The man and his phone */}
      <Art mask="url(#pb-story-base)" />

      {/* Map panel (revealed after the search) */}
      <g data-story="map">
        <Art mask="url(#pb-story-map)" />
      </g>

      {/* Query typed into the artwork's search bar */}
      <g transform={SEARCH_TILT}>
        <text x={TYPED_X} y={323} fontSize={15} fontWeight={700} fill="#e6f8ff" clipPath="url(#pb-story-typed)">
          ProBikers Perungudi
        </text>
        <line data-story="caret" x1={TYPED_X} y1={306} x2={TYPED_X} y2={328} stroke="currentColor" strokeWidth={2.5} />
      </g>

      {/* Result label */}
      <g data-story="result">
        <rect x={1252} y={452} width={196} height={70} rx={14} fill="rgba(139,227,255,0.08)" stroke="currentColor" strokeOpacity={0.6} strokeWidth={2} />
        <text x={1270} y={482} fontSize={21} fontWeight={800} fill="#e6f8ff">
          ProBikers
        </text>
        <text x={1270} y={506} fontSize={15} fill="#8be3ff">
          Perungudi, Chennai
        </text>
      </g>

      {/* Location marker: the artwork's own pin, popped in place */}
      <ellipse data-story="pulse" cx={SCENE_PIN_TIP.x} cy={SCENE_PIN_TIP.y} rx={30} ry={10} fill="none" stroke="currentColor" strokeWidth={3} />
      <g data-story="pin">
        <Art clipPath="url(#pb-story-pin)" />
      </g>
    </svg>
  </div>
);


/** Route from the phone's pin to the storefront; `d` is computed from live layout. */
export const RouteOverlay = () => (
  <svg
    data-story="route-layer"
    className="pointer-events-none absolute inset-0 z-20 h-full w-full overflow-visible text-primary"
    style={{ visibility: "hidden" }}
    aria-hidden="true"
  >
    <path data-story="route-shadow" fill="none" stroke="currentColor" strokeOpacity={0.18} strokeWidth={8} strokeLinecap="round" pathLength={1} strokeDasharray="1" strokeDashoffset="1" />
    <path data-story="route" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" pathLength={1} strokeDasharray="1" strokeDashoffset="1" />
    <g data-story="dot">
      <circle r={11} fill="currentColor" fillOpacity={0.2} />
      <circle r={5} fill="currentColor" />
    </g>
  </svg>
);

/** Outline storefront that grows into the real storefront photo. */
export const ShopOutline = () => (
  <div
    data-story="shop-icon"
    className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center text-primary"
    style={{ visibility: "hidden" }}
    aria-hidden="true"
  >
    <svg viewBox="0 0 140 120" className="w-28 md:w-32" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round">
      <rect x={14} y={10} width={112} height={26} rx={3} fill="#0d1117" />
      <text x={70} y={28} textAnchor="middle" fontSize={11} fontWeight={800} fill="currentColor" stroke="none" fontFamily="'Open Sans', Arial, sans-serif" letterSpacing={1}>
        PRO BIKERS
      </text>
      <path d="M10 36 H130 L124 48 Q118 56 112 48 Q106 56 100 48 Q94 56 88 48 Q82 56 76 48 Q70 56 64 48 Q58 56 52 48 Q46 56 40 48 Q34 56 28 48 Q22 56 16 48 Z" fill="#0d1117" />
      <path d="M18 54 V110 M122 54 V110" />
      <rect x={26} y={62} width={30} height={30} rx={2} />
      <rect x={84} y={62} width={30} height={30} rx={2} />
      <rect x={60} y={66} width={20} height={44} rx={2} />
      <path d="M6 110 H134" />
    </svg>
  </div>
);
