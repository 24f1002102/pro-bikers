import avantiF1W from "@/assets/bikes/avanti-giro-f1w.png";
import lapierre from "@/assets/bikes/lapierre-aircode-drs.png";

export interface RentalOption {
  id: string;
  name: string;
  pricePerDay: number;
  image: string;
  description: string;
  idealFor: string;
  features: string[];
}

export const rentalOptions: RentalOption[] = [
  {
    id: "hybrid-cycle",
    name: "Hybrid Cycle",
    pricePerDay: 400,
    image: avantiF1W,
    description: "Comfortable, versatile cycle designed for effortless city commuting, leisure weekend rides, and fitness.",
    idealFor: "City Commutes, Fitness & Leisure Rides",
    features: [
      "Lightweight Ergonomic Alloy Frame",
      "Smooth Shimano Multi-Speed Drivetrain",
      "Comfortable Upright Riding Posture",
      "Puncture-Resistant All-Road Tyres",
      "Safety Helmet & Lock Available",
    ],
  },
  {
    id: "road-bike",
    name: "Road Bike",
    pricePerDay: 600,
    image: lapierre,
    description: "High-speed performance road bike built for tarmac speed, agility, endurance training, and long distance cycling.",
    idealFor: "Long Distance Endurance, Speed & Events",
    features: [
      "Aerodynamic Lightweight Performance Geometry",
      "Shimano Precision Road Groupset",
      "700c High-Speed Low Resistance Tyres",
      "Drop Handlebars for Aerodynamic Riding",
      "Safety Helmet Included on Request",
    ],
  },
];
