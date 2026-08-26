import { brandsBySubcategory } from "./brands";

export interface AccessorySubcategory {
  name: string;
  items?: string[];
  href: string;
}

export interface AccessoryCategory {
  name: string;
  href: string;
  subcategories?: AccessorySubcategory[];
}

export const accessoryCategories: AccessoryCategory[] = [
  {
    name: "Helmets",
    href: "/accessories?category=helmets",
    subcategories: [
      { name: "Aero", href: "/accessories?category=helmets&type=aero" },
      { name: "Road", href: "/accessories?category=helmets&type=road" },
      { name: "MTB", href: "/accessories?category=helmets&type=mtb" },
      { name: "Commute", href: "/accessories?category=helmets&type=commute" },
      { name: "Kids", href: "/accessories?category=helmets&type=kids" },
    ],
  },
  {
    name: "Lights",
    href: "/accessories?category=lights",
    subcategories: [
      { name: "Front", href: "/accessories?category=lights&type=front" },
      { name: "Rear", href: "/accessories?category=lights&type=rear" },
      { name: "Combo", href: "/accessories?category=lights&type=combo" },
      { name: "Mounts", href: "/accessories?category=lights&type=mounts" },
    ],
  },
  {
    name: "Pumps",
    href: "/accessories?category=pumps",
    subcategories: [
      { name: "Floor Pumps", href: "/accessories?category=pumps&type=floor" },
      { name: "Hand / Mini Pumps", href: "/accessories?category=pumps&type=mini" },
      { name: "CO2 Inflators", href: "/accessories?category=pumps&type=co2" },
      { name: "Shock Pumps", href: "/accessories?category=pumps&type=shock" },
    ],
  },
  {
    name: "Locks",
    href: "/accessories?category=locks",
    subcategories: [
      { name: "Cable Locks", href: "/accessories?category=locks&type=cable" },
      { name: "U-Locks", href: "/accessories?category=locks&type=ulock" },
      { name: "Chain Locks", href: "/accessories?category=locks&type=chain" },
      { name: "Folding Locks", href: "/accessories?category=locks&type=folding" },
    ],
  },
  {
    name: "Tools",
    href: "/accessories?category=tools",
    subcategories: [
      { name: "Multi-Tools", href: "/accessories?category=tools&type=multitool" },
      { name: "Torque Wrenches", href: "/accessories?category=tools&type=torque" },
      { name: "Chain Tools & Pliers", href: "/accessories?category=tools&type=chain-tools" },
      { name: "Tyre Levers", href: "/accessories?category=tools&type=levers" },
      { name: "Workshop Stands & Tools", href: "/accessories?category=tools&type=workshop" },
    ],
  },
  {
    name: "Bike care",
    href: "/accessories?category=bike-care",
    subcategories: [
      { name: "Cleaners & Degreasers", href: "/accessories?category=bike-care&type=cleaners" },
      { name: "Chain Lubes & Wax", href: "/accessories?category=bike-care&type=lubes" },
      { name: "Polish & Frame Protect", href: "/accessories?category=bike-care&type=protect" },
      { name: "Cleaning Brushes & Kits", href: "/accessories?category=bike-care&type=brushes" },
    ],
  },
  {
    name: "Bike storage",
    href: "/accessories?category=bike-storage",
    subcategories: [
      { name: "Wall Mounts & Hangers", href: "/accessories?category=bike-storage&type=wall-mount" },
      { name: "Floor Display Stands", href: "/accessories?category=bike-storage&type=floor-stand" },
      { name: "Ceiling Hoists", href: "/accessories?category=bike-storage&type=ceiling" },
      { name: "Bike Covers", href: "/accessories?category=bike-storage&type=covers" },
    ],
  },
  {
    name: "Bags",
    href: "/accessories?category=bags",
    subcategories: [
      { name: "Saddle Bags", href: "/accessories?category=bags&type=saddle" },
      { name: "Handlebar Bags", href: "/accessories?category=bags&type=handlebar" },
      { name: "Frame Bags", href: "/accessories?category=bags&type=frame" },
    ],
  },
  {
    name: "Hydration",
    href: "/accessories?category=hydration",
    subcategories: [
      { name: "Bottles", href: "/accessories?category=hydration&type=bottles" },
      { name: "Bottle Cage", href: "/accessories?category=hydration&type=cage" },
    ],
  },
  {
    name: "Car Racks",
    href: "/accessories?category=car-racks",
  },
  {
    name: "Record Your Training",
    href: "/accessories?category=training-tech",
    subcategories: [
      { name: "Computers", href: "/accessories?category=training-tech&type=computers" },
      { name: "Sensors", href: "/accessories?category=training-tech&type=sensors" },
      { name: "Computer Mounts", href: "/accessories?category=training-tech&type=mounts" },
      { name: "Heart Rate Monitors", href: "/accessories?category=training-tech&type=hrm" },
      { name: "Power Meters", href: "/accessories?category=training-tech&type=power" },
      { name: "Smartwatches", href: "/accessories?category=training-tech&type=smartwatch" },
      { name: "Earphones", href: "/accessories?category=training-tech&type=earphones" },
    ],
  },
  {
    name: "Indoor Training",
    href: "/accessories?category=indoor-training",
    subcategories: [
      { name: "Trainers & Rollers", href: "/accessories?category=indoor-training&type=trainers" },
      { name: "Floor Mats", href: "/accessories?category=indoor-training&type=mats" },
      { name: "Trainer Accessories", href: "/accessories?category=indoor-training&type=accessories" },
    ],
  },
];

