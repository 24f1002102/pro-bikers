import { useRef } from "react";
import { Link } from "react-router-dom";
import ArrowCta from "@/components/motion/ArrowCta";
import argonNitrogenImg from "@/assets/bikes/argon18-nitrogen.png";
import trekMarlinImg from "@/assets/bikes/trek-marlin5.png";
import scottPlasmaImg from "@/assets/bikes/scott-plasma-10.png";
import avantiHybridImg from "@/assets/bikes/avanti-giro-f1w.png";
import lapierreAircodeImg from "@/assets/bikes/lapierre-aircode-drs.png";
import avantiWomensImg from "@/assets/bikes/avanti-giro-fm1w.png";
import shopGearImg from "@/assets/journey/shop-gear.jpg";
import communityHeroImg from "@/assets/community-hero.jpg";
import bikeServicingHeroImg from "@/assets/bike-servicing-hero.jpg";
import buyBikesImg from "@/assets/journey/buy-bikes.jpg";
import { imageLoadingProps } from "@/lib/image";
import { revealOnScroll, useGsap } from "@/lib/motion";

interface CyclingDiscipline {
  id: string;
  tag: string;
  title: string;
  spec: string;
  subtitle: string;
  to: string;
  image: string;
  alt: string;
}

const CYCLING_DISCIPLINES: CyclingDiscipline[] = [
  {
    id: "road",
    tag: "Carbon & Endurance",
    title: "Road Bikes",
    spec: "700c · Aero & Endurance",
    subtitle: "Lightweight aero and endurance machines engineered for long ECR fast-group rides.",
    to: "/shop/road",
    image: argonNitrogenImg,
    alt: "Argon 18 Nitrogen road bicycle studio profile",
  },
  {
    id: "mtb",
    tag: "XC & Singletrack",
    title: "Mountain Bikes",
    spec: '29" / 27.5" · Hydraulic Disc',
    subtitle: "Trail hardtails and suspension rigs dialed for broken tarmac, gravel, and dirt trails.",
    to: "/shop/mtb",
    image: trekMarlinImg,
    alt: "Trek Marlin 5 mountain bike studio profile",
  },
  {
    id: "triathlon",
    tag: "Speed & Aero",
    title: "Triathlon & TT",
    spec: "Wind-Tunnel · Carbon Cockpit",
    subtitle: "Aero bar geometry tuned for Ironman splits and competitive coastal time trials.",
    to: "/shop/triathlon",
    image: scottPlasmaImg,
    alt: "Scott Plasma 10 triathlon time trial bicycle studio profile",
  },
  {
    id: "hybrid",
    tag: "City & Fitness",
    title: "Hybrid Bikes",
    spec: "Flat-Bar · All-Weather Commute",
    subtitle: "Upright ergonomics paired with crisp disc braking for weekday fitness and daily rides.",
    to: "/shop/hybrid",
    image: avantiHybridImg,
    alt: "Avanti Giro hybrid fitness bicycle studio profile",
  },
  {
    id: "race-road",
    tag: "Pro Peloton Spec",
    title: "Race Road",
    spec: "UCI Carbon · Electronic Groupsets",
    subtitle: "Race-ready carbon framesets with integrated cable routing and deep wheelset clearance.",
    to: "/shop/race-road",
    image: lapierreAircodeImg,
    alt: "Lapierre Aircode DRS race road bicycle studio profile",
  },
  {
    id: "womens",
    tag: "Tailored Geometry",
    title: "Women's Bikes",
    spec: "Balanced Reach · Ergonomic Saddle",
    subtitle: "Proportion-matched standover height and contact points for confident distance riding.",
    to: "/shop/womens",
    image: avantiWomensImg,
    alt: "Avanti Giro women's specific bicycle studio profile",
  },
];

interface DepartmentCard {
  label: string;
  tag: string;
  sub: string;
  cta: string;
  to: string;
  image: string;
  alt: string;
  objectPosition: string;
}

const QUICK_DEPARTMENTS: DepartmentCard[] = [
  {
    label: "Components",
    tag: "Parts & Upgrades",
    sub: "Drivetrains, wheels & cockpits",
    cta: "Shop Components",
    to: "/components",
    image: shopGearImg,
    alt: "Shimano Dura-Ace crankset and drivetrain components closeup",
    objectPosition: "object-center",
  },
  {
    label: "Apparel",
    tag: "Rider Kit",
    sub: "Helmets, jerseys & shoes",
    cta: "Shop Apparel",
    to: "/apparels",
    image: communityHeroImg,
    alt: "Cyclist fitted in road helmet, cycling jersey, eyewear, and bib shorts",
    objectPosition: "object-[70%_20%]",
  },
  {
    label: "Accessories",
    tag: "Ride Essentials",
    sub: "Bar tape, lights & computers",
    cta: "Shop Accessories",
    to: "/accessories",
    image: "/burgh_white_tape.png",
    alt: "Burgh textured handlebar tape coiled on clean studio surface",
    objectPosition: "object-center",
  },
  {
    label: "Bike Servicing",
    tag: "TEC Workshop",
    sub: "Shimano TEC workshop tune-ups",
    cta: "Book Servicing",
    to: "/servicing",
    image: bikeServicingHeroImg,
    alt: "Master workshop mechanic tuning a rear derailleur on a repair stand",
    objectPosition: "object-center",
  },
  {
    label: "Cycle Rentals",
    tag: "Fleet & Test Rides",
    sub: "Test rides & daily rentals",
    cta: "Rent a Cycle",
    to: "/rental",
    image: buyBikesImg,
    alt: "Cervelo road bike parked overlooking coastal tarmac for daily rentals",
    objectPosition: "object-center",
  },
];

