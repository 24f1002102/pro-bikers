import { useRef } from "react";
import { Award, CheckCircle2, HeartHandshake, ShieldCheck, Users, Wrench } from "lucide-react";
import { useGsap, revealOnScroll } from "@/lib/motion";
import balajiTeamVintage from "@/assets/about/balaji_team_vintage.jpg";
import sureshAwards from "@/assets/about/suresh_awards.jpg";
import probikersTeamModern from "@/assets/about/probikers_team_modern.jpg";
import ajithCustomer from "@/assets/about/ajith.jpg";
import stalinCustomer from "@/assets/about/stalin.jpg";
import sivaCustomer from "@/assets/about/siva.jpg";
import trishaCustomer from "@/assets/about/trisha.jpg";
import scottAwards2026 from "@/assets/about/scott_awards_2026.jpg";
import raleighMeet2026 from "@/assets/about/raleigh_meet_2026.jpg";
import { MILESTONES, LEADERS, WINNER, CELEBRITIES, TEAM } from "@/components/about/ride/content";
import { imageLoadingProps } from "@/lib/image";

const HIGHLIGHTS_MILESTONES = MILESTONES.filter((m) =>
  ["1975", "1980", "1994", "2000", "2005", "2010", "2012", "2022"].includes(m.year),
);

const HONORS = [
  {
    id: "trek-awards",
    kicker: "National Winner · 2025",
    title: "5× Trek Dealer Awards",
    detail: "Five crystal Trek National Dealer Excellence honors recognizing Balaji Cycle Agencies & Pro-Bikers Chennai.",
    image: sureshAwards,
    alt: WINNER.body,
    imgClass: "object-cover object-top",
    frameClass: "bg-slate-950",
  },
  {
    id: "scott-2026",
    kicker: "Scott Week 2026",
    title: "Best Overall Performance",
    detail: "Awarded top national dealer honors & Best Content Creator at Scott Week 2026.",
    image: scottAwards2026,
    alt: "L.B. Suresh Kumar receiving Scott Week 2026 Awards for Pro-Bikers Chennai",
    imgClass: "object-cover object-[50%_20%]",
    frameClass: "bg-slate-950",
  },
  {
    id: "suncross-raleigh",
    kicker: "Milestone 2026",
    title: "100 Pairs 3T Carbon Wheels",
    detail: "Top Performer Award from Suncross & Raleigh for achieving 100+ Original 3T Carbon Wheelsets.",
    image: raleighMeet2026,
    alt: "Suncross and Raleigh Annual Partners Meet 2026 Top Performer Award",
    imgClass: "object-cover object-[50%_18%]",
    frameClass: "bg-slate-950",
  },
];

const TEAM_PILLARS = [
  { icon: Wrench, title: TEAM.skills[0].title, body: "Custom carbon wheel tensioning & truing" },
  { icon: ShieldCheck, title: TEAM.skills[1].title, body: "Posture & cleat sizing to ride pain-free" },
  { icon: CheckCircle2, title: TEAM.skills[2].title, body: "Shimano Di2, SRAM AXS & hydraulic service" },
  { icon: HeartHandshake, title: TEAM.skills[3].title, body: "Guided advice from kids bikes to race builds" },
];

const KEY_FIGURES = [
  { figure: "50+", label: "Years of Excellence", note: "Since 1975 in Chennai" },
  { figure: "50,000+", label: "Happy Riders", note: "From kids bikes to Tour racers" },
  { figure: "100%", label: "Authorised Dealer", note: "Factory-warranted authentic stock" },
  { figure: "GCN", label: "World Recognized", note: "Best Bike Shop in the World, 2022" },
];

const BUYER_GALLERY = [
  { ...CELEBRITIES[0], image: ajithCustomer, objectPosition: "object-[50%_18%]", caption: "Inside Pro-Bikers OMR" },
  { ...CELEBRITIES[3], image: trishaCustomer, objectPosition: "object-[50%_18%]", caption: "Showroom Handover" },
  { ...CELEBRITIES[2], image: sivaCustomer, objectPosition: "object-[50%_18%]", caption: "Trek Marlin MTB" },
  { ...CELEBRITIES[1], image: stalinCustomer, objectPosition: "object-[50%_20%]", caption: "Morning ECR Ride" },
];

