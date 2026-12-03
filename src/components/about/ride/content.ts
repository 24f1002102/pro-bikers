/**
 * All About-page copy and photos, in ride order. Nothing here is new copy: it is the About page's content
 * (hero, stats, timeline, leaders, achievements, customers, team), regrouped into beats.
 */
import balajiStoreVintage from "@/assets/about/balaji_store_vintage.jpg";
import probikersStory from "@/assets/about/probikers_story.jpg";
import balajiInsideStore from "@/assets/about/balaji_inside_store.jpg";
import sureshEcrArticle from "@/assets/about/suresh_ecr_article.jpg";
import probikersTeamModern from "@/assets/about/probikers_team_modern.jpg";
import sureshAwards from "@/assets/about/suresh_awards.jpg";
import ajithCustomer from "@/assets/about/ajith.jpg";
import stalinCustomer from "@/assets/about/stalin.jpg";
import sivaCustomer from "@/assets/about/siva.jpg";
import trishaCustomer from "@/assets/about/trisha.jpg";
import scottAwards2026 from "@/assets/about/scott_awards_2026.jpg";
import raleighMeet2026 from "@/assets/about/raleigh_meet_2026.jpg";
import cannondaleLab71 from "@/assets/about/cannondale_lab71.jpg";

export interface Photo {
  src: string;
  alt: string;
  /** Intrinsic size: the photo is always shown whole, at its own aspect ratio. */
  width: number;
  height: number;
}

export const PHOTOS = {
  balajiStore: { src: balajiStoreVintage, alt: "The original Balaji Cycles store, Chennai", width: 666, height: 960 },
  timelinePoster: { src: probikersStory, alt: "The Story of Pro-Bikers Timeline Poster", width: 819, height: 1024 },
  sureshAwards: { src: sureshAwards, alt: "L. B. Suresh Kumar with 5 Trek Dealer Awards 2025", width: 819, height: 1024 },
  leaders: { src: balajiInsideStore, alt: "L. B. Suresh Kumar & Viswanath (Vissu) inside the store", width: 960, height: 644 },
  ecrArticle: { src: sureshEcrArticle, alt: "Newspaper feature on Suresh and ECR rider safety", width: 1024, height: 709 },
  team: { src: probikersTeamModern, alt: "Pro-Bikers Expert Team", width: 1024, height: 384 },
} satisfies Record<string, Photo>;

export const HERO = {
  badge: "Established 1975 • Balaji Cycles to Pro-Bikers",
  titleBefore: "Our Journey:",
  titleHighlight: "50 Years",
  titleAfter: "of Cycling Excellence",
  cue: "Scroll to ride",
};

export const ORIGIN = {
  year: "1975",
  title: "Balaji Cycles",
  body: "Our story began in 1975 with the inception of Balaji Cycles by Mr. L Bala Sundaram, establishing Chennai's first organization to deal with original spares in India.",
};

export const TIMELINE_INTRO = {
  badge: "Our Timeline",
  title: "Heritage & Key Milestones",
  body: "How we grew from a single local cycle shop to the Best Bike Shop in the World.",
};

export const MILESTONES = [
  { year: "1975", title: "Inception of Balaji Cycles", desc: "Founded by Mr. L Bala Sundaram as a pioneering neighborhood cycle shop in Chennai." },
  { year: "1980", title: "Original Spares Pioneer", desc: "Balaji Cycles became the first organization to deal with original spares in India, setting a benchmark for quality." },
  { year: "1994", title: "Mr. Suresh Joins", desc: "Mr. Suresh joined Balaji Cycles, bringing handcrafting expertise and hands-on dedication to local riders." },
  { year: "2000", title: "Mr. Viswanath (Vissu) Joins", desc: "After graduation, Mr. Viswanath (aka Vissu) joined Balaji Cycles, strengthening the leadership team." },
  { year: "2005", title: "Premium International Bikes", desc: "Launched premium international bikes in India, later becoming a trendsetter in the country's high-end cycling scene." },
  { year: "2010", title: "Co-founded Tamil Nadu Cycling Club", desc: "Co-founded the Tamil Nadu Cycling Club (TCC) to foster and encourage the local cycling community." },
  { year: "2012", title: "Launch of Pro-Bikers", desc: "Officially launched Pro-Bikers in India as a premium boutique for high-performance biking." },
  { year: "2015", title: "World Travelers Hub", desc: "Recognized as a premier cycling hub for international and world travelers passing through South India." },
  { year: "2019", title: "Scale Expansion", desc: "Grew to become one of the largest and most successful premium cycling businesses in India." },
  { year: "2022", title: "GCN Award Winner", desc: "Won the prestigious Global Cycling Network (GCN) Award for 'The Best Bike Shop in the World'." },
];

