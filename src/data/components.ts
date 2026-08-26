export interface ComponentSubcategory {
  name: string;
  href: string;
}

export interface ComponentCategory {
  name: string;
  href: string;
  subcategories?: ComponentSubcategory[];
}

export const componentCategories: ComponentCategory[] = [
  {
    name: "Group sets",
    href: "/components?category=groupsets",
    subcategories: [
      { name: "Road Groupsets", href: "/components?category=groupsets&type=road" },
      { name: "MTB Groupsets", href: "/components?category=groupsets&type=mtb" },
      { name: "Gravel Groupsets", href: "/components?category=groupsets&type=gravel" },
      { name: "Electronic Di2 / AXS", href: "/components?category=groupsets&type=electronic" },
    ],
  },
  {
    name: "Drivetrain",
    href: "/components?category=drivetrain",
    subcategories: [
      { name: "Cranksets & Chainrings", href: "/components?category=drivetrain&type=cranksets" },
      { name: "Rear Derailleurs", href: "/components?category=drivetrain&type=rear-derailleur" },
      { name: "Front Derailleurs", href: "/components?category=drivetrain&type=front-derailleur" },
      { name: "Shift / Brake Levers", href: "/components?category=drivetrain&type=shifters" },
    ],
  },
  {
    name: "Brakes",
    href: "/components?category=brakes",
    subcategories: [
      { name: "Hydraulic Disc Brakes", href: "/components?category=brakes&type=hydraulic" },
      { name: "Mechanical Disc Brakes", href: "/components?category=brakes&type=mechanical" },
      { name: "Rim Brake Calipers", href: "/components?category=brakes&type=rim" },
      { name: "Disc Rotors & Brake Pads", href: "/components?category=brakes&type=rotors-pads" },
    ],
  },
  {
    name: "Wheels",
    href: "/components?category=wheels",
    subcategories: [
      { name: "Carbon Road Wheelsets", href: "/components?category=wheels&type=carbon-road" },
      { name: "Alloy Road Wheelsets", href: "/components?category=wheels&type=alloy-road" },
      { name: "MTB & Gravel Wheels", href: "/components?category=wheels&type=mtb-gravel" },
      { name: "Hubs, Spokes & Quick Releases", href: "/components?category=wheels&type=hubs-spokes" },
    ],
  },
  {
    name: "Tyres & Tubes",
    href: "/components?category=tyres-tubes",
    subcategories: [
      { name: "Road Tyres (Clincher & Tubeless)", href: "/components?category=tyres-tubes&type=road-tyres" },
      { name: "Gravel & MTB Tyres", href: "/components?category=tyres-tubes&type=mtb-tyres" },
      { name: "Inner Tubes & TPU Tubes", href: "/components?category=tyres-tubes&type=tubes" },
      { name: "Tubeless Valves & Sealant", href: "/components?category=tyres-tubes&type=tubeless-spares" },
    ],
  },
  {
    name: "Pedals",
    href: "/components?category=pedals",
    subcategories: [
      { name: "Clipless Road Pedals", href: "/components?category=pedals&type=road-clipless" },
      { name: "Clipless MTB Pedals", href: "/components?category=pedals&type=mtb-clipless" },
      { name: "Flat / Platform Pedals", href: "/components?category=pedals&type=flat-pedals" },
      { name: "Cleats & Replacement Spares", href: "/components?category=pedals&type=cleats" },
    ],
  },
  {
    name: "Saddles",
    href: "/components?category=saddles",
    subcategories: [
      { name: "Road Performance Saddles", href: "/components?category=saddles&type=road" },
      { name: "MTB & Enduro Saddles", href: "/components?category=saddles&type=mtb" },
      { name: "Triathlon / TT Saddles", href: "/components?category=saddles&type=tt" },
      { name: "Short-Nose & Ergonomic Saddles", href: "/components?category=saddles&type=ergonomic" },
    ],
  },
  {
    name: "Handlebars",
    href: "/components?category=handlebars",
    subcategories: [
      { name: "Drop Bars (Road / Gravel Flare)", href: "/components?category=handlebars&type=drop" },
      { name: "Flat Bars & Riser Bars", href: "/components?category=handlebars&type=flat" },
      { name: "Aero & TT Extensions", href: "/components?category=handlebars&type=aero-tt" },
      { name: "Handlebar Tape & Plugs", href: "/components?category=handlebars&type=bar-tape" },
    ],
  },
  {
    name: "Stems",
    href: "/components?category=stems",
    subcategories: [
      { name: "Alloy Lightweight Stems", href: "/components?category=stems&type=alloy" },
      { name: "Carbon Stems", href: "/components?category=stems&type=carbon" },
      { name: "Integrated Cable Routing Stems", href: "/components?category=stems&type=integrated" },
    ],
  },
  {
    name: "Seat posts",
    href: "/components?category=seat-posts",
    subcategories: [
      { name: "Carbon Seatposts", href: "/components?category=seat-posts&type=carbon" },
      { name: "Alloy Seatposts", href: "/components?category=seat-posts&type=alloy" },
      { name: "Dropper Seatposts & Remotes", href: "/components?category=seat-posts&type=dropper" },
      { name: "Seat Clamps & Adapters", href: "/components?category=seat-posts&type=clamps" },
    ],
  },
  {
    name: "Chains",
    href: "/components?category=chains",
    subcategories: [
      { name: "12-Speed Chains", href: "/components?category=chains&type=12-speed" },
      { name: "11-Speed Chains", href: "/components?category=chains&type=11-speed" },
      { name: "9 & 10-Speed Chains", href: "/components?category=chains&type=9-10-speed" },
      { name: "Missing Links & Chain Pins", href: "/components?category=chains&type=quick-links" },
    ],
  },
  {
    name: "Cockpit",
    href: "/components?category=cockpit",
    subcategories: [
      { name: "One-Piece Integrated Carbon Cockpit", href: "/components?category=cockpit&type=integrated" },
      { name: "Integrated Headset & Spacers", href: "/components?category=cockpit&type=headsets" },
      { name: "GPS Out-Front Mounts", href: "/components?category=cockpit&type=mounts" },
      { name: "Handlebar Grips", href: "/components?category=cockpit&type=grips" },
    ],
  },
  {
    name: "Cassettes",
    href: "/components?category=cassettes",
    subcategories: [
      { name: "12-Speed Road & MTB Cassettes", href: "/components?category=cassettes&type=12-speed" },
      { name: "11-Speed Road Cassettes", href: "/components?category=cassettes&type=11-speed" },
      { name: "10 & 9-Speed Cassettes", href: "/components?category=cassettes&type=9-10-speed" },
      { name: "Freehub Bodies & Lockrings", href: "/components?category=cassettes&type=freehubs" },
    ],
  },
  {
    name: "Bottom Brackets",
    href: "/components?category=bottom-brackets",
    subcategories: [
      { name: "Threaded BSA / Italian", href: "/components?category=bottom-brackets&type=threaded" },
      { name: "PressFit (BB86 / BB92 / PF30)", href: "/components?category=bottom-brackets&type=pressfit" },
      { name: "T47 Inboard / Outboard", href: "/components?category=bottom-brackets&type=t47" },
      { name: "Ceramic Bearing Upgrades", href: "/components?category=bottom-brackets&type=ceramic" },
    ],
  },
  {
    name: "Small parts",
    href: "/components?category=small-parts",
    subcategories: [
      { name: "Rear Derailleur Hangers", href: "/components?category=small-parts&type=hangers" },
      { name: "Brake & Shift Cables / Housings", href: "/components?category=small-parts&type=cables" },
      { name: "Titanium & Alloy Bolts", href: "/components?category=small-parts&type=bolts" },
      { name: "Thru Axles & Skewers", href: "/components?category=small-parts&type=axles" },
    ],
  },
  {
    name: "Shimano",
    href: "/components?brand=Shimano",
    subcategories: [
      { name: "Dura-Ace R9200 Di2", href: "/components?brand=Shimano&category=groupsets" },
      { name: "Ultegra R8100 Di2", href: "/components?brand=Shimano&category=groupsets" },
      { name: "105 R7100 / Di2", href: "/components?brand=Shimano&category=groupsets" },
      { name: "GRX RX820 (Gravel)", href: "/components?brand=Shimano&category=groupsets" },
      { name: "XT M8100 / XTR (MTB)", href: "/components?brand=Shimano&category=groupsets" },
      { name: "Deore / Cues", href: "/components?brand=Shimano&category=groupsets" },
    ],
  },
  {
    name: "SRAM",
    href: "/components?brand=SRAM",
    subcategories: [
      { name: "RED AXS", href: "/components?brand=SRAM&category=groupsets" },
      { name: "Force AXS", href: "/components?brand=SRAM&category=groupsets" },
      { name: "Rival AXS", href: "/components?brand=SRAM&category=groupsets" },
      { name: "XX / X0 Eagle Transmission", href: "/components?brand=SRAM&category=groupsets" },
      { name: "GX Eagle AXS", href: "/components?brand=SRAM&category=groupsets" },
      { name: "Apex AXS / 1x", href: "/components?brand=SRAM&category=groupsets" },
    ],
  },
];