/**
 * Unified editorial proof section consolidating the 50-year heritage of Balaji Cycles -> Pro-Bikers,
 * founder leadership, real showroom buyer handovers, global awards/press, and the certified workshop crew.
 */
const LegacyShowcase = () => {
  const containerRef = useRef<HTMLDivElement>(null);

  useGsap(containerRef, ({ reduced }) => {
    revealOnScroll("[data-legacy-buyer]", { trigger: "#customers", reduced, y: 24, stagger: 0.08 });
    revealOnScroll("[data-legacy-honor]", { trigger: "#achievements", reduced, y: 24, stagger: 0.09 });
    revealOnScroll("[data-legacy-team]", { trigger: "#team", reduced, y: 20 });
  });

  return (
    <div id="legacy" ref={containerRef} className="scroll-mt-24">
      {/* ── Band 1: 50-Year Heritage, Leaders & Key Figures ── */}
      <section aria-labelledby="legacy-title" className="border-t border-slate-200 bg-slate-50 py-16 md:py-24">
        <div className="container mx-auto px-4 md:px-6">
          <div className="grid grid-cols-1 gap-12 lg:grid-cols-12 lg:gap-14 lg:items-start">
            {/* Left narrative & proof stats */}
            <div className="lg:col-span-6">
              <p className="mb-3 inline-flex items-center gap-3 font-heading text-xs font-extrabold uppercase tracking-[0.2em] text-primary">
                <span className="h-px w-8 bg-[#00a6d6]" aria-hidden="true" />
                Established 1975 · Chennai
              </p>
              <h2
                id="legacy-title"
                className="font-display text-3xl font-black uppercase leading-[1.03] tracking-tight text-slate-950 sm:text-4xl md:text-5xl"
              >
                Balaji Cycles to <span className="whitespace-nowrap text-primary">Pro-Bikers.</span>
              </h2>
              <p className="mt-5 font-body text-base leading-relaxed text-slate-600 md:text-lg">
                Founded in 1975 by <strong className="font-semibold text-slate-950">Mr. L. Bala Sundaram</strong> as Chennai&apos;s pioneering home for original bicycle spares, expanded by co-owners{" "}
                <strong className="font-semibold text-slate-950">L.B. Suresh Kumar</strong> (joined 1994) and{" "}
                <strong className="font-semibold text-slate-950">Viswanath (Vissu)</strong> (joined 2000) into one of India&apos;s most trusted cycling destinations.
              </p>

              <blockquote
                id="owner"
                className="mt-7 scroll-mt-24 rounded-r-xl border border-slate-200 border-l-[3px] border-l-[#00a6d6] bg-white px-5 py-4"
              >
                <p className="font-body text-sm italic leading-relaxed text-slate-700 md:text-base">
                  “{LEADERS.quote}”
                </p>
                <footer className="mt-2 font-heading text-xs font-extrabold uppercase tracking-[0.14em] text-slate-950">
                  Suresh &amp; Vissu — Co-Owners, Pro-Bikers
                </footer>
              </blockquote>

              {/* Architectural KPI bar */}
              <dl
                id="stats"
                className="mt-8 scroll-mt-24 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-slate-200 bg-slate-200"
              >
                {KEY_FIGURES.map((stat) => (
                  <div key={stat.label} className="bg-white p-5">
                    <dt className="font-heading text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500">
                      {stat.label}
                    </dt>
                    <dd className="mt-1 font-display text-3xl font-black tracking-tight text-slate-950">
                      {stat.figure}
                    </dd>
                    <p className="mt-1 font-body text-xs text-slate-600">{stat.note}</p>
                  </div>
                ))}
              </dl>
            </div>

            {/* Right: Archival 1990s uniformed team + five-decade timeline ledger */}
            <div className="lg:col-span-6 space-y-6">
              <figure className="overflow-hidden rounded-2xl border border-slate-200 bg-[#0b0f14] shadow-sm">
                <div className="aspect-[16/10] overflow-hidden">
                  <img
                    src={balajiTeamVintage}
                    alt="Original 1990s Balaji Cycles team in showroom uniform — L.B. Suresh Kumar, Viswanath, and crew"
                    className="h-full w-full object-cover object-top"
                    {...imageLoadingProps()}
                  />
                </div>
                <figcaption className="border-t border-white/10 bg-[#0b0f14] px-5 py-3.5 text-white">
                  <span className="block font-heading text-[10px] font-extrabold uppercase tracking-[0.18em] text-[#00a6d6]">
                    Chennai Heritage · 1990s Crew
                  </span>
                  <span className="mt-0.5 block font-body text-xs text-slate-200">
                    The Balaji Cycle Agencies family — five decades of genuine spares &amp; rider care
                  </span>
                </figcaption>
              </figure>

              {/* Key milestones across 5 decades */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
                <p className="mb-3 font-heading text-[11px] font-extrabold uppercase tracking-[0.18em] text-primary">
                  Five Decades in Brief
                </p>
                <ol className="grid grid-cols-1 gap-x-6 gap-y-2.5 border-l border-slate-200 pl-3.5 text-xs sm:grid-cols-2">
                  {HIGHLIGHTS_MILESTONES.slice(0, 8).map((m) => (
                    <li key={m.year} className="leading-snug text-slate-600">
                      <span className="font-heading font-extrabold text-slate-950">{m.year}</span>
                      <span className="mx-1.5 text-slate-300">·</span>
                      <span>{m.title}</span>
                    </li>
                  ))}
                </ol>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── Band 2: Real Buyers & Showroom Deliveries (Dark Proof Gallery) ── */}
      <section
        id="customers"
        aria-labelledby="real-buyers-title"
        className="scroll-mt-24 bg-[#0b0f14] py-16 text-white md:py-24"
      >
        <div className="container mx-auto px-4 md:px-6">
          <div className="mb-10 max-w-2xl md:mb-12">
            <p className="mb-3 inline-flex items-center gap-3 font-heading text-xs font-extrabold uppercase tracking-[0.2em] text-primary">
              <span className="h-px w-8 bg-[#00a6d6]" aria-hidden="true" />
              Real Riders · Real Showrooms
            </p>
            <h2
              id="real-buyers-title"
              className="font-display text-3xl font-black uppercase leading-[1.03] tracking-tight text-white sm:text-4xl md:text-5xl"
            >
              Walk Into Our Store. <span className="text-primary">See Who Rides With Us.</span>
            </h2>
            <p className="mt-4 font-body text-base leading-relaxed text-slate-300">
              Every cycle delivered from our Perungudi floor is built, fitted, and handed over in person — trusted by Tamil Nadu&apos;s icons, weekend racers, and lifelong commuters alike.
            </p>
          </div>

          <ul className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {BUYER_GALLERY.map((rider) => (
              <li key={rider.name} data-legacy-buyer>
                <article className="group flex h-full flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#121821] transition-colors duration-300 hover:border-[#00a6d6]/50">
                  <div className="aspect-[4/4.4] overflow-hidden bg-slate-900">
                    <img
                      src={rider.image}
                      alt={`${rider.name} — ${rider.bike} at Pro-Bikers`}
                      className={`h-full w-full object-cover ${rider.objectPosition} transition-transform duration-500 ease-out group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:transform-none`}
                      {...imageLoadingProps()}
                    />
                  </div>
                  <div className="flex flex-1 flex-col p-5">
                    <span className="font-heading text-[10px] font-extrabold uppercase tracking-[0.18em] text-[#00a6d6]">
                      {rider.caption}
                    </span>
                    <h3 className="mt-1 font-heading text-lg font-extrabold text-white">
                      {rider.name}
                    </h3>
                    <p className="font-body text-xs text-slate-400">{rider.subtitle}</p>
                    <p className="mt-auto pt-3 border-t border-white/10 font-heading text-xs font-semibold text-slate-200">
                      {rider.bike}
                    </p>
                  </div>
                </article>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* ── Band 3: Global Dealer Honors, Press & Certified Workshop Crew ── */}
      <section
        id="achievements"
        aria-labelledby="honors-title"
        className="scroll-mt-24 border-b border-slate-200 bg-slate-50 py-16 md:py-24"
      >
        <div className="container mx-auto px-4 md:px-6">
          <div className="mb-10 flex flex-col gap-5 md:mb-12 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-2xl">
              <p className="mb-3 inline-flex items-center gap-3 font-heading text-xs font-extrabold uppercase tracking-[0.2em] text-primary">
                <span className="h-px w-8 bg-[#00a6d6]" aria-hidden="true" />
                Honors &amp; Media
              </p>
              <h2
                id="honors-title"
                className="font-display text-3xl font-black uppercase leading-[1.03] tracking-tight text-slate-950 sm:text-4xl md:text-5xl"
              >
                Verified Authorship &amp; <span className="text-primary">Awards.</span>
              </h2>
            </div>

            {/* Bold prominent GCN World Winner spotlight */}
            <div className="inline-flex items-center gap-4 rounded-xl border border-[#00a6d6]/40 bg-[#0b0f14] px-5 py-4 text-white">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#00a6d6] text-[#0b0f14]">
                <Award className="h-6 w-6" aria-hidden="true" />
              </div>
              <div>
                <span className="block font-heading text-[11px] font-extrabold uppercase tracking-[0.18em] text-[#00a6d6]">
                  Global Cycling Network · 2022
                </span>
                <p className="font-display text-xl font-black uppercase leading-none tracking-tight text-white sm:text-2xl">
                  GCN Best Bike Shop Winner
                </p>
              </div>
            </div>
          </div>

          <ul className="grid grid-cols-1 gap-6 md:grid-cols-3">
            {HONORS.map((item) => (
              <li key={item.id} data-legacy-honor>
                <article className="flex h-full flex-col overflow-hidden rounded-xl border border-slate-200 bg-white transition-colors duration-200 hover:border-[#0b0f14]">
                  <div className={`aspect-[4/4] overflow-hidden ${item.frameClass}`}>
                    <img
                      src={item.image}
                      alt={item.alt}
                      className={`h-full w-full ${item.imgClass}`}
                      {...imageLoadingProps()}
                    />
                  </div>
                  <div className="flex flex-1 flex-col p-5">
                    <span className="inline-flex items-center gap-1.5 font-heading text-[10px] font-extrabold uppercase tracking-[0.18em] text-primary">
                      {item.kicker}
                    </span>
                    <h3 className="mt-1.5 font-heading text-base font-extrabold text-slate-950">
                      {item.title}
                    </h3>
                    <p className="mt-2 font-body text-xs leading-relaxed text-slate-600">
                      {item.detail}
                    </p>
                  </div>
                </article>
              </li>
            ))}
          </ul>

          {/* Certified Workshop Crew (#team): Heroic wide team visual + crisp 1-line proof pillars */}
          <div id="team" data-legacy-team className="mt-16 scroll-mt-24 overflow-hidden rounded-xl border border-slate-200 bg-white md:mt-20">
            <div className="flex flex-col gap-4 border-b border-slate-200 px-6 py-6 sm:px-8 md:flex-row md:items-end md:justify-between">
              <div>
                <p className="mb-2 inline-flex items-center gap-2 font-heading text-xs font-extrabold uppercase tracking-[0.2em] text-primary">
                  <Users className="h-4 w-4" aria-hidden="true" />
                  Master Workshop Crew
                </p>
                <h3 className="font-display text-2xl font-black uppercase leading-none tracking-tight text-slate-950 sm:text-4xl">
                  The Hands Behind <span className="text-primary">Every Build.</span>
                </h3>
              </div>
              <p className="font-heading text-xs font-extrabold uppercase tracking-[0.14em] text-slate-700 md:text-right">
                9 Certified Technicians · Built, Trued &amp; Sized In-House
              </p>
            </div>

            <div className="w-full bg-[#0b0f14]">
              <img
                src={probikersTeamModern}
                alt="Nine uniformed Pro-Bikers master mechanics standing in front of UNIOR tool boards"
                className="aspect-[1024/384] w-full object-cover object-top"
                {...imageLoadingProps()}
              />
            </div>

            <div className="grid grid-cols-1 gap-px border-t border-slate-200 bg-slate-200 sm:grid-cols-2 lg:grid-cols-4">
              {TEAM_PILLARS.map((pillar) => {
                const Icon = pillar.icon;
                return (
                  <div key={pillar.title} className="group bg-white p-6 transition-colors hover:bg-[#f4f6f8]">
                    <Icon className="mb-2.5 h-5 w-5 text-[#00a6d6] transition-transform duration-200 group-hover:scale-110" aria-hidden="true" />
                    <h4 className="font-heading text-sm font-extrabold uppercase tracking-tight text-slate-950">
                      {pillar.title}
                    </h4>
                    <p className="mt-1 font-body text-xs font-medium leading-snug text-slate-600">
                      {pillar.body}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};

export default LegacyShowcase;