export const TODAY = {
  kicker: "Today",
  body: "Over five decades of growth, co-owners Mr. Suresh (who joined in 1994) and Mr. Viswanath (Vissu, who joined in 2000) evolved the business into Pro-Bikers in 2012. Today, we stand as one of India's largest and most trusted premium cycling destinations.",
};

export const STATS = [
  { value: 50, suffix: "+", display: "50+", label: "Years of Excellence" },
  { value: 50000, suffix: "+", display: "50,000+", label: "Happy Cyclists" },
  { value: 100, suffix: "%", display: "100%", label: "Authorized Dealer" },
  { value: null, suffix: "", display: "GCN", label: "Recognized Hub" },
] as const;

export const WINNER = {
  badge: "National Winner 2025",
  name: "L. B. Suresh Kumar",
  body: "Winner of 5 Trek Dealer Awards 2025 (Balaji Cycle Agencies / Pro-Bikers)",
  pills: ["5x Trek Dealer Awards 2025", "Diamond Category Performer"],
};

export const LEADERS = {
  badge: "Meet Our Leaders",
  title: "L. B. Suresh Kumar & Viswanath (Vissu)",
  subtitle: "Carrying Forward a 50-Year Legacy",
  /** **bold** segments are rendered in <strong>. */
  p1: "The foundation of our journey was laid in 1975 by **Mr. L Bala Sundaram**, who established **Balaji Cycles**, which pioneered the distribution of original bicycle spares in India.",
  p2: "**Mr. Suresh** joined in 1994, bringing hands-on passion for repairing hubs and building custom setups. In 2000, after graduation, **Mr. Viswanath (Vissu)** joined, cementing the core leadership team.",
  p3: "Together, Suresh and Vissu co-founded the **Tamil Nadu Cycling Club** in 2010 to nurture the local community, and launched **Pro-Bikers** in 2012. Under their joint leadership, Pro-Bikers became a global hub for cycling excellence and won the GCN Best Bike Shop in the World award.",
  quote: "We treat every bike that comes to our shop with genuine craftsmanship and dedication. From commuter cycles to high-end carbon racers, cycling is truly in our blood.",
  quoteBy: "— Suresh & Vissu, Leaders & Co-owners",
};

export const ACHIEVEMENTS = {
  badge: "Achievements",
  title: "Recognized Nationally & Globally",
  subtitle: "Setting the standard for cycling excellence in India",
  body: "From humble neighborhood roots to global recognition, Pro-Bikers has continuously raised the bar for premium cycling boutiques, authorized dealership service, and consumer advocacy.",
};

export const AWARDS = [
  {
    id: "award-scott",
    title: "Scott Week 2026 Awards",
    subtitle: "Best Overall Performance and Best Content Creator",
    description: "Best Overall Performance and Best Content Creator - at Scott Week, 2026.",
    photo: { src: scottAwards2026, alt: "Scott Week 2026 Awards", width: 833, height: 1024 },
  },
  {
    id: "award-suncross",
    title: "Suncross Bikes Milestone 2026",
    subtitle: "Top Performer Award",
    description: "Top Performer Award from Suncross bikes for achieving the milestone of selling 100 pairs of Original 3T Carbon Wheels.",
    photo: { src: raleighMeet2026, alt: "Suncross Bikes Milestone 2026", width: 775, height: 1024 },
  },
  {
    id: "award-cannondale",
    title: "Cannondale LAB71 Limited Edition",
    subtitle: "Elite Toolkit Box Award",
    description: "Probikers received the The Limited Edition Cannondale Lab 71 Toolkit Box - No. 24 out of 30 worldwide.",
    photo: { src: cannondaleLab71, alt: "Cannondale LAB71 Limited Edition", width: 1024, height: 1003 },
  },
] as const;