export const componentBrands: Record<string, string[]> = {
  "Group sets": ["Shimano", "SRAM", "Campagnolo", "MicroSHIFT"],
  "Drivetrain": ["Shimano", "SRAM", "Campagnolo", "Rotor", "FSA"],
  "Brakes": ["Shimano", "SRAM", "Magura", "TRP", "Campagnolo", "Galfer", "SwissStop"],
  "Wheels": ["DT Swiss", "Zipp", "Mavic", "Shimano", "Campagnolo", "Enve", "Vision", "Roval"],
  "Tyres & Tubes": ["Continental", "Maxxis", "Schwalbe", "Pirelli", "Vittoria", "Tubolito"],
  "Pedals": ["Shimano", "Look", "Time", "Crankbrothers", "Speedplay", "Garmin"],
  "Saddles": ["Selle Italia", "Fizik", "Prologo", "Specialized", "Bontrager", "Brooks"],
  "Handlebars": ["Deda", "Zipp", "PRO", "3T", "FSA", "Ritchey", "Enve"],
  "Stems": ["Deda", "Zipp", "PRO", "Ritchey", "FSA", "Kalloy"],
  "Seat posts": ["Deda", "Zipp", "PRO", "RockShox", "Fox", "Thomson"],
  "Chains": ["Shimano", "SRAM", "KMC", "Campagnolo", "YBN"],
  "Cockpit": ["Deda", "PRO", "Zipp", "Syncros", "Ritchey", "Vision"],
  "Cassettes": ["Shimano", "SRAM", "SunRace", "Campagnolo", "Garbaruk"],
  "Bottom Brackets": ["Shimano", "SRAM", "CeramicSpeed", "Token", "Wheels Manufacturing", "Chris King"],
  "Small parts": ["Shimano", "SRAM", "Jagwire", "Wheels Manufacturing", "KCNC"],
  "Shimano": ["Dura-Ace", "Ultegra", "105", "GRX", "XT", "XTR", "Deore", "Cues"],
  "SRAM": ["RED AXS", "Force AXS", "Rival AXS", "XX Eagle", "GX Eagle", "Apex"],
};
