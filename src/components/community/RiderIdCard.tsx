import { useId, useState } from "react";
import { motion } from "framer-motion";
import { Check, RotateCw } from "lucide-react";
import { EASE, useReducedMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";
import logo from "@/assets/probikers-icon.png";
import SectionIntro from "./SectionIntro";
import { FOUNDED_YEAR } from "./constants";

const STYLES = ["Road", "MTB", "Gravel", "Commute"] as const;
type RidingStyle = (typeof STYLES)[number];

const PERKS = [
  "Group rides from Probikers, OMR",
  "Enduro Series finisher medals",
  "The commute challenge, logged on Strava",
  "Expert workshop & bike fit on home turf",
];

const thisYear = new Date().getFullYear();
const YEARS = Array.from({ length: thisYear - FOUNDED_YEAR + 1 }, (_, i) => thisYear - i);

const faceBase = "absolute inset-0 overflow-hidden rounded-[1.5rem] p-6 sm:p-7 text-left text-white [backface-visibility:hidden] [-webkit-backface-visibility:hidden]";

const RiderIdCard = () => {
  const [name, setName] = useState("");
  const [style, setStyle] = useState<RidingStyle>("Road");
  const [since, setSince] = useState(thisYear);
  const [flipped, setFlipped] = useState(false);
  const reduced = useReducedMotion();
  const nameId = useId();
  const sinceId = useId();
  const displayName = name.trim() || "Your Name";

  return (
    <section aria-labelledby="rider-id-title" className="bg-white py-20 md:py-28">
      <div className="container mx-auto max-w-7xl px-5 md:px-8">
        <SectionIntro id="rider-id-title" index="06" eyebrow="Your rider ID" lines={["Make it", "official."]}>
          Design your ProBikers Rider ID — just for fun, nothing is saved or sent. Then flip it to see what the club gives back.
        </SectionIntro>

        <div className="mt-14 grid items-center gap-12 lg:grid-cols-12">
          {/* Controls */}
          <div className="space-y-8 lg:col-span-5">
            <div>
              <label htmlFor={nameId} className="font-heading text-[11px] font-bold uppercase tracking-[0.25em] text-slate-600">
                Rider name
              </label>
              <input
                id={nameId}
                type="text"
                value={name}
                maxLength={22}
                autoComplete="name"
                placeholder="Your Name"
                onChange={(e) => setName(e.target.value)}
                className="mt-2 w-full border-0 border-b-2 border-slate-300 bg-transparent py-3 font-heading text-2xl font-extrabold uppercase text-slate-950 placeholder:text-slate-300 focus:border-primary focus:outline-none focus-visible:ring-0"
              />
            </div>

            <fieldset>
              <legend className="font-heading text-[11px] font-bold uppercase tracking-[0.25em] text-slate-600">Riding style</legend>
              <div className="mt-3 flex flex-wrap gap-2">
                {STYLES.map((s) => (
                  <button
                    key={s}
                    type="button"
                    aria-pressed={style === s}
                    onClick={() => setStyle(s)}
                    className={cn(
                      "rounded-full border px-5 py-2.5 font-heading text-xs font-bold uppercase tracking-wider transition-colors",
                      style === s ? "border-slate-950 bg-slate-950 text-white" : "border-slate-300 text-slate-700 hover:border-slate-900",
                    )}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </fieldset>

            <div>
              <label htmlFor={sinceId} className="font-heading text-[11px] font-bold uppercase tracking-[0.25em] text-slate-600">
                Member since — you choose
              </label>
              <select
                id={sinceId}
                value={since}
                onChange={(e) => setSince(Number(e.target.value))}
                className="mt-2 block w-40 rounded-xl border border-slate-300 bg-white px-4 py-3 font-heading text-sm font-bold text-slate-900 focus:border-primary focus:outline-none"
              >
                {YEARS.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Card */}
          <div className="lg:col-span-7">
            <div className="mx-auto w-full max-w-[30rem] [perspective:1400px]">
              <div className="relative">
              <motion.div
                className="relative aspect-[1.586/1] w-full rounded-[1.5rem] shadow-2xl shadow-slate-900/25 [transform-style:preserve-3d]"
                animate={reduced ? { rotateY: 0 } : { rotateY: flipped ? 180 : 0 }}
                transition={{ duration: 0.9, ease: EASE.css }}
              >
                {/* Front */}
                <motion.div
                  aria-hidden={flipped}
                  className={cn(faceBase, "bg-gradient-to-br from-slate-950 via-slate-900 to-[#03354a]")}
                  animate={reduced ? { opacity: flipped ? 0 : 1 } : { opacity: 1 }}
                  transition={{ duration: 0.3 }}
                >
                  <svg aria-hidden="true" viewBox="0 0 200 200" className="absolute -bottom-20 -right-16 h-64 w-64 text-primary/20">
                    <circle cx="100" cy="100" r="82" fill="none" stroke="currentColor" strokeWidth="12" strokeDasharray="9 7" />
                    <circle cx="100" cy="100" r="40" fill="none" stroke="currentColor" strokeWidth="5" />
                  </svg>
                  <div className="relative flex h-full flex-col justify-between">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <img src={logo} alt="" className="h-9 w-9 rounded-lg bg-white object-contain p-1" />
                        <span className="font-heading text-[10px] font-bold uppercase tracking-[0.3em] text-slate-300">
                          ProBikers
                          <br />
                          <span className="text-white">Rider ID</span>
                        </span>
                      </div>
                      <span className="rounded-full border border-primary/60 px-3 py-1 font-heading text-[10px] font-bold uppercase tracking-[0.2em] text-primary">
                        {style}
                      </span>
                    </div>
                    <div>
                      <p className="truncate font-heading text-2xl font-extrabold uppercase tracking-tight sm:text-3xl">{displayName}</p>
                      <div className="mt-3 flex gap-8 font-heading text-[10px] font-bold uppercase tracking-[0.2em] text-slate-400">
                        <span>
                          Member since
                          <span className="block text-sm text-white">{since}</span>
                        </span>
                        <span>
                          Home base
                          <span className="block text-sm text-white">OMR, Chennai</span>
                        </span>
                      </div>
                    </div>
                  </div>
                </motion.div>

                {/* Back */}
                <motion.div
                  aria-hidden={!flipped}
                  className={cn(faceBase, "bg-primary text-slate-950", !reduced && "[transform:rotateY(180deg)]")}
                  animate={reduced ? { opacity: flipped ? 1 : 0 } : { opacity: 1 }}
                  initial={false}
                  transition={{ duration: 0.3 }}
                >
                  <p className="font-heading text-[10px] font-bold uppercase tracking-[0.3em] text-slate-900/70">Members ride with</p>
                  <ul className="mt-4 space-y-2.5 sm:space-y-3">
                    {PERKS.map((perk) => (
                      <li key={perk} className="flex items-start gap-3 font-heading text-sm font-bold leading-snug text-slate-950 sm:text-base">
                        <Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        {perk}
                      </li>
                    ))}
                  </ul>
                </motion.div>
              </motion.div>
              <button
                type="button"
                onClick={() => setFlipped((f) => !f)}
                aria-pressed={flipped}
                aria-label={flipped ? "Show the front of your rider ID" : "Flip your rider ID to see member benefits"}
                className="absolute inset-0 z-10 cursor-pointer rounded-[1.5rem] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/60 focus-visible:ring-offset-2"
              />
              </div>
            </div>
            <p className="mt-5 flex items-center justify-center gap-2 font-heading text-[11px] font-bold uppercase tracking-[0.2em] text-slate-500">
              <RotateCw className="h-3.5 w-3.5" aria-hidden="true" /> Tap or press Enter to flip
            </p>
          </div>
        </div>
      </div>
    </section>
  );
};

export default RiderIdCard;
