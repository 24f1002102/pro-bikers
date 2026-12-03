/**
 * Beat content for the About ride. Each beat is defined once (`parts`) and laid out by `BeatFrame`, either as an
 * overlay on the ride ("ride" mode: positioned around the rider, animated by RideStory) or as a normal stacked
 * section ("static" mode: reduced motion / no WebGL).
 *
 * Animated elements carry `data-r` (reveal order = DOM order). Counters carry `data-count`.
 * Photos are always shown whole, at their own aspect ratio (never cropped).
 */
import { Fragment, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, CheckCircle, HeartHandshake, Quote, ShieldCheck, Star, Trophy, Wrench } from "lucide-react";
import {
  ACHIEVEMENTS,
  ARRIVAL,
  AWARDS,
  CELEBRITIES,
  CUSTOMERS,
  HERO,
  LEADERS,
  MILESTONES,
  ORIGIN,
  PHOTOS,
  RECOGNITION,
  STATS,
  STORIES,
  TEAM,
  TIMELINE_INTRO,
  TODAY,
  WINNER,
  type Photo,
} from "./content";
import type { BeatSpan } from "./timeline";

export type Mode = "ride" | "static";

/** `**bold**` → <strong>. */
export function Rich({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\*\*[^*]+\*\*)/).map((part, i) =>
        part.startsWith("**") ? (
          <strong key={i} className="font-semibold text-white">
            {part.slice(2, -2)}
          </strong>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ),
      )}
    </>
  );
}

const Kicker = ({ children, tone = "cyan" }: { children: ReactNode; tone?: "cyan" | "amber" | "rose" }) => (
  <p
    data-r
    className={`flex items-center gap-3 font-heading text-[10px] font-bold uppercase tracking-[0.3em] lg:text-[11px] ${
      tone === "amber" ? "text-amber-300" : tone === "rose" ? "text-rose-300" : "text-[#5fd8f7]"
    }`}
  >
    <span aria-hidden className="h-px w-7 bg-current opacity-70" />
    {children}
  </p>
);

const H2 = ({ children }: { children: ReactNode }) => (
  <h2 data-r className="font-heading text-[clamp(1.25rem,3.6cqh,2.6rem)] font-extrabold uppercase leading-[1.02] tracking-tight text-white [text-wrap:balance]">
    {children}
  </h2>
);

const Body = ({ children, className = "" }: { children: ReactNode; className?: string }) => (
  <p data-r className={`font-body text-[clamp(12px,1.75cqh,16px)] leading-relaxed text-white/75 ${className}`}>
    {children}
  </p>
);

/** Whole photo at its own aspect ratio. `load` defers the download until the beat is near. */
export function RidePhoto({
  photo,
  load,
  className = "",
  imgClassName = "",
  caption,
  mode,
}: {
  photo: Photo;
  load: boolean;
  className?: string;
  /** Height cap for the photo itself (the caption sits below it, outside the cap). */
  imgClassName?: string;
  caption?: ReactNode;
  mode: Mode;
}) {
  return (
    <figure data-r="img" className={`pointer-events-auto relative flex flex-col items-center ${className}`}>
      <img
        src={load || mode === "static" ? photo.src : undefined}
        alt={photo.alt}
        width={photo.width}
        height={photo.height}
        loading={mode === "static" ? "lazy" : "eager"}
        decoding="async"
        draggable={false}
        className={`block h-auto w-auto max-w-full rounded-xl bg-white/5 object-contain shadow-[0_30px_70px_-24px_rgba(0,0,0,0.75)] ring-1 ring-white/25 ${imgClassName}`}
      />
      {caption ? <figcaption className="mt-3 w-full text-center">{caption}</figcaption> : null}
    </figure>
  );
}

