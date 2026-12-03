/**
 * Everything editable about the About-page scroll story lives here: copy, images, scroll lengths, odometer
 * keyframes and the progress-rail years. The components only read this file.
 *
 * Scroll lengths are in vh: 100 = one screen of scrolling. A scene's own animations are expressed as fractions
 * (0..1) of its length, so changing `length` stretches or compresses a scene without touching any code.
 */

export type SceneId = "establish" | "tracking" | "race" | "workshop" | "explore" | "beacon";

/** How a scene arrives on screen: a fast diagonal clip-path wipe, or a short crossfade with a slight zoom. */
export type SceneEnter = "wipe" | "fade";

export interface StoryImage {
  src: string;
  /** Empty string = decorative (alt=""). */
  alt: string;
  /** Intrinsic size, so the browser reserves space and never shifts layout. */
  width: number;
  height: number;
  /** True for the original illustrations standing in for photos that don't exist yet. */
  illustration?: boolean;
}

export interface SceneBase {
  id: SceneId;
  /** Scroll length in vh. */
  length: number;
  enter: SceneEnter;
  /** Announced to screen readers (aria-live) when the scene becomes active. */
  chapter: string;
}

const IMG = "/about/story";

export const STORY = {
  /** ScrollTrigger scrub smoothing, in seconds. */
  scrub: 0.6,
  /** Length of a scene cut (wipe / crossfade), in vh, taken from the end of the previous scene. */
  transitionLength: 30,
  /** Years on the bottom progress rail; each lights up once the odometer passes it. */
  railYears: [1975, 1994, 2000, 2012, 2025],

  establish: {
    id: "establish",
    length: 150,
    enter: "fade",
    chapter: "Our Journey: 50 Years of Cycling Excellence",
    badge: "Established 1975 · Balaji Cycles to Pro-Bikers",
    headline: { before: "Our Journey:", highlight: "50 Years", after: "of Cycling Excellence" },
    scrollCue: "Scroll to ride",
    image: {
      src: `${IMG}/01-city-wide.svg`,
      alt: "Illustration: Chennai at dawn seen from high above, a lone rider on the road into the city",
      width: 2400,
      height: 1350,
      illustration: true,
    },
  },

  tracking: {
    id: "tracking",
    length: 150,
    enter: "wipe",
    chapter: "1975: Balaji Cycles",
    year: "1975",
    /** Rendered as rich text: **bold** segments are wrapped in <strong>. */
    body: "Our story began in 1975 with the inception of **Balaji Cycles** by Mr. L Bala Sundaram, establishing Chennai's first organization to deal with original spares in India.",
    image: {
      src: `${IMG}/02-shop-1975.webp`,
      alt: "The early Balaji Cycles spares counter, with the team behind it and parts hanging from the ceiling",
      width: 960,
      height: 644,
    },
    /** Horizontal camera pan across the scene, in % of the image width (negative = towards the left). */
    panPercent: -8,
    /** Scale held during the pan so the edges never show. */
    panScale: 1.15,
  },

  race: {
    id: "race",
    length: 300,
    enter: "wipe",
    chapter: "1994 to 2012: from Balaji Cycles to Pro-Bikers",
    panels: [
      { year: "1994", body: "Mr. Suresh joins as co-owner." },
      { year: "2000", body: "Mr. Viswanath (Vissu) joins as co-owner." },
      {
        year: "2012",
        body: "Over five decades of growth, co-owners Mr. Suresh and Mr. Viswanath evolved the business into **Pro-Bikers** in 2012.",
      },
    ],
    background: {
      src: `${IMG}/03-road-bg.svg`,
      alt: "",
      width: 4800,
      height: 1350,
      illustration: true,
    },
    rider: {
      src: `${IMG}/03-rider-cutout.svg`,
      alt: "",
      width: 700,
      height: 560,
      illustration: true,
    },
  },

  workshop: {
    id: "workshop",
    length: 120,
    enter: "fade",
    chapter: "Craft and trust",
    heading: "Craft & trust",
    callouts: [
      { value: "100%", label: "Authorized Dealer" },
      { value: "GCN", label: "Recognized Hub" },
    ],
    image: {
      src: `${IMG}/04-workshop-side.svg`,
      alt: "Illustration: a road bike clamped in a workshop stand while a mechanic adjusts the rear derailleur",
      width: 1600,
      height: 900,
      illustration: true,
    },
  },

  explore: {
    id: "explore",
    length: 150,
    enter: "wipe",
    chapter: "Today: 50,000+ happy cyclists",
    counters: [
      { to: 50000, suffix: "+", label: "Happy Cyclists" },
      { to: 50, suffix: "+", label: "Years of Excellence" },
    ],
    body: "Today, we stand as one of India's largest and most trusted premium cycling destinations.",
    image: {
      src: `${IMG}/05-community.webp`,
      alt: "The Pro-Bikers workshop team in matching blue team shirts in front of the tool wall",
      width: 1024,
      height: 384,
    },
  },

  beacon: {
    id: "beacon",
    length: 200,
    enter: "fade",
    chapter: "National Winner 2025: L. B. Suresh Kumar",
    badge: "National Winner 2025",
    name: "L. B. Suresh Kumar",
    body: "Winner of 5 Trek Dealer Awards 2025 (Balaji Cycle Agencies / Pro-Bikers)",
    awards: ["5x Trek Dealer Awards 2025", "Diamond Category Performer"],
    endCard: {
      title: "Pro-Bikers",
      subtitle: "Since 1975",
      ctas: [
        { label: "Visit the store", href: "/contact" },
        { label: "Shop bikes", href: "/shop" },
      ],
    },
    image: {
      src: `${IMG}/06-trophies.webp`,
      alt: "L. B. Suresh Kumar seated behind the five Trek Dealer Awards 2025 trophies",
      width: 819,
      height: 1024,
    },
  },

  /**
   * Odometer keyframes: the year rolls to `year` between `from` and `to` (fractions of that scene's length).
   * The odometer shows 1975 from the start of "tracking".
   */
  odometer: [
    { scene: "race", from: 0.13, to: 0.3, year: 1994 },
    { scene: "race", from: 0.47, to: 0.58, year: 2000 },
    { scene: "race", from: 0.75, to: 0.87, year: 2012 },
    { scene: "beacon", from: 0, to: 0.2, year: 2025 },
  ],
} as const;

export const SCENE_ORDER: SceneId[] = ["establish", "tracking", "race", "workshop", "explore", "beacon"];

export type StoryConfig = typeof STORY;