export const RECOGNITION = [
  {
    title: "5x Trek Dealer Awards 2025",
    description: "Awarded Top Performer in Diamond Category, Road Category, Consumer Campaigns, Retail Incentive, and G.A.R.T Athlete Seeding.",
  },
  {
    title: "50+ Years Legacy (Balaji Cycles)",
    description: "Growing from Chennai's humble Balaji Cycles in 1975 to the benchmark Pro-Bikers premier boutique today.",
  },
  {
    title: "Times of India & GCN Features",
    description: "Recognized nationally and internationally for ECR rider safety advocacy and benchmark technical service quality.",
  },
];

export const CUSTOMERS = {
  badge: "Meet Our Customers",
  title: "Decades of Trust & Community Stories",
  subtitle: "Generations of riders sharing their love of cycling",
  body: "For 50 years, generations of riders have trusted us. From parents buying their child's very first cycle at Balaji Cycles to endurance athletes riding 1,000 km Brevets on Pro-Bikers setups.",
};

export const STORIES = [
  {
    id: "story-ramesh",
    name: "Ramesh Chandran",
    role: "Veteran Cyclist & Randonneur",
    bikes: "7 Bikes Bought Over 16 Years",
    comment:
      "I have bought 7 bicycles in the last 16 years. What more should I say. The very idea of cycling landscape what we see in Chennai and beyond all started from here. And the credit goes to none other than Suresh and his team!",
    rating: 5,
  },
  {
    id: "story-arvind",
    name: "Dr. Arvind Nathan",
    role: "ECR Endurance Rider",
    bikes: "Specialized & Scott Rider",
    comment:
      "Balaji Cycle Store was where I got my first bicycle 25 years ago. Today, Pro-Bikers is still the only place I trust for my high-performance carbon road bikes and ECR weekend prep.",
    rating: 5,
  },
  {
    id: "story-priya",
    name: "Priya Sundaram",
    role: "Commuter & Triathlete",
    bikes: "Trek Domane Owner",
    comment:
      "Suresh Sir and his team carry five decades of genuine knowledge. The level of personal attention, wheel truing skill, and bike fitting is unmatched in South India.",
    rating: 5,
  },
];

export const CELEBRITIES = [
  { name: "Ajith Kumar", subtitle: "Actor & Professional Racer", bike: "Scott Addict RC Road Bike", photo: { src: ajithCustomer, alt: "Ajith Kumar", width: 820, height: 1024 } },
  { name: "M.K. Stalin", subtitle: "ex CM of Tamil Nadu", bike: "Pedaleze Electric Bike", photo: { src: stalinCustomer, alt: "M.K. Stalin", width: 1024, height: 854 } },
  { name: "Siva", subtitle: "Filmmaker & Director", bike: "Trek Marlin Mountain Bike", photo: { src: sivaCustomer, alt: "Siva", width: 941, height: 1024 } },
  { name: "Trisha Krishnan", subtitle: "Actress", bike: "Trek FX Hybrid Bike", photo: { src: trishaCustomer, alt: "Trisha Krishnan", width: 890, height: 1024 } },
];

export const TEAM = {
  badge: "Our Team",
  title: "Meet Our Expert Team",
  body: "Our master mechanics, wheel builders, and technical specialists are trained to handle elite race bikes, professional fittings, and comprehensive restorations.",
  photoBadge: "Master Workshop Crew",
  photoTitle: "The Pro-Bikers Technical Staff",
  photoBody: "Decades of combined hands-on craftsmanship and certified technical excellence",
  skills: [
    { icon: "wrench", title: "Master Wheel Truers", body: "Specialists in spoke tensioning, rim truing, and custom handbuilt wheelsets for road and trail." },
    { icon: "shield", title: "Retül Fit Specialists", body: "Certified biomechanical bike fitters optimizing cleat alignment, saddle height, and aero position." },
    { icon: "check", title: "Drivetrain Overhaul", body: "Certified technicians for Shimano Di2, SRAM AXS, hydraulic brake bleeding, and suspension service." },
    { icon: "heart", title: "Customer Support", body: "Dedicated advisors assisting every rider in finding the ideal bicycle size, gear, and accessories." },
  ],
} as const;

export const ARRIVAL = {
  kicker: "You have arrived",
  title: "Pro-Bikers",
  subtitle: "Since 1975 · Chennai",
  ctas: [
    { label: "Visit the store", href: "/contact" },
    { label: "Shop bikes", href: "/shop" },
  ],
};
