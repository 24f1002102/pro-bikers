/**
 * Pure helpers behind the category-aware product detail page (`DBProductPage`).
 *
 * The catalogue has one `db_products` table for every kind of product. What differs between a bike, a helmet
 * and a pump is only which `specifications` keys exist and which of them matter to a shopper, so instead of one
 * page per category this module derives a `ProductProfile` from the row (type + category + tag + name) and the
 * page renders whatever sections that profile and the row's actual data support. Sections with no data are
 * dropped, never filled with placeholder text.
 */
import type { DbProduct } from "./supabase";

/* ───────────────────────── Data normalisation ───────────────────────── */

/** `images` arrives as an array, a JSON string, a Postgres array literal or a single URL. */
export function normalizeImages(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.filter((img): img is string => typeof img === "string" && img.trim().length > 0);
  }
  if (typeof raw === "string" && raw.trim().length > 0) {
    const str = raw.trim();
    if (str.startsWith("[") && str.endsWith("]")) {
      try {
        const parsed = JSON.parse(str);
        if (Array.isArray(parsed)) return parsed.filter((p): p is string => typeof p === "string" && p.trim().length > 0);
      } catch {
        // fall through
      }
    }
    if (str.startsWith("{") && str.endsWith("}")) {
      const parts = str
        .slice(1, -1)
        .split(",")
        .map((p) => p.replace(/^"|"$/g, "").trim())
        .filter(Boolean);
      if (parts.length > 0) return parts;
    }
    return [str];
  }
  return [];
}

