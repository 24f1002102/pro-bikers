import { motion } from "framer-motion";
import { ArrowRight, Bike, Calendar, Settings, Users, Wrench, Activity } from "lucide-react";
import { Link } from "react-router-dom";

import buyBikesImg from "@/assets/journey/buy-bikes.jpg";
import shopGearImg from "@/assets/journey/shop-gear.jpg";
import serviceBikeImg from "@/assets/journey/service-bike.jpg";
import bikeFitImg from "@/assets/journey/bike-fit.jpg";
import groupRideImg from "@/assets/journey/group-ride.jpg";
import rentalBikesImg from "@/assets/journey/rental-bikes.jpg";

interface JourneyCard {
  id: string;
  eyebrow: string;
  title: string;
  description: string;
  cta: string;
  path: string;
  image: string;
  icon: React.ElementType;
}

const journeyCards: JourneyCard[] = [
  {
    id: "buy",
    eyebrow: "BUY",
    title: "Premium Bikes",
    description: "Road, MTB, Gravel, Hybrid, Triathlon & more.",
    cta: "EXPLORE BIKES",
    path: "/shop",
    image: buyBikesImg,
    icon: Bike,
  },
  {
    id: "shop",
    eyebrow: "SHOP",
    title: "Gear & Accessories",
    description: "Components, Apparel, Helmets & more.",
    cta: "SHOP NOW",
    path: "/components",
    image: shopGearImg,
    icon: Settings,
  },
  {
    id: "service",
    eyebrow: "SERVICE",
    title: "Your Bike",
    description: "Expert workshop, parts, maintenance & repairs.",
    cta: "BOOK A SERVICE",
    path: "/servicing",
    image: serviceBikeImg,
    icon: Wrench,
  },
  {
    id: "fit",
    eyebrow: "GET FIT",
    title: "Ride Better",
    description: "Professional bike fitting for comfort & performance.",
    cta: "BOOK A FIT",
    path: "/servicing",
    image: bikeFitImg,
    icon: Activity,
  },
  {
    id: "ride",
    eyebrow: "RIDE",
    title: "With Probikers",
    description: "Events, Group Rides, Freedom Ride & more.",
    cta: "VIEW EVENTS",
    path: "/community",
    image: groupRideImg,
    icon: Users,
  },
  {
    id: "rent",
    eyebrow: "RENT",
    title: "Bikes",
    description: "Quality bikes for your weekend & travel plans.",
    cta: "RENT NOW",
    path: "/rental",
    image: rentalBikesImg,
    icon: Calendar,
  },
];

const CyclingJourneySection = () => {
  return (
    <section className="bg-white py-20">
      <div className="container mx-auto px-4 md:px-6">
        {/* Section Heading */}
        <div className="text-center max-w-3xl mx-auto mb-14">
          <p className="text-[12px] md:text-[13px] font-heading font-semibold uppercase tracking-[0.25em] text-[#777777] mb-2">
            WHAT CAN I DO HERE?
          </p>
          <h2 className="text-[clamp(1.5rem,8.5vw,1.875rem)] sm:text-4xl md:text-4xl lg:text-[40px] font-display font-black text-[#111111] tracking-tight">
            Everything For Your Cycling Journey
          </h2>
        </div>

        {/* 6 Feature Cards Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-5 lg:gap-3.5 xl:gap-4">
          {journeyCards.map((card, index) => {
            const Icon = card.icon;
            return (
              <motion.div
                key={card.id}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ duration: 0.4, delay: index * 0.06, ease: "easeOut" }}
                className="h-full"
              >
                <Link
                  to={card.path}
                  className="group relative h-full bg-white border border-[#E5E5E5] hover:border-primary rounded-2xl p-4 flex flex-col justify-between text-center transition-all duration-300 hover:-translate-y-1.5 hover:shadow-[0_12px_28px_rgba(0,142,204,0.14)]"
                >
                  {/* Top Image & Floating Blue Icon */}
                  <div>
                    {/* Relative wrapper without overflow hidden so the floating badge is never clipped */}
                    <div className="relative mb-7">
                      {/* Image container with rounded corners and overflow hidden */}
                      <div className="w-full aspect-[4/3] rounded-xl overflow-hidden bg-slate-100">
                        <img
                          src={card.image}
                          alt={card.title}
                          className="w-full h-full object-cover group-hover:scale-108 transition-transform duration-500 ease-out"
                          loading="lazy"
                        />
                      </div>

                      {/* Fully Visible Floating Blue Icon Badge */}
                      <div className="absolute -bottom-5 left-1/2 -translate-x-1/2 w-12 h-12 rounded-full bg-primary text-white flex items-center justify-center ring-4 ring-white shadow-[0_4px_14px_rgba(0,142,204,0.35)] group-hover:scale-110 group-hover:bg-[#008ecc] transition-all duration-300 z-20">
                        <Icon className="w-5 h-5 text-white" strokeWidth={2.2} />
                      </div>
                    </div>

                    {/* Card Eyebrow & Title */}
                    <div className="px-1 pt-2">
                      <span className="block text-[11px] font-heading font-extrabold uppercase tracking-widest text-[#777777] group-hover:text-primary transition-colors duration-200 mb-1">
                        {card.eyebrow}
                      </span>
                      <h3 className="text-[14px] sm:text-[16px] lg:text-[13px] xl:text-[15px] font-heading font-bold text-[#111111] leading-tight mb-2">
                        {card.title}
                      </h3>
                      {/* Description */}
                      <p className="text-[11.5px] md:text-[12px] text-[#666666] font-body leading-relaxed min-h-[44px] flex items-center justify-center">
                        {card.description}
                      </p>
                    </div>
                  </div>

                  {/* Bottom Action CTA */}
                  <div className="pt-4 mt-3 border-t border-slate-100">
                    <span className="inline-flex items-center justify-center gap-1.5 text-[11px] font-heading font-bold uppercase tracking-wider text-[#111111] group-hover:text-primary transition-colors duration-200">
                      {card.cta}
                      <ArrowRight className="w-3.5 h-3.5 transition-transform duration-200 group-hover:translate-x-1 text-[#111111] group-hover:text-primary" />
                    </span>
                  </div>
                </Link>
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
};

export default CyclingJourneySection;
