import { useRef, type ReactNode } from "react";
import { DURATION, EASE, gsap, useGsap } from "@/lib/motion";
import { cn } from "@/lib/utils";

interface SectionIntroProps {
  id?: string;
  index: string;
  eyebrow: string;
  lines: string[];
  children?: ReactNode;
  tone?: "light" | "dark";
  className?: string;
  align?: "left" | "split";
}

/** Numbered eyebrow + masked multi-line headline + optional intro copy, revealed on scroll. */
const SectionIntro = ({ id, index, eyebrow, lines, children, tone = "light", className, align = "split" }: SectionIntroProps) => {
  const ref = useRef<HTMLDivElement>(null);
  const dark = tone === "dark";

  useGsap(ref, ({ reduced, scope }) => {
    const masks = scope.querySelectorAll(".pb-line-mask > span");
    const rest = scope.querySelectorAll("[data-intro-fade]");
    const tl = gsap.timeline({ scrollTrigger: { trigger: scope, start: "top 85%", once: true } });
    if (reduced) {
      tl.from([...masks, ...rest], { autoAlpha: 0, duration: 0.4, clearProps: "opacity,visibility" });
      return;
    }
    tl.from(masks, { yPercent: 110, duration: DURATION.reveal, ease: EASE.expo, stagger: 0.08, clearProps: "transform" }).from(
      rest,
      { autoAlpha: 0, y: 16, duration: 0.7, ease: EASE.out, stagger: 0.06, clearProps: "transform,opacity,visibility" },
      "-=0.6",
    );
  });

  return (
    <div
      ref={ref}
      className={cn(
        "grid gap-6",
        align === "split" && "lg:grid-cols-12 lg:items-end",
        className,
      )}
    >
      <div className={cn(align === "split" && "lg:col-span-7")}>
        <p
          data-intro-fade
          className={cn(
            "mb-4 flex items-center gap-3 font-heading text-[11px] font-bold uppercase tracking-[0.28em]",
            dark ? "text-slate-400" : "text-slate-500",
          )}
        >
          <span className={dark ? "text-primary" : "text-slate-900"}>{index}</span>
          <span aria-hidden="true" className={cn("h-px w-8", dark ? "bg-white/25" : "bg-slate-300")} />
          {eyebrow}
        </p>
        <h2
          id={id}
          className={cn(
            "font-heading font-extrabold uppercase tracking-tight text-[clamp(2.25rem,7vw,4.5rem)] leading-[0.95]",
            dark ? "text-white" : "text-slate-950",
          )}
        >
          {lines.map((line) => (
            <span key={line} className="pb-line-mask">
              <span>{line}</span>
            </span>
          ))}
        </h2>
      </div>
      {children && (
        <div
          data-intro-fade
          className={cn(
            "max-w-md font-body text-sm md:text-base leading-relaxed",
            align === "split" && "lg:col-span-5 lg:justify-self-end",
            dark ? "text-slate-300" : "text-slate-600",
          )}
        >
          {children}
        </div>
      )}
    </div>
  );
};

export default SectionIntro;