/** `specifications` arrives as an object or a JSON string. Returns `[key, displayValue]` pairs, empties removed. */
export function normalizeSpecs(raw: unknown): [string, string][] {
  let obj: unknown = raw;
  if (typeof raw === "string") {
    try {
      obj = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return [];
  return Object.entries(obj as Record<string, unknown>)
    .map(([k, v]): [string, string] => [k.trim(), specValueToString(v)])
    .filter(([k, v]) => k.length > 0 && v.length > 0);
}

function specValueToString(val: unknown): string {
  if (val === null || val === undefined) return "";
  if (Array.isArray(val)) return val.map((v) => String(v).trim()).filter(Boolean).join(" · ");
  if (typeof val === "object") return JSON.stringify(val);
  return String(val).trim();
}

const KEY_FEATURES_RE = /^key features?$/i;
const IN_THE_BOX_RE = /^(includes|included|in the box|box contents|set)$/i;

/** "a | b | c" (or a list in the "Key Features" spec) → ["a", "b", "c"]. */
export function parseKeyFeatures(specs: [string, string][]): string[] {
  const entry = specs.find(([k]) => KEY_FEATURES_RE.test(k));
  if (!entry) return [];
  return entry[1]
    .split(/\||·/)
    .map((f) => f.trim())
    .filter(Boolean);
}

/** "S / M / L" → ["S", "M", "L"]; empty/blank → []. */
export function splitOptions(value: string | null | undefined): string[] {
  if (!value) return [];
  return String(value)
    .split(" / ")
    .map((s) => s.trim())
    .filter(Boolean);
}

/** First one or two sentences of a description, capped near `max` characters (for the highlights band). */
export function leadText(description: string | null | undefined, max = 220): string {
  const text = (description || "").replace(/\s+/g, " ").trim();
  if (!text) return "";
  if (text.length <= max) return text;
  const sentences = text.match(/[^.!?]+[.!?]+/g) || [];
  let out = "";
  for (const s of sentences) {
    if ((out + s).length > max) break;
    out += s;
  }
  if (out.trim()) return out.trim();
  return text.slice(0, max).replace(/\s+\S*$/, "") + "…";
}

/* ───────────────────────── Category detection ───────────────────────── */

export type ProductKind =
  | "bike"
  | "helmet"
  | "bottle"
  | "drivetrain"
  | "wheel-tyre"
  | "component"
  | "light"
  | "pump"
  | "tool"
  | "shoe"
  | "apparel"
  | "accessory";

type KindInput = Pick<DbProduct, "type" | "category" | "name"> & { tag?: string | null };

const has = (text: string, re: RegExp) => re.test(text);

/**
 * Category and tag are the structured fields, so they are checked first; the name is only a fallback (and only
 * as whole words) because names carry colour suffixes and marketing words.
 */
export function detectProductKind(p: KindInput): ProductKind {
  if (p.type === "bike") return "bike";
  const structured = `${p.category || ""} ${p.tag || ""}`.toLowerCase().replace(/[-_]/g, " ");
  const name = (p.name || "").toLowerCase();

  const rules: [ProductKind, RegExp][] = [
    ["helmet", /\bhelmets?\b/],
    ["bottle", /\b(bottles?|bottle cages?|cages?|hydration)\b/],
    ["shoe", /\b(shoes?|cleats?)\b/],
    ["wheel-tyre", /\b(tyres?|tires?|tubes?|wheels?|wheelsets?|rims?)\b/],
    ["drivetrain", /\b(groupsets?|derailleurs?|cranks?|cranksets?|cassettes?|chains?|shifters?|drivetrain|bottom brackets?|brakes?|chainrings?)\b/],
    ["light", /\blights?\b/],
    ["pump", /\b(pumps?|inflators?)\b/],
    ["tool", /\b(tools?|multi ?tools?|hex keys?|torque)\b/],
  ];
  for (const [kind, re] of rules) if (has(structured, re)) return kind;
  for (const [kind, re] of rules) if (has(name, re)) return kind;

  if (p.type === "apparel") return "apparel";
  if (p.type === "component") return "component";
  return "accessory";
}

/* ───────────────────────── Category profiles ───────────────────────── */

export interface SpecGroupDef {
  title: string;
  /** Matched against the spec key, case-insensitively. First matching group wins. */
  match: RegExp;
}

export interface ServiceCard {
  eyebrow: string;
  title: string;
  body: string;
  cta: string;
  /** Internal route, or `null` to open WhatsApp with `whatsappText`. */
  href: string | null;
  whatsappText?: string;
}

export interface FaqItem {
  q: string;
  a: string;
}

export interface ProductProfile {
  kind: ProductKind;
  /** Singular noun used in copy ("bike", "helmet"). */
  noun: string;
  specTitle: string;
  specGroups: SpecGroupDef[];
  /** Spec keys to feature in the highlights band, in priority order. */
  highlightKeys: RegExp[];
  headline: [string, string];
  sizeLabel: string;
  showBikeSizeFinder: boolean;
  showEmiNote: boolean;
  /** Category words of products that complete a purchase of this kind (null = no cross-sell section). */
  complementary: RegExp | null;
  complementaryTitle: string;
  service: ServiceCard;
}

const SIZE_FIT = /(^size|sizes$|^fit$|fit system|ideal for|circumference)/i;

const PROFILES: Record<ProductKind, Omit<ProductProfile, "kind" | "service"> & { service: (name: string) => ServiceCard }> = {
  bike: {
    noun: "bike",
    specTitle: "The build sheet",
    specGroups: [
      { title: "Frameset", match: /(frame|fork|headset)/i },
      { title: "Drivetrain", match: /(groupset|gear|shift|derailleur|crank|cassette|chain|bottom bracket|pedal|drivetrain)/i },
      { title: "Brakes", match: /brak/i },
      { title: "Wheels & tyres", match: /(wheel|tire|tyre|rim|hub)/i },
      { title: "Cockpit & contact points", match: /(handlebar|stem|saddle|seatpost|seat post|grip|bartape|bar tape)/i },
      { title: "Ride & fit", match: /(intended use|weight|size|geometry|utility)/i },
    ],
    highlightKeys: [/^frame material$/i, /^groupset$/i, /^gears$/i, /^braking system$/i, /^wheel size$/i, /^weight/i],
    headline: ["Built for the Ride.", "Ready for Chennai Roads."],
    sizeLabel: "Frame size",
    showBikeSizeFinder: true,
    showEmiNote: true,
    complementary: /\b(helmets?|lights?|bottles?|cages?|pumps?|locks?|bells?|mirrors?)\b/i,
    complementaryTitle: "Complete the ride",
    service: (name) => ({
      eyebrow: "Pro-Bikers fit studio",
      title: "Don't just buy a bike. Get fitted to it.",
      body: "Visit our OMR store for a fit session — saddle height, stem and reach set up around you before you ride away.",
      cta: "Book a fit session",
      href: null,
      whatsappText: `Hi Pro-Bikers, I'd like to book a fit session / test ride for the ${name}.`,
    }),
  },
  helmet: {
    noun: "helmet",
    specTitle: "Protection & fit",
    specGroups: [
      { title: "Protection", match: /(certif|rotational|mips|shell|construction|coverage|shield|technology|safety)/i },
      { title: "Fit & comfort", match: /(fit|size|padding|adjust|visor|weight|strap|buckle)/i },
      { title: "Ventilation & aero", match: /(vent|aero|airflow)/i },
    ],
    highlightKeys: [/(rotational|mips)/i, /^vents?$/i, /ventilation/i, /^fit system$/i, /certification/i, /^weight$/i],
    headline: ["Protection First.", "Comfort All Ride."],
    sizeLabel: "Helmet size",
    showBikeSizeFinder: false,
    showEmiNote: false,
    complementary: /\b(lights?|bells?|mirrors?|gloves?|eyewear|glasses|bottles?)\b/i,
    complementaryTitle: "Pairs well with",
    service: (name) => ({
      eyebrow: "Sizing help",
      title: "Not sure which size fits?",
      body: "Try it on at our OMR store, or send us your head circumference and we'll confirm the right size before you order.",
      cta: "Ask about sizing",
      href: null,
      whatsappText: `Hi Pro-Bikers, can you help me pick the right size for the ${name}?`,
    }),
  },
  bottle: {
    noun: "bottle",
    specTitle: "The details",
    specGroups: [
      { title: "Capacity & build", match: /(capacity|volume|material|bpa|dimension|weight|insulat)/i },
      { title: "Compatibility", match: /(cage|mount|compatib|fit|diameter)/i },
      { title: "Features", match: /(valve|lid|cap|nozzle|feature|dishwasher)/i },
    ],
    highlightKeys: [/(capacity|volume)/i, /material/i, /insulat/i, /^weight$/i],
    headline: ["Hydration,", "Sorted."],
    sizeLabel: "Capacity",
    showBikeSizeFinder: false,
    showEmiNote: false,
    complementary: /\b(cages?|bottles?)\b/i,
    complementaryTitle: "Pairs well with",
    service: whatsappService,
  },
  drivetrain: {
    noun: "component",
    specTitle: "Tech specs",
    specGroups: [
      { title: "Compatibility", match: /(compatib|speed|gears|axle|standard|mount|bb|bottom bracket|freehub|wheel size|clamp)/i },
      { title: "Technical details", match: /(type|model|series|material|weight|ratio|range|length|teeth|finish|groupset)/i },
    ],
    highlightKeys: [/(speed|gears)/i, /^groupset$/i, /(range|ratio)/i, /material/i, /^weight$/i],
    headline: ["Precision Parts.", "Set Up by Our Workshop."],
    sizeLabel: "Option",
    showBikeSizeFinder: false,
    showEmiNote: false,
    complementary: /\b(tools?|chains?|lubes?|cleaners?)\b/i,
    complementaryTitle: "Finish the job",
    service: workshopService,
  },
  "wheel-tyre": {
    noun: "component",
    specTitle: "Tech specs",
    specGroups: [
      { title: "Size & fit", match: /(size|width|diameter|valve|compatib|etrto|bead)/i },
      { title: "Construction", match: /(type|compound|casing|tpi|material|weight|puncture|tubeless|model)/i },
      { title: "Use", match: /(usage|use|terrain)/i },
    ],
    highlightKeys: [/^size$/i, /^wheel size$/i, /compound/i, /^type$/i, /^usage$/i],
    headline: ["Grip Where", "It Counts."],
    sizeLabel: "Size",
    showBikeSizeFinder: false,
    showEmiNote: false,
    complementary: /\b(pumps?|tubes?|tools?|levers?)\b/i,
    complementaryTitle: "Finish the job",
    service: workshopService,
  },
  component: {
    noun: "component",
    specTitle: "Tech specs",
    specGroups: [
      { title: "Compatibility", match: /(compatib|size|diameter|clamp|mount|axle|standard|fit|width|length)/i },
      { title: "Technical details", match: /.*/ },
    ],
    highlightKeys: [/compatib/i, /material/i, /^weight$/i, /^type$/i],
    headline: ["Precision Parts.", "Set Up by Our Workshop."],
    sizeLabel: "Option",
    showBikeSizeFinder: false,
    showEmiNote: false,
    complementary: /\b(tools?)\b/i,
    complementaryTitle: "Finish the job",
    service: workshopService,
  },
  light: {
    noun: "light",
    specTitle: "Tech specs",
    specGroups: [
      { title: "Output", match: /(lumen|output|beam|mode|lens|visib)/i },
      { title: "Power", match: /(battery|run ?time|charg|usb)/i },
      { title: "Mounting & build", match: /(mount|water|weight|material|thermal|clamp)/i },
    ],
    highlightKeys: [/lumen/i, /battery/i, /modes?/i, /water/i],
    headline: ["See and", "Be Seen."],
    sizeLabel: "Option",
    showBikeSizeFinder: false,
    showEmiNote: false,
    complementary: /\b(lights?|bells?|mirrors?|helmets?)\b/i,
    complementaryTitle: "Pairs well with",
    service: whatsappService,
  },
  pump: {
    noun: "pump",
    specTitle: "Tech specs",
    specGroups: [
      { title: "Performance", match: /(pressure|psi|gauge|valve|hose|volume)/i },
      { title: "Build", match: /(type|material|base|handle|barrel|weight|size)/i },
    ],
    highlightKeys: [/max pressure/i, /valve/i, /gauge/i, /^type$/i],
    headline: ["Pressure,", "On Demand."],
    sizeLabel: "Option",
    showBikeSizeFinder: false,
    showEmiNote: false,
    complementary: /\b(tubes?|tools?|tyres?)\b/i,
    complementaryTitle: "Pairs well with",
    service: whatsappService,
  },
  tool: {
    noun: "tool",
    specTitle: "Tech specs",
    specGroups: [
      { title: "Fit & range", match: /(size|drive|torque|bit|accuracy|calibration|range|function)/i },
      { title: "Build", match: /(material|finish|type|handle|weight|case)/i },
    ],
    highlightKeys: [/^sizes?$/i, /torque range/i, /material/i, /accuracy/i],
    headline: ["The Right Tool", "for Every Bolt."],
    sizeLabel: "Option",
    showBikeSizeFinder: false,
    showEmiNote: false,
    complementary: /\b(tools?|pumps?)\b/i,
    complementaryTitle: "Pairs well with",
    service: workshopService,
  },
  shoe: {
    noun: "shoe",
    specTitle: "Fit & build",
    specGroups: [
      { title: "Fit & sizing", match: SIZE_FIT },
      { title: "Construction", match: /(upper|sole|closure|material|construction|design|weight|insole)/i },
      { title: "Compatibility", match: /(pedal|cleat|compatib)/i },
    ],
    highlightKeys: [/^sole$/i, /closure/i, /pedal/i, /^fit$/i],
    headline: ["Power to", "the Pedals."],
    sizeLabel: "Shoe size (EU)",
    showBikeSizeFinder: false,
    showEmiNote: false,
    complementary: null,
    complementaryTitle: "",
    service: whatsappService,
  },
  apparel: {
    noun: "item",
    specTitle: "Fit & fabric",
    specGroups: [
      { title: "Fit & sizing", match: SIZE_FIT },
      { title: "Fabric & build", match: /(material|fabric|construction|design|chamois|pad|weight|upf)/i },
    ],
    highlightKeys: [/^fit$/i, /(fabric|material)/i, /chamois|pad/i],
    headline: ["Kit That", "Keeps Up."],
    sizeLabel: "Size",
    showBikeSizeFinder: false,
    showEmiNote: false,
    complementary: null,
    complementaryTitle: "",
    service: whatsappService,
  },
  accessory: {
    noun: "accessory",
    specTitle: "Specifications",
    specGroups: [
      { title: "Fit & compatibility", match: /(compatib|fit|mount|diameter|clamp|size|length|width|axle)/i },
      { title: "Build", match: /(material|finish|construction|type|design|weight|padding)/i },
    ],
    highlightKeys: [/compatib/i, /material/i, /^type$/i, /^weight$/i],
    headline: ["Small Parts.", "Big Difference."],
    sizeLabel: "Size",
    showBikeSizeFinder: false,
    showEmiNote: false,
    complementary: null,
    complementaryTitle: "",
    service: whatsappService,
  },
};

function workshopService(name: string): ServiceCard {
  return {
    eyebrow: "Pro-Bikers workshop",
    title: "Need it installed?",
    body: "Our workshop fits and tunes parts in-house. Book a service and we'll set it up — and check it suits your bike.",
    cta: "Book a workshop service",
    href: "/servicing/schedule",
    whatsappText: `Hi Pro-Bikers, will the ${name} fit my bike?`,
  };
}

function whatsappService(name: string): ServiceCard {
  return {
    eyebrow: "Talk to a rider",
    title: "Questions before you buy?",
    body: "Message our team on WhatsApp — we'll help you choose the right option for how you ride.",
    cta: "Chat on WhatsApp",
    href: null,
    whatsappText: `Hi Pro-Bikers, I have a question about the ${name}.`,
  };
}

export function getProductProfile(product: KindInput): ProductProfile {
  const kind = detectProductKind(product);
  const def = PROFILES[kind];
  return { ...def, kind, service: def.service(product.name || "product") };
}

/* ───────────────────────── Spec sections ───────────────────────── */

export interface SpecSection {
  title: string;
  rows: [string, string][];
}

/**
 * Groups the product's specs by the profile's groups (first matching group wins), keeping the catalogue's own
 * key order inside a group. Anything unmatched lands in "Other details". "Key Features" and "In the box" keys are
 * excluded because the page shows them in their own tabs. Empty groups are dropped.
 */
export function buildSpecSections(specs: [string, string][], profile: Pick<ProductProfile, "specGroups">): SpecSection[] {
  const groups: SpecSection[] = profile.specGroups.map((g) => ({ title: g.title, rows: [] }));
  const other: SpecSection = { title: "Other details", rows: [] };
  for (const row of specs) {
    const [key] = row;
    if (KEY_FEATURES_RE.test(key) || IN_THE_BOX_RE.test(key)) continue;
    const idx = profile.specGroups.findIndex((g) => g.match.test(key));
    (idx >= 0 ? groups[idx] : other).rows.push(row);
  }
  return [...groups, other].filter((g) => g.rows.length > 0);
}

/** Items listed under an "Includes" / "In the box" spec, split into a list. */
export function parseInTheBox(specs: [string, string][]): string[] {
  const entry = specs.find(([k]) => IN_THE_BOX_RE.test(k));
  if (!entry) return [];
  return entry[1]
    .split(/\||·|,|;|\s\+\s/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export interface Highlight {
  value: string;
  label: string;
}

/**
 * Up to `max` headline facts for the dark highlights band: the profile's preferred spec keys first (one spec per
 * key pattern, no duplicate values), topped up with key features when the specs are thin.
 */
export function pickHighlights(
  specs: [string, string][],
  profile: Pick<ProductProfile, "highlightKeys">,
  keyFeatures: string[],
  max = 3
): Highlight[] {
  const out: Highlight[] = [];
  const usedKeys = new Set<string>();
  const usedValues = new Set<string>();
  for (const re of profile.highlightKeys) {
    if (out.length >= max) break;
    const hit = specs.find(([k, v]) => re.test(k) && !usedKeys.has(k) && !usedValues.has(v.toLowerCase()) && v.length <= 60);
    if (!hit) continue;
    usedKeys.add(hit[0]);
    usedValues.add(hit[1].toLowerCase());
    out.push({ value: hit[1], label: hit[0] });
  }
  for (const f of keyFeatures) {
    if (out.length >= max) break;
    if (f.length > 60 || usedValues.has(f.toLowerCase())) continue;
    usedValues.add(f.toLowerCase());
    out.push({ value: f, label: "Key feature" });
  }
  return out;
}

/* ───────────────────────── FAQs ───────────────────────── */

export function buildFaqs(
  product: Pick<DbProduct, "name" | "size">,
  profile: Pick<ProductProfile, "kind" | "noun">,
  specs: [string, string][]
): FaqItem[] {
  const delivery: FaqItem = {
    q: "How does delivery work?",
    a: "Delivery within Chennai is free. For other locations, message us on WhatsApp and we'll confirm the options for your pincode.",
  };
  const genuine: FaqItem = {
    q: "Is this a genuine product?",
    a: "Yes. Everything we sell is genuine stock and carries the manufacturer's warranty. Keep your invoice for any warranty claim.",
  };
  const spec = (re: RegExp) => specs.find(([k]) => re.test(k))?.[1];

  switch (profile.kind) {
    case "bike":
      return [
        { q: "How does EMI work?", a: "EMI and other payment options are shown at checkout before you pay." },
        { q: "Can I test ride it first?", a: "Yes. Visit our OMR store — message us first and we'll have the bike in your size ready." },
        { q: "Is the bike assembled?", a: "Every bike is assembled, adjusted and checked by our workshop before it reaches you." },
        delivery,
        { q: "Is the warranty genuine?", a: genuine.a },
      ];
    case "helmet": {
      const cert = spec(/certif/i);
      const items: FaqItem[] = [
        {
          q: "How do I choose my size?",
          a: `Measure around your head about 2 cm above your eyebrows and pick the size whose range includes it${product.size ? ` (this one: ${product.size})` : ""}. If you're between sizes, try both in store.`,
        },
      ];
      if (cert) items.push({ q: "Is it safety certified?", a: `Yes — this helmet is certified to ${cert}.` });
      items.push({ q: "When should I replace a helmet?", a: "Replace it after any crash impact, even if it looks undamaged, and whenever the shell or foam is cracked." });
      items.push(delivery);
      return items;
    }
    case "drivetrain":
    case "wheel-tyre":
    case "component":
      return [
        { q: "Will it fit my bike?", a: "Send us your bike model or the part you're replacing on WhatsApp and our workshop will confirm compatibility before you order." },
        { q: "Can you install it?", a: "Yes. Book a workshop service and we'll fit and tune it for you." },
        delivery,
        genuine,
      ];
    case "shoe":
    case "apparel":
      return [
        { q: "How do I pick my size?", a: "Sizes follow the brand's own chart. Try it on at our OMR store, or message us your usual size and we'll advise." },
        delivery,
        genuine,
      ];
    default:
      return [delivery, genuine];
  }
}

/* ───────────────────────── Bike size finder ───────────────────────── */

export interface HeightRange {
  min: number;
  max: number;
}

const LETTER_RANGES: Record<string, HeightRange> = {
  XXS: { min: 145, max: 155 },
  XS: { min: 152, max: 162 },
  S: { min: 160, max: 168 },
  SM: { min: 164, max: 172 },
  M: { min: 168, max: 176 },
  ML: { min: 172, max: 180 },
  L: { min: 176, max: 184 },
  XL: { min: 184, max: 193 },
  XXL: { min: 191, max: 200 },
};

/**
 * Indicative rider-height range for a frame size label: letter sizes, road sizes in cm (44–64) and MTB sizes in
 * inches (13–23). Returns null for anything else (the size finder is then hidden). Ranges are deliberately
 * generic — the UI tells the rider to confirm against the brand's geometry chart.
 */
export function bikeSizeRange(size: string): HeightRange | null {
  const s = size.trim().toUpperCase().replace(/\s+/g, "");
  const letter = s.replace(/[^A-Z]/g, "");
  if (letter && !/\d/.test(s) && LETTER_RANGES[letter]) return LETTER_RANGES[letter];
  const num = parseFloat(s);
  if (Number.isNaN(num)) return null;
  if (num >= 44 && num <= 64) {
    // Road frames: ~ +3 cm of rider height per cm of frame around a 54 cm ≈ 172–178 cm anchor.
    const mid = 175 + (num - 54) * 3;
    return { min: Math.round(mid - 4), max: Math.round(mid + 4) };
  }
  if (num >= 13 && num <= 23) {
    // MTB frames in inches: 15–16" S, 17–18" M, 19" L, 21" XL.
    const mid = 170 + (num - 17.5) * 4;
    return { min: Math.round(mid - 5), max: Math.round(mid + 5) };
  }
  return null;
}

/** The size whose range contains `heightCm`, else the size whose range centre is nearest. Null if none map. */
export function recommendBikeSize(heightCm: number, sizes: string[]): string | null {
  const mapped = sizes
    .map((s) => ({ s, r: bikeSizeRange(s) }))
    .filter((x): x is { s: string; r: HeightRange } => x.r !== null);
  if (mapped.length === 0) return null;
  const inside = mapped.filter(({ r }) => heightCm >= r.min && heightCm <= r.max);
  const pool = inside.length > 0 ? inside : mapped;
  pool.sort((a, b) => Math.abs((a.r.min + a.r.max) / 2 - heightCm) - Math.abs((b.r.min + b.r.max) / 2 - heightCm));
  return pool[0].s;
}

/* ───────────────────────── Colour swatches ───────────────────────── */

const COLOURS: [RegExp, string][] = [
  [/\bnavy\b/, "#1e2a4a"],
  [/\b(black|carbon|stealth|charcoal)\b/, "#111111"],
  [/\b(white|pearl|ivory)\b/, "#f4f4f5"],
  [/\b(red|crimson)\b/, "#d62828"],
  [/\b(gr[ae]y|graphite|gunmetal)\b/, "#9ca3af"],
  [/\bsilver\b/, "#c7ccd1"],
  [/\b(blue|cyan|teal)\b/, "#1d6fd8"],
  [/\b(green|olive|mint)\b/, "#16803d"],
  [/\b(yellow|lime)\b/, "#facc15"],
  [/\borange\b/, "#f97316"],
  [/\b(pink|magenta)\b/, "#ec4899"],
  [/\b(purple|violet)\b/, "#7c3aed"],
  [/\b(brown|tan|sand|beige)\b/, "#a16207"],
  [/\bgold\b/, "#c9a227"],
];

/** CSS background for a colour name ("Red/Grey" → split two-tone), or null when no colour word is recognised. */
export function colourSwatch(name: string): string | null {
  const parts = name
    .toLowerCase()
    .split(/[/&+,]|\band\b/)
    .map((p) => p.trim())
    .filter(Boolean);
  const hexes = parts
    .map((p) => COLOURS.find(([re]) => re.test(p))?.[1])
    .filter((h): h is string => Boolean(h));
  if (hexes.length === 0) return null;
  if (hexes.length === 1) return hexes[0];
  return `linear-gradient(135deg, ${hexes[0]} 0 50%, ${hexes[1]} 50% 100%)`;
}

/* ───────────────────────── Cross-sell ───────────────────────── */

type Candidate = Pick<DbProduct, "id" | "category" | "stock_status" | "stock_quantity"> & { tag?: string | null };

/**
 * Picks up to `max` complementary products, at most one per category so the row shows a range (helmet, light,
 * pump…) rather than four helmets. In-stock products come first; the input order breaks ties.
 */
export function pickComplementary<T extends Candidate>(candidates: T[], match: RegExp | null, excludeId: string | undefined, max = 4): T[] {
  if (!match) return [];
  const inStock = (p: T) => p.stock_status !== "Out of Stock" && (p.stock_quantity ?? 0) > 0;
  const pool = candidates
    .filter((p) => p.id !== excludeId && match.test(`${p.category || ""} ${p.tag || ""}`.replace(/[-_]/g, " ")))
    .sort((a, b) => Number(inStock(b)) - Number(inStock(a)));
  const seen = new Set<string>();
  const out: T[] = [];
  for (const p of pool) {
    const cat = (p.category || "").toLowerCase();
    if (seen.has(cat)) continue;
    seen.add(cat);
    out.push(p);
    if (out.length >= max) break;
  }
  return out;
}