const Card = ({ children, className = "" }: { children: ReactNode; className?: string }) => (
  <div
    data-r
    className={`pointer-events-auto rounded-2xl bg-[#0b1220]/[0.86] p-5 text-white shadow-[0_30px_80px_-24px_rgba(0,0,0,0.7)] ring-1 ring-white/10 lg:bg-[#0b1220]/75 lg:p-7 lg:backdrop-blur-md ${className}`}
  >
    <div className="space-y-3 lg:space-y-4">{children}</div>
  </div>
);

const Stars = ({ n }: { n: number }) => (
  <div data-r className="flex items-center gap-1 text-amber-400" aria-label={`${n} out of 5 stars`}>
    {Array.from({ length: n }, (_, i) => (
      <Star key={i} aria-hidden className="h-3.5 w-3.5 fill-amber-400" />
    ))}
  </div>
);

const SKILL_ICONS = { wrench: Wrench, shield: ShieldCheck, check: CheckCircle, heart: HeartHandshake } as const;

interface Parts {
  card?: ReactNode;
  photos?: { photo: Photo; caption?: ReactNode }[];
}

function parts(b: BeatSpan): Parts {
  if (b.id === "origin")
    return {
      photos: [{ photo: PHOTOS.balajiStore }],
      card: (
        <>
          <Kicker>{ORIGIN.year} · Chennai</Kicker>
          <H2>{ORIGIN.title}</H2>
          <Body>{ORIGIN.body}</Body>
        </>
      ),
    };
  if (b.id === "timeline-intro")
    return {
      photos: [{ photo: PHOTOS.timelinePoster }],
      card: (
        <>
          <Kicker>
            <Trophy aria-hidden className="h-3.5 w-3.5" /> {TIMELINE_INTRO.badge}
          </Kicker>
          <H2>{TIMELINE_INTRO.title}</H2>
          <Body>{TIMELINE_INTRO.body}</Body>
        </>
      ),
    };
  if (b.id.startsWith("m-")) {
    const i = MILESTONES.findIndex((m) => `m-${m.year}` === b.id);
    const m = MILESTONES[i];
    return {
      card: (
        <>
          <div data-r className="flex items-baseline justify-between gap-4">
            <span className="bg-gradient-to-br from-white via-white to-[#5fd8f7] bg-clip-text font-heading text-[clamp(2.6rem,10cqh,6rem)] font-black leading-none tracking-tighter text-transparent">
              {m.year}
            </span>
            <span className="font-heading text-[11px] font-bold tabular-nums tracking-[0.2em] text-white/45">
              {String(i + 1).padStart(2, "0")} / {MILESTONES.length}
            </span>
          </div>
          <h3 data-r className="font-heading text-[clamp(1.05rem,2.6cqh,1.6rem)] font-bold leading-snug text-white">
            {m.title}
          </h3>
          <Body>{m.desc}</Body>
        </>
      ),
    };
  }
  if (b.id === "today")
    return {
      card: (
        <>
          <Kicker>{TODAY.kicker}</Kicker>
          <Body className="!text-[clamp(14px,2.3cqh,21px)] !leading-snug !text-white/90">
            <Rich text={TODAY.body.replace("Pro-Bikers in 2012", "**Pro-Bikers** in 2012")} />
          </Body>
        </>
      ),
    };
  if (b.id === "winner")
    return {
      photos: [{ photo: PHOTOS.sureshAwards }],
      card: (
        <>
          <p data-r>
            <span className="inline-block rounded-full bg-amber-400 px-3 py-1 font-heading text-[10px] font-bold uppercase tracking-widest text-black">{WINNER.badge}</span>
          </p>
          <h3 data-r className="font-heading text-[clamp(1.3rem,3.4cqh,2.3rem)] font-extrabold leading-tight text-white">
            {WINNER.name}
          </h3>
          <Body>{WINNER.body}</Body>
          <div data-r className="flex flex-wrap gap-2 pt-1">
            {WINNER.pills.map((p, i) => (
              <span
                key={p}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-heading text-[11px] font-semibold ${
                  i === 0 ? "border-amber-400/50 text-amber-300" : "border-[#5fd8f7]/50 text-[#5fd8f7]"
                }`}
              >
                <Trophy aria-hidden className="h-3.5 w-3.5" />
                {p}
              </span>
            ))}
          </div>
        </>
      ),
    };
  if (b.id === "leaders-intro")
    return {
      photos: [{ photo: PHOTOS.leaders }],
      card: (
        <>
          <Kicker>{LEADERS.badge}</Kicker>
          <H2>{LEADERS.title}</H2>
          <p data-r className="font-heading text-[clamp(12px,1.9cqh,16px)] font-semibold tracking-wide text-[#5fd8f7]">
            {LEADERS.subtitle}
          </p>
        </>
      ),
    };
  if (b.id === "leaders-story")
    return {
      card: (
        <>
          <Kicker>{LEADERS.badge}</Kicker>
          <Body>
            <Rich text={LEADERS.p1} />
          </Body>
          <Body>
            <Rich text={LEADERS.p2} />
          </Body>
        </>
      ),
    };
  if (b.id === "leaders-club")
    return {
      card: (
        <>
          <Body>
            <Rich text={LEADERS.p3} />
          </Body>
          <blockquote data-r className="relative rounded-xl border border-[#5fd8f7]/25 bg-[#5fd8f7]/[0.07] p-4">
            <Quote aria-hidden className="absolute right-3 top-3 h-6 w-6 text-[#5fd8f7]/30" />
            <p className="pr-6 font-body text-[clamp(12px,1.7cqh,15px)] italic leading-relaxed text-white/90">"{LEADERS.quote}"</p>
            <footer className="mt-2 font-heading text-[10px] font-bold uppercase tracking-wider text-[#5fd8f7]">{LEADERS.quoteBy}</footer>
          </blockquote>
        </>
      ),
    };
  if (b.id === "achievements-intro")
    return {
      card: (
        <>
          <Kicker tone="amber">
            <Trophy aria-hidden className="h-3.5 w-3.5" /> {ACHIEVEMENTS.badge}
          </Kicker>
          <H2>{ACHIEVEMENTS.title}</H2>
          <p data-r className="font-heading text-[clamp(12px,1.9cqh,16px)] font-semibold tracking-wide text-amber-300">
            {ACHIEVEMENTS.subtitle}
          </p>
          <Body>{ACHIEVEMENTS.body}</Body>
        </>
      ),
    };
  const award = AWARDS.find((a) => a.id === b.id);
  if (award) {
    const i = AWARDS.indexOf(award);
    return {
      photos: [{ photo: award.photo }],
      card: (
        <>
          <Kicker tone="amber">
            {ACHIEVEMENTS.badge} · {String(i + 1).padStart(2, "0")}
          </Kicker>
          <h3 data-r className="font-heading text-[clamp(1.2rem,3.2cqh,2.1rem)] font-extrabold leading-tight text-white">
            {award.title}
          </h3>
          <p data-r className="font-heading text-[11px] font-semibold uppercase tracking-wider text-amber-300">
            {award.subtitle}
          </p>
          <Body>{award.description}</Body>
        </>
      ),
    };
  }
  if (b.id === "recognition")
    return {
      photos: [{ photo: PHOTOS.ecrArticle }],
      card: (
        <>
          <Kicker tone="amber">{ACHIEVEMENTS.badge}</Kicker>
          <ul className="space-y-3">
            {RECOGNITION.map((r) => (
              <li key={r.title} data-r className="flex gap-3">
                <CheckCircle aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-[#5fd8f7]" />
                <div>
                  <h4 className="font-heading text-[clamp(12px,1.8cqh,15px)] font-bold text-white">{r.title}</h4>
                  <p className="font-body text-[clamp(11px,1.55cqh,13.5px)] leading-relaxed text-white/65">{r.description}</p>
                </div>
              </li>
            ))}
          </ul>
        </>
      ),
    };
  if (b.id === "customers-intro")
    return {
      card: (
        <>
          <Kicker tone="rose">
            <HeartHandshake aria-hidden className="h-3.5 w-3.5" /> {CUSTOMERS.badge}
          </Kicker>
          <H2>{CUSTOMERS.title}</H2>
          <p data-r className="font-heading text-[clamp(12px,1.9cqh,16px)] font-semibold tracking-wide text-rose-300">
            {CUSTOMERS.subtitle}
          </p>
          <Body>{CUSTOMERS.body}</Body>
        </>
      ),
    };
  const story = STORIES.find((s) => s.id === b.id);
  if (story)
    return {
      card: (
        <>
          <Stars n={story.rating} />
          <blockquote data-r className="font-body text-[clamp(13px,2cqh,18px)] italic leading-relaxed text-white/90">
            "{story.comment}"
          </blockquote>
          <div data-r>
            <p className="font-heading text-[clamp(13px,1.9cqh,16px)] font-bold text-white">{story.name}</p>
            <p className="font-body text-[12px] text-white/60">
              {story.role} · {story.bikes}
            </p>
          </div>
        </>
      ),
    };
  if (b.id === "celebs-1" || b.id === "celebs-2") {
    const pair = b.id === "celebs-1" ? CELEBRITIES.slice(0, 2) : CELEBRITIES.slice(2, 4);
    return {
      photos: pair.map((c) => ({
        photo: c.photo,
        caption: (
          <span className="inline-block rounded-xl bg-[#0b1220]/85 px-4 py-2.5 ring-1 ring-white/10">
            <span className="block font-heading text-[clamp(13px,2cqh,18px)] font-bold text-white">{c.name}</span>
            <span className="block font-heading text-[10px] font-semibold uppercase tracking-wider text-white/60">{c.subtitle}</span>
            <span className="block font-body text-[11px] text-[#5fd8f7]">{c.bike}</span>
          </span>
        ),
      })),
    };
  }
  if (b.id === "team-intro")
    return {
      photos: [
        {
          photo: PHOTOS.team,
          caption: (
            <span className="block text-left">
              <span className="mb-1.5 inline-block rounded-full bg-[#0b1220] px-3 py-1 font-heading text-[10px] font-bold uppercase tracking-widest text-[#5fd8f7] ring-1 ring-[#5fd8f7]/40">
                {TEAM.photoBadge}
              </span>
              <span className="block font-heading text-[clamp(14px,2.4cqh,22px)] font-bold text-white [text-shadow:0_2px_12px_rgba(0,0,0,0.6)]">{TEAM.photoTitle}</span>
              <span className="block font-body text-[12px] text-white/85 [text-shadow:0_1px_8px_rgba(0,0,0,0.7)]">{TEAM.photoBody}</span>
            </span>
          ),
        },
      ],
      card: (
        <>
          <Kicker>{TEAM.badge}</Kicker>
          <H2>{TEAM.title}</H2>
          <Body>{TEAM.body}</Body>
        </>
      ),
    };
  if (b.id === "team-skills")
    return {
      card: (
        <>
          <Kicker>{TEAM.badge}</Kicker>
          <div className="grid grid-cols-2 gap-x-4 gap-y-4 lg:gap-x-6 lg:gap-y-5">
            {TEAM.skills.map((s) => {
              const Icon = SKILL_ICONS[s.icon];
              return (
                <div key={s.title} data-r>
                  <Icon aria-hidden className="mb-1.5 h-5 w-5 text-[#5fd8f7] lg:h-6 lg:w-6" />
                  <h4 className="font-heading text-[clamp(12px,1.85cqh,16px)] font-bold leading-snug text-white">{s.title}</h4>
                  <p className="mt-1 font-body text-[clamp(10.5px,1.5cqh,13px)] leading-relaxed text-white/65">{s.body}</p>
                </div>
              );
            })}
          </div>
        </>
      ),
    };
  return {};
}

/* ── frames ─────────────────────────────────────────────────────────────── */

const SIDE = {
  left: "lg:left-[4cqw] lg:right-auto",
  right: "lg:right-[5.5cqw] lg:left-auto",
};

/** Desktop: vertically centred on one side. Mobile: bottom sheet. */
const sideBox = (side: "left" | "right", width = "lg:w-[clamp(320px,33cqw,520px)]") =>
  `absolute inset-x-3 bottom-[76px] lg:inset-x-auto lg:bottom-auto lg:top-1/2 lg:-translate-y-1/2 ${width} ${SIDE[side]}`;

export function BeatFrame({ b, mode, load }: { b: BeatSpan; mode: Mode; load: boolean }) {
  if (b.layout === "hero") return <HeroBeat mode={mode} />;
  if (b.layout === "stats") return <StatsBeat mode={mode} />;
  if (b.layout === "end") return <EndBeat mode={mode} />;
  const p = parts(b);
  const other = b.side === "left" ? "right" : "left";

  if (mode === "static") {
    return (
      <div className={`container mx-auto grid items-center gap-8 px-5 py-14 md:px-8 lg:gap-14 ${p.photos?.length ? "lg:grid-cols-2" : "max-w-3xl"}`}>
        {p.photos?.length ? (
          <div className={`flex flex-wrap items-start justify-center gap-6 ${b.layout === "split" && b.side === "right" ? "lg:order-last" : ""}`}>
            {p.photos.map((ph) => (
              <RidePhoto key={ph.photo.src} photo={ph.photo} load mode="static" caption={ph.caption} className={p.photos!.length > 1 ? "w-[min(100%,300px)]" : ""} imgClassName={p.photos!.length > 1 ? "max-h-[380px]" : "max-h-[560px]"} />
            ))}
          </div>
        ) : null}
        {p.card ? <Card>{p.card}</Card> : null}
      </div>
    );
  }

  if (b.layout === "card") return <div className={sideBox(b.side as "left" | "right", b.id === "team-skills" ? "lg:w-[clamp(380px,40cqw,600px)]" : undefined)}>{p.card && <Card>{p.card}</Card>}</div>;

  if (b.layout === "split") {
    const photo = p.photos![0];
    const landscape = photo.photo.width > photo.photo.height;
    return (
      <>
        {/* desktop: photo on b.side, card on the other side, rider in between */}
        <div className={`absolute top-1/2 hidden -translate-y-1/2 lg:flex ${b.side === "left" ? "left-[4cqw]" : "right-[5.5cqw]"} ${landscape ? "w-[36cqw]" : "w-[30cqw]"} justify-center`}>
          <RidePhoto photo={photo.photo} load={load} mode={mode} imgClassName={landscape ? "max-h-[56cqh]" : "max-h-[66cqh]"} />
        </div>
        <div className={`absolute top-1/2 hidden -translate-y-1/2 lg:block lg:w-[clamp(320px,30cqw,480px)] ${SIDE[other]}`}>{p.card && <Card>{p.card}</Card>}</div>
        {/* mobile: photo above the card, both in the bottom sheet */}
        <div className="absolute inset-x-3 bottom-[76px] flex flex-col items-center gap-3 lg:hidden">
          <RidePhoto photo={photo.photo} load={load} mode={mode} imgClassName={landscape ? "max-h-[19cqh]" : "max-h-[25cqh]"} />
          <div className="w-full">{p.card && <Card>{p.card}</Card>}</div>
        </div>
      </>
    );
  }

  if (b.layout === "duo") {
    const [a, c] = p.photos!;
    return (
      <>
        <div className="absolute left-[4cqw] top-1/2 hidden w-[27cqw] -translate-y-1/2 justify-center lg:flex">
          <RidePhoto photo={a.photo} load={load} mode={mode} caption={a.caption} imgClassName="max-h-[52cqh]" />
        </div>
        <div className="absolute right-[5.5cqw] top-1/2 hidden w-[27cqw] -translate-y-1/2 justify-center lg:flex">
          <RidePhoto photo={c.photo} load={load} mode={mode} caption={c.caption} imgClassName="max-h-[52cqh]" />
        </div>
        <div className="absolute inset-x-3 bottom-[76px] grid grid-cols-2 items-end gap-3 lg:hidden">
          <RidePhoto photo={a.photo} load={load} mode={mode} caption={a.caption} imgClassName="max-h-[25cqh]" />
          <RidePhoto photo={c.photo} load={load} mode={mode} caption={c.caption} imgClassName="max-h-[25cqh]" />
        </div>
      </>
    );
  }

  // wide: text above, the wide photo below, rider in the band between (desktop); bottom sheet on mobile
  const photo = p.photos![0];
  return (
    <>
      <div className="absolute left-1/2 top-[11cqh] hidden w-[min(760px,52cqw)] -translate-x-1/2 text-center lg:block">
        <Card className="!bg-[#0b1220]/70">{p.card}</Card>
      </div>
      <div className="absolute bottom-[5cqh] left-1/2 hidden w-[min(980px,56cqw)] -translate-x-1/2 lg:block">
        <WidePhoto photo={photo} load={load} mode={mode} />
      </div>
      <div className="absolute inset-x-3 bottom-[76px] flex flex-col gap-3 lg:hidden">
        <Card>{p.card}</Card>
        <WidePhoto photo={photo} load={load} mode={mode} />
      </div>
    </>
  );
}

function WidePhoto({ photo, load, mode }: { photo: NonNullable<Parts["photos"]>[number]; load: boolean; mode: Mode }) {
  return (
    <figure data-r="img" className="pointer-events-auto relative">
      <img
        src={load || mode === "static" ? photo.photo.src : undefined}
        alt={photo.photo.alt}
        width={photo.photo.width}
        height={photo.photo.height}
        decoding="async"
        loading={mode === "static" ? "lazy" : "eager"}
        className="block h-auto w-full rounded-xl object-contain shadow-[0_30px_70px_-24px_rgba(0,0,0,0.75)] ring-1 ring-white/25"
      />
      <div aria-hidden className="pointer-events-none absolute inset-0 rounded-xl bg-gradient-to-t from-black/70 via-black/10 to-transparent" />
      <figcaption className="absolute bottom-3 left-4 right-4 lg:bottom-5 lg:left-6">{photo.caption}</figcaption>
    </figure>
  );
}

function HeroBeat({ mode }: { mode: Mode }) {
  return (
    <div className={mode === "ride" ? "absolute inset-0 flex flex-col items-center justify-center px-6 text-center" : "container mx-auto px-5 py-24 text-center md:px-8"}>
      <p data-r className="mb-6 inline-flex items-center gap-2 rounded-full bg-[#0b1220] px-4 py-1.5 font-heading text-[10px] font-bold uppercase tracking-[0.25em] text-white shadow-[0_10px_30px_-10px_rgba(11,18,32,0.6)] lg:text-xs">
        {HERO.badge}
      </p>
      <h1 className={`font-heading text-[clamp(2.1rem,8.4cqh,6.4rem)] font-black uppercase leading-[0.92] tracking-tight [text-wrap:balance] ${mode === "ride" ? "text-[#0b1220]" : "text-white"}`}>
        <span data-r className="block">
          {HERO.titleBefore}
        </span>
        <span data-r className={`block bg-gradient-to-r bg-clip-text text-transparent ${mode === "ride" ? "from-[#0087b0] via-[#00a8d6] to-[#2bc3ec]" : "from-[#00a8d6] via-[#5fd8f7] to-white"}`}>
          {HERO.titleHighlight}
        </span>
        <span data-r className="block text-[0.62em] leading-[1.05]">
          {HERO.titleAfter}
        </span>
      </h1>
      {mode === "ride" ? (
        <div data-r data-cue className="absolute bottom-[5cqh] left-1/2 flex -translate-x-1/2 flex-col items-center gap-3">
          <span className="font-heading text-[10px] font-bold uppercase tracking-[0.35em] text-[#0b1220]">{HERO.cue}</span>
          <span aria-hidden className="relative block h-12 w-px overflow-hidden bg-[#0b1220]/20">
            <span className="absolute inset-x-0 top-0 h-1/2 animate-[ridecue_1.8s_cubic-bezier(0.65,0,0.35,1)_infinite] bg-[#0b1220]" />
          </span>
        </div>
      ) : null}
    </div>
  );
}

function StatsBeat({ mode }: { mode: Mode }) {
  const grid = (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-5 lg:grid-cols-4 lg:gap-x-0">
      {STATS.map((s, i) => (
        <div key={s.label} data-r className={`text-center ${i > 0 ? "lg:border-l lg:border-white/15" : ""}`}>
          <dt className="sr-only">{s.label}</dt>
          <dd>
            <span
              className="block font-heading text-[clamp(1.5rem,8.6cqw,2.6rem)] font-black leading-none tracking-tight text-white tabular-nums lg:text-[clamp(2rem,7cqh,4.6rem)]"
              data-count={s.value ?? undefined}
              data-suffix={s.suffix}
            >
              {s.display}
            </span>
            <span aria-hidden className="mt-2 block font-heading text-[10px] font-bold uppercase tracking-[0.22em] text-[#5fd8f7] lg:text-[11px]">
              {s.label}
            </span>
          </dd>
        </div>
      ))}
    </dl>
  );
  if (mode === "static") return <div className="container mx-auto px-5 py-14 md:px-8">{grid}</div>;
  return (
    <div className="absolute inset-x-3 bottom-[76px] lg:inset-x-[10cqw] lg:bottom-auto lg:top-[10cqh]">
      <div data-r className="pointer-events-auto rounded-2xl bg-[#0b1220]/[0.86] px-4 py-6 ring-1 ring-white/10 lg:bg-[#0b1220]/70 lg:px-8 lg:py-8 lg:backdrop-blur-md">
        {grid}
      </div>
    </div>
  );
}

function EndBeat({ mode }: { mode: Mode }) {
  const inner = (
    <div data-r className="pointer-events-auto mx-auto max-w-xl rounded-2xl bg-[#0b1220]/[0.88] px-6 py-6 text-center text-white shadow-[0_30px_80px_-20px_rgba(0,0,0,0.7)] ring-1 ring-white/10 lg:bg-[#0b1220]/75 lg:px-10 lg:py-8 lg:backdrop-blur-md">
      <p data-r className="font-heading text-[10px] font-bold uppercase tracking-[0.35em] text-[#5fd8f7] lg:text-[11px]">
        {ARRIVAL.kicker}
      </p>
      <h2 data-r className="mt-2 font-heading text-[clamp(1.8rem,min(7cqh,10.5cqw),4.4rem)] font-black uppercase leading-none tracking-tight">
        {ARRIVAL.title}
      </h2>
      <p data-r className="mt-2 font-heading text-[12px] font-semibold uppercase tracking-[0.25em] text-white/65">
        {ARRIVAL.subtitle}
      </p>
      <div data-r className="mt-5 flex flex-wrap items-center justify-center gap-3">
        {ARRIVAL.ctas.map((c, i) => (
          <Link
            key={c.href}
            to={c.href}
            className={`group inline-flex items-center gap-2 rounded-full px-5 py-2.5 font-heading text-[12px] font-bold uppercase tracking-wider transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
              i === 0 ? "bg-white text-[#0b1220] hover:bg-[#5fd8f7]" : "text-white ring-1 ring-white/40 hover:bg-white/10"
            }`}
          >
            {c.label}
            <ArrowRight aria-hidden className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
          </Link>
        ))}
      </div>
    </div>
  );
  if (mode === "static") return <div className="container mx-auto px-5 py-16 md:px-8">{inner}</div>;
  return <div className="absolute inset-x-3 bottom-[76px] lg:inset-x-0 lg:bottom-[6cqh]">{inner}</div>;
}