const ShopByCategory = () => {
  const sectionRef = useRef<HTMLElement>(null);

  useGsap(
    sectionRef,
    ({ reduced }) => {
      revealOnScroll("[data-dept-card]", {
        trigger: "[data-dept-grid]",
        reduced,
        y: 28,
        stagger: 0.06,
      });
    },
    [],
  );

  return (
    <section
      ref={sectionRef}
      id="disciplines"
      aria-labelledby="disciplines-heading"
      className="bg-white py-16 md:py-24"
    >
      <div className="container mx-auto px-4 md:px-6">
        <div className="mb-10 flex flex-col gap-5 md:mb-12 md:flex-row md:items-end md:justify-between">
          <div className="max-w-2xl">
            <div className="mb-3 inline-flex items-center gap-2.5">
              <span className="h-px w-8 bg-[#00a6d6]" aria-hidden="true" />
              <span className="font-heading text-xs font-extrabold uppercase tracking-[0.2em] text-primary">
                Find Your Discipline
              </span>
            </div>
            <h2
              id="disciplines-heading"
              className="font-display text-3xl font-extrabold uppercase tracking-tight text-[#0b0f14] md:text-4xl lg:text-[2.65rem]"
            >
              Shop by <span className="text-primary">Discipline.</span>
            </h2>
            <p className="mt-3 font-body text-sm leading-relaxed text-slate-600 md:text-base">
              Six curated cycling categories — pre-assembled, torque-checked, and sized in-store by our Perungudi mechanics.
            </p>
          </div>

          <ArrowCta variant="outline-dark" to="/shop" className="self-start md:self-end">
            Explore Full Catalogue
          </ArrowCta>
        </div>

        {/* 3x2 Studio Cutout Grid */}
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6">
          {CYCLING_DISCIPLINES.map((discipline) => (
            <Link
              key={discipline.id}
              to={discipline.to}
              className="group flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white transition-colors duration-200 hover:border-[#0b0f14]"
            >
              <div className="relative flex aspect-[16/10] w-full items-center justify-center overflow-hidden bg-[#f4f6f8] px-6 py-4">
                <img
                  src={discipline.image}
                  alt={discipline.alt}
                  className="max-h-full max-w-full object-contain drop-shadow-[0_12px_16px_rgba(11,15,20,0.14)] transition-transform duration-500 ease-out group-hover:scale-[1.06]"
                  {...imageLoadingProps()}
                />
              </div>

              <div className="flex flex-1 flex-col justify-between border-t border-slate-100 p-6">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-heading text-[11px] font-extrabold uppercase tracking-[0.16em] text-primary">
                      {discipline.tag}
                    </span>
                    <span className="font-heading text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500">
                      {discipline.spec}
                    </span>
                  </div>
                  <h3 className="mt-2 font-heading text-xl font-extrabold uppercase tracking-tight text-[#0b0f14] transition-colors group-hover:text-primary">
                    {discipline.title}
                  </h3>
                  <p className="mt-2 font-body text-xs leading-relaxed text-slate-600 md:text-sm">
                    {discipline.subtitle}
                  </p>
                </div>

                <div className="mt-5 flex items-center gap-2 border-t border-slate-100 pt-4 font-heading text-xs font-extrabold uppercase tracking-[0.14em] text-[#0b0f14] transition-colors group-hover:text-primary">
                  <span className="h-3 w-1 rounded-full bg-[#00a6d6]" aria-hidden="true" />
                  <span>Explore {discipline.title}</span>
                </div>
              </div>
            </Link>
          ))}
        </div>

        {/* Complete Cycling Store Department Cards (Big Visual Tiles) */}
        <div className="mt-10 md:mt-14">
          <div className="mb-6 flex items-center gap-2.5">
            <span className="h-px w-8 bg-[#00a6d6]" aria-hidden="true" />
            <span className="font-heading text-xs font-extrabold uppercase tracking-[0.2em] text-primary">
              Gear, Apparel &amp; Workshop
            </span>
          </div>

          <div
            data-dept-grid
            className="grid grid-cols-1 gap-5 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5"
          >
            {QUICK_DEPARTMENTS.map((dept) => (
              <Link
                key={dept.to}
                to={dept.to}
                data-dept-card
                className="group flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white transition-colors duration-200 hover:border-[#0b0f14]"
              >
                <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#f4f6f8]">
                  <img
                    src={dept.image}
                    alt={dept.alt}
                    className={`h-full w-full object-cover ${dept.objectPosition} transition-transform duration-500 ease-out group-hover:scale-[1.06] motion-reduce:transition-none motion-reduce:group-hover:transform-none`}
                    {...imageLoadingProps()}
                  />
                </div>

                <div className="flex flex-1 flex-col justify-between border-t border-slate-100 p-5">
                  <div>
                    <span className="font-heading text-[10px] font-extrabold uppercase tracking-[0.16em] text-primary">
                      {dept.tag}
                    </span>
                    <h3 className="mt-1.5 font-heading text-lg font-extrabold uppercase tracking-tight text-[#0b0f14] transition-colors group-hover:text-primary">
                      {dept.label}
                    </h3>
                    <p className="mt-1.5 font-body text-xs leading-relaxed text-slate-600">
                      {dept.sub}
                    </p>
                  </div>

                  <div className="mt-4 flex items-center gap-2 border-t border-slate-100 pt-3.5 font-heading text-[11px] font-extrabold uppercase tracking-[0.14em] text-[#0b0f14] transition-colors group-hover:text-primary">
                    <span className="h-3 w-1 rounded-full bg-[#00a6d6]" aria-hidden="true" />
                    <span>{dept.cta}</span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
};

export default ShopByCategory;
