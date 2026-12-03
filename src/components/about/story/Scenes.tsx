import { Fragment } from "react";
import { Link } from "react-router-dom";
import { ArrowDown, Award, Trophy } from "lucide-react";
import logo from "@/assets/logo.png";
import { STORY } from "./aboutStory.config";
import { formatCount } from "./storyMath";
import { MOTION, PhotoGrade, RichText, Scrim, StoryImg, T, TextColumn, sceneClass, type StoryMode } from "./StoryParts";

/*
 * The six scenes. Markup is written in its FINAL state (everything visible, final numbers), which is exactly what
 * the reduced-motion / static mode shows. In pinned mode AboutScrollStory sets the starting states with GSAP.
 * Elements GSAP animates carry data-* hooks; anything GSAP transforms never also carries a Tailwind translate/scale
 * class (wrappers do the positioning), so the two never fight over `transform`.
 */

/* 1 ─ Wide establishing shot, high angle */
export function SceneEstablish({ mode }: { mode: StoryMode }) {
  const s = STORY.establish;
  // Real spaces between the word spans, so screen readers and search engines read "Our Journey:", not "OurJourney:".
  const words = (text: string) =>
    text.split(" ").map((w, i) => (
      <Fragment key={i}>
        <span data-word className="inline-block">
          {w}
        </span>{" "}
      </Fragment>
    ));
  return (
    <div data-scene="establish" className={sceneClass(mode)}>
      <div className="absolute inset-0">
        <div data-media className={`h-full w-full ${MOTION}`}>
          <StoryImg image={s.image} eager className="h-full w-full object-cover object-[50%_65%]" />
        </div>
      </div>
      <Scrim />
      <TextColumn mode={mode} data-text>
        <p data-badge className={T.badge}>
          {s.badge}
        </p>
        <h1 className={`mt-6 ${T.display}`}>
          {words(s.headline.before)}
          <br />
          <span className="text-[#5CC8F0]">{words(s.headline.highlight)}</span>
          {words(s.headline.after)}
        </h1>
      </TextColumn>
      {mode === "pinned" && (
        <div
          data-cue
          aria-hidden="true"
          className="pointer-events-none absolute bottom-[84px] left-1/2 z-30 hidden -translate-x-1/2 flex-col items-center gap-2 font-mono text-[11px] uppercase tracking-[0.25em] text-white/80 lg:bottom-[96px] sm:flex"
        >
          {s.scrollCue}
          <ArrowDown className="h-4 w-4 animate-bounce motion-reduce:animate-none" />
        </div>
      )}
    </div>
  );
}

/* 2 ─ Tracking shot through town (1975) */
export function SceneTracking({ mode }: { mode: StoryMode }) {
  const s = STORY.tracking;
  return (
    <div data-scene="tracking" className={sceneClass(mode)}>
      <div className="absolute inset-0 overflow-hidden">
        <div data-pan className={`absolute inset-0 ${MOTION}`} style={{ transform: `scale(${s.panScale})` }}>
          <StoryImg image={s.image} className="h-full w-full object-cover" />
          {/* Sepia copy on top; fading its opacity (not animating a filter) keeps the grade change on the compositor */}
          <StoryImg image={{ ...s.image, alt: "" }} data-sepia className="absolute inset-0 h-full w-full object-cover opacity-0 [filter:sepia(.6)_saturate(.8)_contrast(1.05)]" />
        </div>
      </div>
      <PhotoGrade />
      <Scrim />
      <TextColumn mode={mode} data-text>
        <h2 className={T.year}>{s.year}</h2>
        <p className={T.body}>
          <RichText text={s.body} />
        </p>
      </TextColumn>
    </div>
  );
}

