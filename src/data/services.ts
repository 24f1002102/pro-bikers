import { ServicePackage } from "@/components/services";

export const servicePackages: ServicePackage[] = [
  // Hybrid / MTB Bikes
  {
    id: "hybrid-safety-check",
    name: "Safety Check (Hybrid / MTB)",
    description: "Essential check. Total peace of mind.",
    price: 500,
    features: [
      "Safety checks",
      "Brake inspection",
      "Gear inspection",
      "Bolt tightening",
      "Air pressure check",
      "Lubrication touch up"
    ],
    icon: "safety",
    category: "hybrid-mtb"
  },
  {
    id: "hybrid-performance-tune",
    name: "Performance Tune (Hybrid / MTB)",
    description: "Clean. Tune. Ride better.",
    price: 1000,
    features: [
      "Bike wash and cleaning",
      "Full degreasing of drivetrain",
      "Deep cleaning of cassette, chain and crank",
      "Gear tuning",
      "Brake adjustment",
      "Frame polishing",
      "Bottom bracket & headset inspection",
      "Detailed safety inspection"
    ],
    icon: "standard",
    popular: true,
    category: "hybrid-mtb"
  },
  {
    id: "hybrid-complete-overhaul",
    name: "Complete Overhaul (Hybrid / MTB)",
    description: "Full care. Peak performance.",
    price: 2500,
    features: [
      "Complete bike teardown",
      "Complete tuning and rebuild",
      "Complete deep cleaning"
    ],
    icon: "premium",
    category: "hybrid-mtb"
  },
  // Road Bikes
  {
    id: "road-safety-check",
    name: "Safety Check (Road)",
    description: "Essential check. Total peace of mind.",
    price: 500,
    features: [
      "Safety checks",
      "Brake inspection",
      "Gear inspection",
      "Bolt tightening",
      "Air pressure check",
      "Lubrication touch up"
    ],
    icon: "safety",
    category: "road"
  },
  {
    id: "road-performance-tune",
    name: "Performance Tune (Road)",
    description: "Clean. Tune. Ride better.",
    price: 1200,
    features: [
      "Bike wash and cleaning",
      "Full degreasing of drivetrain",
      "Deep cleaning of cassette, chain and crank",
      "Gear tuning",
      "Brake adjustment",
      "Frame polishing",
      "Bottom bracket & headset inspection",
      "Detailed safety inspection"
    ],
    icon: "standard",
    popular: true,
    category: "road"
  },
  {
    id: "road-precision-overhaul-alloy",
    name: "Precision Overhaul - Alloy (Road)",
    description: "Complete care for alloy performance.",
    price: 3500,
    features: [
      "Complete bike teardown",
      "Complete tuning and rebuild",
      "Complete deep cleaning"
    ],
    icon: "overhaul-alloy",
    category: "road"
  },
  {
    id: "road-precision-overhaul-carbon",
    name: "Precision Overhaul - Carbon (Road)",
    description: "Advanced care for high-performance carbon.",
    price: 5000,
    features: [
      "Complete bike teardown",
      "Complete tuning and rebuild",
      "Complete deep cleaning"
    ],
    icon: "overhaul-carbon",
    category: "road"
  }
];