export const apparelCategories = [
  { name: "Cycling Jerseys", href: "/apparels?category=jerseys" },
  { name: "Cycling Shorts", href: "/apparels?category=shorts" },
  { name: "Cycling Bib Shorts", href: "/apparels?category=bib-shorts" },
  { name: "Gloves", href: "/apparels?category=gloves" },
  { name: "Socks", href: "/apparels?category=socks" },
  { name: "Eyewear", href: "/apparels?category=eyewear" },
  { name: "Jackets/ Rainwear", href: "/apparels?category=jackets-rainwear" },
  { name: "Triathlon", href: "/apparels?category=triathlon" },
  { name: "Arm Covers", href: "/apparels?category=arm-covers" },
  { name: "Leg Covers", href: "/apparels?category=leg-covers" },
  { name: "Cycling Shoes", href: "/apparels?category=shoes" },
  { name: "Cycling Shoe Covers", href: "/apparels?category=shoe-covers" },
];

export const accessoryBrands = {
  Helmets: brandsBySubcategory.helmets,
  Lights: brandsBySubcategory.lights,
  Pumps: ["Topeak", "Lezyne", "Bontrager", "Birzman", "Giyo", "Park Tool"],
  Locks: ["Abus", "Kryptonite", "Hiplok", "Master Lock", "Giant"],
  Tools: ["Park Tool", "Topeak", "Lezyne", "Birzman", "Shimano PRO", "Feedback Sports"],
  "Bike care": ["Muc-Off", "Finish Line", "Squirt", "WD-40 Bike", "Shimano", "Morgan Blue"],
  "Bike storage": ["Feedback Sports", "Topeak", "Saris", "Delta Cycle", "Steadyrack"],
  "Bottle Cage": brandsBySubcategory.bottleCage,
  Hydration: brandsBySubcategory.bottleCage,
  Bags: ["Trek", "Bontrager", "Topeak", "Ortlieb"],
  "Car Racks": ["Thule", "Saris", "Yakima"],
  "Record Your Training": ["Garmin", "Wahoo", "Bryton", "Magene"],
  "Indoor Training": ["Wahoo", "Tacx", "Elite", "Minoura", "Magene"],
};

export const apparelBrands = {
  "Cycling Jerseys": brandsBySubcategory.jerseys,
  "Cycling Shorts": ["Castelli", "Shimano", "Apace", "Scott"],
  "Cycling Bib Shorts": brandsBySubcategory.bibShorts,
  Gloves: brandsBySubcategory.gloves,
  Socks: ["Castelli", "Apace", "Prong Horn", "Defeet", "Specialized", "Shimano"],
  Eyewear: ["Oakley", "100%", "Scicon", "Rudy Project", "POC", "Tifosi"],
  "Jackets/ Rainwear": ["Castelli", "Sportful", "Gore Wear", "Scott", "Shimano"],
  Triathlon: ["2XU", "Castelli", "Zone3", "Huub", "Orca", "Prong Horn"],
  "Arm Covers": ["Castelli", "Apace", "Prong Horn"],
  "Leg Covers": ["Castelli", "Apace", "Prong Horn"],
  "Cycling Shoes": ["Shimano", "Sidi", "Giro", "Specialized", "Scott"],
  "Cycling Shoe Covers": ["Castelli", "Shimano", "Giro"],
};