/* Foreground speed streaks for the race (inline SVG pattern, tiled across 400% width). */
function SpeedLines() {
  return (
    <svg aria-hidden="true" className="h-full w-full" preserveAspectRatio="none">
      <defs>
        <pattern id="pb-streaks" width="900" height="700" patternUnits="userSpaceOnUse">
          <g stroke="#F4FBFF" strokeLinecap="round">
            <line x1="40" y1="90" x2="300" y2="90" strokeWidth="3" opacity=".55" />
            <line x1="420" y1="160" x2="560" y2="160" strokeWidth="2" opacity=".45" />
            <line x1="120" y1="300" x2="520" y2="300" strokeWidth="4" opacity=".35" />
            <line x1="600" y1="420" x2="860" y2="420" strokeWidth="3" opacity=".5" />
            <line x1="60" y1="520" x2="240" y2="520" strokeWidth="2" opacity=".45" />
            <line x1="320" y1="610" x2="760" y2="610" strokeWidth="5" opacity=".3" />
          </g>
          <g stroke="#5CC8F0" strokeLinecap="round">
            <line x1="700" y1="250" x2="860" y2="250" strokeWidth="3" opacity=".5" />
            <line x1="200" y1="660" x2="380" y2="660" strokeWidth="2" opacity=".5" />
          </g>
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#pb-streaks)" />
    </svg>
  );
}

