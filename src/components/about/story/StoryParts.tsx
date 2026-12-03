import type { ReactNode } from "react";
import type { StoryImage } from "./aboutStory.config";
import { parseBold } from "./storyMath";

/** "pinned": layered, scroll-driven stage. "static": plain vertical page (reduced motion). */
export type StoryMode = "pinned" | "static";

export const INK = "#0B1220";
export const CYAN = "#19A7DB";
export const CYAN_LIGHT = "#5CC8F0";

/** Root classes for a scene. `group/scene` + data-active drive will-change only while a scene is on screen. */
export function sceneClass(mode: StoryMode, extra = "") {
  const base =
    mode === "pinned"
      ? "absolute inset-0 overflow-hidden"
      : "relative min-h-[100svh] overflow-hidden flex flex-col justify-end lg:justify-center";
  return `group/scene ${base} bg-[#0B1220] ${extra}`;
}

/** Classes for anything GSAP transforms inside a scene: GPU hint only while that scene is active. */
export const MOTION = "group-data-[active=true]/scene:will-change-transform";

export function StoryImg({
  image,
  className = "",
  eager = false,
  ...rest
}: { image: StoryImage; className?: string; eager?: boolean } & Record<`data-${string}`, string | boolean | undefined>) {
  return (
    <img
      src={image.src}
      alt={image.alt}
      width={image.width}
      height={image.height}
      decoding="async"
      loading={eager ? "eager" : "lazy"}
      // React 18 warns on camelCase fetchPriority; the lowercase attribute is passed straight through.
      {...(eager ? { fetchpriority: "high" } : {})}
      draggable={false}
      className={`select-none ${className}`}
      {...rest}
    />
  );
}

/** Dark scrim behind the copy: bottom-up on mobile, left-to-right on desktop. */
export function Scrim({ strength = "normal" }: { strength?: "normal" | "light" }) {
  const mobile =
    strength === "light"
      ? "bg-gradient-to-t from-[#0B1220]/95 via-[#0B1220]/55 via-35% to-transparent to-60%"
      : "bg-gradient-to-t from-[#0B1220] via-[#0B1220]/75 via-40% to-transparent to-75%";
  const desktop =
    strength === "light"
      ? "lg:bg-gradient-to-r lg:from-[#0B1220]/85 lg:via-[#0B1220]/40 lg:via-30% lg:to-transparent lg:to-55%"
      : "lg:bg-gradient-to-r lg:from-[#0B1220]/95 lg:via-[#0B1220]/65 lg:via-35% lg:to-transparent lg:to-70%";
  return <div aria-hidden="true" className={`pointer-events-none absolute inset-0 z-[15] ${mobile} ${desktop}`} />;
}

/**
 * Colour grade + vignette laid over the photographs so they sit with the flat, cel-shaded illustrations:
 * cool cyan shadows, a warm highlight, darkened edges. Static (never animated), so it costs nothing per frame.
 */
export function PhotoGrade() {
  return (
    <>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-[5] mix-blend-soft-light bg-[linear-gradient(160deg,rgba(25,167,219,0.45),rgba(242,121,91,0.3))]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-[6] bg-[radial-gradient(ellipse_at_center,transparent_45%,rgba(11,18,32,0.6)_100%)]"
      />
    </>
  );
}

/** Left (desktop) / bottom (mobile) copy column, max 520px wide. */
export function TextColumn({ mode, children, className = "", ...rest }: { mode: StoryMode; children: ReactNode; className?: string } & Record<`data-${string}`, string | boolean | undefined>) {
  const pos =
    mode === "pinned"
      ? "absolute inset-x-0 bottom-0 flex flex-col justify-end px-6 pb-[96px] pt-24 lg:top-0 lg:right-auto lg:w-[calc(520px+clamp(24px,6vw,96px)+48px)] lg:max-w-full lg:justify-center lg:pb-[140px] lg:pl-[clamp(24px,6vw,96px)] lg:pr-12 lg:pt-8"
      : "relative px-6 py-20 lg:w-[calc(520px+clamp(24px,6vw,96px)+48px)] lg:max-w-full lg:pl-[clamp(24px,6vw,96px)] lg:pr-12";
  return (
    <div className={`z-20 ${pos} ${className}`} {...rest}>
      <div className="max-w-[520px]">{children}</div>
    </div>
  );
}

/** Copy with **bold** segments rendered as <strong>. */
export function RichText({ text }: { text: string }) {
  return (
    <>
      {parseBold(text).map((seg, i) => (seg.bold ? <strong key={i}>{seg.text}</strong> : <span key={i}>{seg.text}</span>))}
    </>
  );
}

export const T = {
  badge:
    "inline-flex items-center gap-2 rounded-full border border-[#19A7DB]/40 bg-[#19A7DB]/15 px-3.5 py-1.5 font-mono text-[11px] uppercase tracking-[0.18em] text-[#5CC8F0]",
  display: "uppercase leading-[0.95] text-white text-[clamp(2.25rem,5.2vw,4.5rem)]",
  h2: "uppercase leading-[0.95] text-white text-[clamp(2rem,5vw,3.75rem)]",
  year: "font-display leading-none text-[#5CC8F0] text-[clamp(3.5rem,11vw,8rem)]",
  body: "mt-5 text-[15px] leading-relaxed text-[#C9D3DF] md:text-[17px] [&_strong]:font-semibold [&_strong]:text-white",
  label: "font-mono text-[11px] uppercase tracking-[0.2em] text-[#C9D3DF]/80",
};
