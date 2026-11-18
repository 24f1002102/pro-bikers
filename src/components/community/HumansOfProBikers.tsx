import { useRef } from "react";
import { Quote } from "lucide-react";
import { revealOnScroll, useGsap } from "@/lib/motion";
import suresh from "@/assets/about/suresh_awards.jpg";
import leaders from "@/assets/about/balaji_inside_store.jpg";
import crew from "@/assets/about/probikers_team_modern.jpg";
import ramesh from "@/assets/reviewer-ramesh.jpg";
import SectionIntro from "./SectionIntro";

interface Person {
  key: string;
  name: string;
  role: string;
  image: string;
  alt: string;
  facts: string[];
  quote?: string;
}

const PEOPLE: Person[] = [
  {
    key: "suresh",
    name: "L. B. Suresh Kumar",
    role: "Co-owner, Pro-Bikers",
    image: suresh,
    alt: "L. B. Suresh Kumar with his Trek Dealer Awards",
    facts: ["Joined the shop in 1994", "Co-founded the Tamil Nadu Cycling Club", "5 Trek Dealer Awards, 2025"],
  },
  {
    key: "leaders",
    name: "Suresh & Vissu",
    role: "The leadership",
    image: leaders,
    alt: "Suresh and Vissu inside the store",
    facts: ["Co-founded TCC in 2010", "Launched Pro-Bikers in 2012", "GCN “Best Bike Shop in the World”, 2022"],
  },
  {
    key: "crew",
    name: "The Workshop Crew",
    role: "The people behind every tune-up",
    image: crew,
    alt: "The ProBikers workshop team",
    facts: ["Master wheel truers", "Retül fit specialists", "Drivetrain technicians", "Customer advisors"],
  },
  {
    key: "ramesh",
    name: "Ramesh Chandran",
    role: "Veteran Cyclist & Randonneur",
    image: ramesh,
    alt: "Portrait of Ramesh Chandran",
    facts: ["7 bikes over 16 years"],
    quote: "The very idea of cycling landscape what we see in Chennai and beyond all started from here.",
  },
];

const HumansOfProBikers = () => {
  const ref = useRef<HTMLElement>(null);

  useGsap(ref, ({ reduced, scope }) => {
    revealOnScroll(scope.querySelectorAll("[data-person]"), { trigger: scope.querySelector("[data-people]") ?? scope, reduced });
  });

  return (
    <section ref={ref} aria-labelledby="people-title" className="bg-slate-50 py-20 md:py-28">
      <div className="container mx-auto max-w-7xl px-5 md:px-8">
        <SectionIntro id="people-title" index="05" eyebrow="Humans of ProBikers" lines={["The people", "who ride with you."]}>
          A club is its people — the ones who build your wheels, plan the routes and keep coming back for more.
        </SectionIntro>

        <ul data-people className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {PEOPLE.map((p) => (
            <li key={p.key} data-person>
              <article
                tabIndex={0}
                aria-label={`${p.name}, ${p.role}`}
                className="group relative aspect-[3/4] overflow-hidden rounded-[1.75rem] bg-slate-900 outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
              >
                <img
                  src={p.image}
                  alt={p.alt}
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full object-cover transition-transform duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] [@media(hover:hover)]:group-hover:-translate-y-2 [@media(hover:hover)]:group-hover:scale-[1.06] group-focus-visible:scale-[1.06] motion-reduce:!transform-none"
                />
                <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-slate-950/95 via-slate-950/30 to-transparent" />

                <div className="absolute inset-x-0 bottom-0 p-5 text-white">
                  {p.quote && <Quote className="mb-3 h-5 w-5 text-primary" aria-hidden="true" />}
                  <h3 className="font-heading text-lg font-extrabold leading-tight">{p.name}</h3>
                  <p className="font-heading text-[11px] font-bold uppercase tracking-[0.18em] text-slate-300">{p.role}</p>

                  {/* Info: always visible on touch; slides up on hover/focus where hover exists */}
                  <div className="transition-[transform,opacity] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] [@media(hover:hover)]:translate-y-4 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:translate-y-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:group-focus-visible:translate-y-0 [@media(hover:hover)]:group-focus-visible:opacity-100 motion-reduce:!translate-y-0">
                    <div>
                      {p.quote && <p className="mt-3 font-body text-sm italic leading-snug text-slate-100">“{p.quote}”</p>}
                      <ul className="mt-3 space-y-1">
                        {p.facts.map((f) => (
                          <li key={f} className="flex items-start gap-2 font-body text-xs leading-snug text-slate-200">
                            <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-primary" aria-hidden="true" />
                            {f}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              </article>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
};

export default HumansOfProBikers;