/* 3 ─ Fast, low race sequence: horizontal track (desktop) / vertical stack (mobile + static) */
export function SceneRace({ mode }: { mode: StoryMode }) {
  const s = STORY.race;
  const pinned = mode === "pinned";
  return (
    <div data-scene="race" className={sceneClass(mode, pinned ? "" : "!justify-start")}>
      {/* layer 1: road background, slow */}
      <div className="absolute inset-0 overflow-hidden">
        <div data-road className={`absolute inset-y-0 left-0 h-full w-max min-w-[220%] ${MOTION}`}>
          <StoryImg image={s.background} className="h-full w-auto min-w-full max-w-none object-cover object-left-bottom" />
        </div>
      </div>

      {pinned && (
        <>
          {/* layer 2: rider, held near the centre; its inner wrapper takes the velocity skew/blur */}
          <div className="pointer-events-none absolute inset-x-0 top-[12%] z-10 flex justify-center lg:inset-x-auto lg:bottom-[9%] lg:right-[6%] lg:top-auto lg:block">
            <div data-rider className={`w-[min(80vw,420px)] lg:w-[min(44vw,640px)] ${MOTION}`}>
              <div data-rider-inner className="origin-bottom">
                <StoryImg image={s.rider} className="h-auto w-full" />
              </div>
            </div>
          </div>
          {/* layer 3: foreground speed lines, fast */}
          <div className="pointer-events-none absolute inset-0 z-[12] overflow-hidden">
            <div data-streaks className={`h-full w-[400%] opacity-0 ${MOTION}`}>
              <SpeedLines />
            </div>
          </div>
        </>
      )}

      <Scrim strength="light" />

      {/* 2012: Pro-Bikers wordmark with a light-streak wipe */}
      <div className="pointer-events-none absolute right-[6%] top-[8%] z-30 hidden lg:block">
        <div data-wordmark className="relative overflow-hidden rounded-2xl border border-[#5CC8F0]/30 bg-[#0B1220]/80 px-6 py-4 backdrop-blur-sm">
          <img src={logo} alt="" width={640} height={80} className="h-10 w-auto drop-shadow-[0_0_18px_rgba(92,200,240,0.55)] xl:h-12" />
          <span
            data-wordmark-streak
            aria-hidden="true"
            className="absolute inset-y-0 left-0 w-1/4 -skew-x-12 bg-gradient-to-r from-transparent via-white/90 to-transparent opacity-0"
          />
        </div>
      </div>

      {/* the track: one panel per year */}
      <div className={pinned ? "absolute inset-0 z-20 overflow-hidden" : "relative z-20"}>
        <div data-track className={pinned ? `flex h-[300%] w-full flex-col lg:h-full lg:w-[300%] lg:flex-row ${MOTION}` : "flex flex-col"}>
          {s.panels.map((p) => (
            <section
              key={p.year}
              aria-label={p.year}
              className={pinned ? "relative h-1/3 w-full lg:h-full lg:w-1/3" : "relative flex min-h-[70svh] flex-col justify-end"}
            >
              <TextColumn mode={mode}>
                <h2 className={T.year}>{p.year}</h2>
                <p className={T.body}>
                  <RichText text={p.body} />
                </p>
              </TextColumn>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

/* 4 ─ Side-profile workshop moment: motion stops, callouts with leader lines */
export function SceneWorkshop({ mode }: { mode: StoryMode }) {
  const s = STORY.workshop;
  // Leader-line endpoints in the 1600x900 artboard (see the comment at the top of 04-workshop-side.svg).
  // Cards are kept inside 52%-94% of the artboard so the scene's 1.06x push-in never pushes them off screen.
  const leaders = [
    { d: "M990 212 C 985 380, 900 520, 872 664", dot: [872, 664] as const, card: { left: "52%", top: "12.2%" } },
    { d: "M1320 342 C 1350 440, 1400 520, 1400 612", dot: [1400, 618] as const, card: { left: "74%", top: "26.5%" } },
  ];
  return (
    <div data-scene="workshop" className={sceneClass(mode, `[container-type:size] ${mode === "static" ? "!h-[100svh]" : ""}`)}>
      {/* Artboard that mimics object-fit: cover for a 16:9 image, so leader lines and cards stay locked to the bike. */}
      <div className="absolute left-1/2 top-0 h-[62cqh] w-[110.2cqh] -translate-x-[70.6%] lg:top-1/2 lg:h-[max(100cqh,56.25cqw)] lg:w-[max(100cqw,177.78cqh)] lg:-translate-x-1/2 lg:-translate-y-1/2">
        <div data-media className={`relative h-full w-full ${MOTION}`}>
          <StoryImg image={s.image} className="h-full w-full" />
          <svg aria-hidden="true" viewBox="0 0 1600 900" preserveAspectRatio="none" className="absolute inset-0 hidden h-full w-full lg:block">
            {leaders.map((l, i) => (
              <g key={i}>
                <path data-leader d={l.d} pathLength={1} fill="none" stroke="#5CC8F0" strokeWidth="2.5" strokeDasharray="1" strokeDashoffset="0" vectorEffect="non-scaling-stroke" />
                <circle data-leader-dot cx={l.dot[0]} cy={l.dot[1]} r="9" fill="#0B1220" stroke="#5CC8F0" strokeWidth="4" />
              </g>
            ))}
          </svg>
          {leaders.map((l, i) => (
            <div key={i} className="absolute hidden w-[20%] lg:block" style={l.card}>
              <div data-callout className="rounded-2xl border border-[#5CC8F0]/40 bg-[#0B1220]/85 px-5 py-4 shadow-[0_20px_40px_-20px_rgba(0,0,0,0.7)] backdrop-blur-sm">
                <p className="font-display text-[clamp(1.5rem,2.4vw,2.25rem)] leading-none text-[#5CC8F0]">{s.callouts[i].value}</p>
                <p className={`mt-2 ${T.label}`}>{s.callouts[i].label}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
      <Scrim />
      <TextColumn mode={mode} data-text>
        <h2 className={T.h2}>{s.heading}</h2>
        {/* Mobile (and static): the callouts live in the copy column instead of on the artboard */}
        <ul className="mt-6 grid grid-cols-2 gap-3 lg:hidden">
          {s.callouts.map((c) => (
            <li key={c.label} className="rounded-xl border border-[#5CC8F0]/40 bg-[#0B1220]/80 px-4 py-3">
              <p className="font-display text-2xl leading-none text-[#5CC8F0]">{c.value}</p>
              <p className={`mt-1.5 ${T.label}`}>{c.label}</p>
            </li>
          ))}
        </ul>
      </TextColumn>
    </div>
  );
}

/* 5 ─ Free-roaming exploration: parallax drift + scroll-tied counters */
export function SceneExplore({ mode }: { mode: StoryMode }) {
  const s = STORY.explore;
  return (
    <div data-scene="explore" className={sceneClass(mode)}>
      {mode === "static" && <span id="stats" className="absolute top-0 scroll-mt-20 lg:scroll-mt-24" />}
      <div className="absolute inset-0 overflow-hidden">
        <div data-media className={`absolute inset-x-0 top-0 h-[116%] ${MOTION}`}>
          <StoryImg image={s.image} className="h-full w-full object-cover object-[50%_35%]" />
        </div>
      </div>
      <PhotoGrade />
      <Scrim />
      <TextColumn mode={mode} data-text>
        <div data-drift className={MOTION}>
          <dl className="flex flex-wrap gap-x-10 gap-y-5">
            {s.counters.map((c) => (
              <div key={c.label} className="flex flex-col">
                <dt className={T.label}>{c.label}</dt>
                <dd data-counter={c.to} data-suffix={c.suffix} className="order-first mb-2 font-display text-[clamp(2.25rem,4.4vw,3.75rem)] leading-none text-[#5CC8F0] tabular-nums">
                  {formatCount(c.to, c.suffix)}
                </dd>
              </div>
            ))}
          </dl>
          <p className={T.body}>{s.body}</p>
        </div>
      </TextColumn>
    </div>
  );
}

/* 6 ─ Slow pull-back to a glowing beacon + title card */
export function SceneBeacon({ mode }: { mode: StoryMode }) {
  const s = STORY.beacon;
  const pinned = mode === "pinned";
  return (
    <div data-scene="beacon" className={sceneClass(mode, pinned ? "" : "!justify-start")}>
      <div className="absolute inset-0 overflow-hidden">
        <div data-media className={`h-full w-full ${MOTION}`}>
          <StoryImg image={s.image} className="h-full w-full object-cover object-[50%_40%]" />
        </div>
      </div>
      <PhotoGrade />
      <div
        data-glow
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 z-[8] mix-blend-screen bg-[radial-gradient(circle_at_50%_55%,rgba(25,167,219,0.75)_0%,rgba(25,167,219,0.25)_28%,transparent_60%)] ${MOTION}`}
      />
      <div data-dim aria-hidden="true" className={`pointer-events-none absolute inset-0 z-[9] bg-[#0B1220] ${pinned ? "opacity-0" : "opacity-60"}`} />
      <Scrim />

      {/* Portrait card: right side on desktop, top on mobile */}
      <div className={pinned ? "pointer-events-none absolute inset-x-0 top-[8%] z-20 flex justify-center lg:inset-x-auto lg:right-[7%] lg:top-1/2 lg:block lg:-translate-y-1/2" : "relative z-20 flex justify-center px-6 pt-16 lg:absolute lg:right-[7%] lg:top-16 lg:block lg:px-0 lg:pt-0"}>
        <div data-portrait className={`w-[min(46vw,220px)] lg:w-[min(26vw,360px)] ${MOTION}`}>
          <div className="overflow-hidden rounded-[20px] border-2 border-[#5CC8F0]/60 shadow-[0_0_60px_rgba(25,167,219,0.45)]">
            <img src={s.image.src} alt="" width={s.image.width} height={s.image.height} loading="lazy" decoding="async" className="aspect-[4/5] w-full object-cover object-[50%_22%]" />
          </div>
        </div>
      </div>

      <TextColumn mode={mode} data-text className={pinned ? "" : "lg:min-h-[100svh] lg:flex lg:flex-col lg:justify-center"}>
        <p className={T.badge}>
          <Trophy className="h-3.5 w-3.5" /> {s.badge}
        </p>
        <h2 className={`mt-5 ${T.h2}`}>{s.name}</h2>
        <p className={T.body}>{s.body}</p>
        <ul className="mt-6 flex flex-wrap gap-3">
          {s.awards.map((a, i) => (
            <li
              key={a}
              data-award
              className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-[13px] font-semibold ${
                i === 0 ? "border-amber-400/50 bg-amber-400/10 text-amber-300" : "border-[#5CC8F0]/50 bg-[#19A7DB]/10 text-[#5CC8F0]"
              }`}
            >
              {i === 0 ? <Trophy className="h-4 w-4" /> : <Award className="h-4 w-4" />}
              {a}
            </li>
          ))}
        </ul>
      </TextColumn>

      {/* End title card */}
      <div
        data-endcard
        className={
          pinned
            ? "absolute inset-0 z-30 flex flex-col items-center justify-center px-6 pb-16 text-center"
            : "relative z-30 flex flex-col items-center px-6 pb-24 pt-8 text-center"
        }
      >
        <img src={logo} alt={s.endCard.title} width={640} height={80} className="h-12 w-auto drop-shadow-[0_0_24px_rgba(92,200,240,0.6)] sm:h-16 lg:h-20" />
        <p className="mt-4 font-mono text-sm uppercase tracking-[0.35em] text-[#C9D3DF]">— {s.endCard.subtitle}</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          {s.endCard.ctas.map((c, i) => (
            <Link
              key={c.href}
              to={c.href}
              className={`inline-flex h-12 items-center rounded-xl px-6 text-[13px] font-heading font-black uppercase tracking-wider transition-opacity hover:opacity-90 ${
                i === 0 ? "bg-[#19A7DB] text-[#0B1220]" : "border border-white/40 text-white"
              }`}
            >
              {c.label}
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
