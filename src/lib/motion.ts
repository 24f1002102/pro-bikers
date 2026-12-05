import { useEffect, useState, useRef } from "react";
import gsap from "gsap";
import ScrollTrigger from "gsap/ScrollTrigger";

if (typeof window !== "undefined") {
  gsap.registerPlugin(ScrollTrigger);
}

export { gsap, ScrollTrigger };

export const EASE = {
  out: "power2.out",
  inOut: "power2.inOut",
  expo: "expo.out",
  smooth: "power3.out",
  /** CSS/Framer equivalent of expo.out (used by the Community hero and Rider ID card). */
  css: [0.16, 1, 0.3, 1] as [number, number, number, number],
};

export const DURATION = {
  fast: 0.3,
  base: 0.6,
  slow: 0.9,
  hero: 1.2,
  /** Standard reveal duration (used by the Home hero entrance). */
  reveal: 0.9,
};

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => {
    if (typeof window === "undefined") return false;
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const handler = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);

  return reduced;
}

export function useGsap(
  targetRef: React.RefObject<HTMLElement | null>,
  callback: (context: { reduced: boolean; scope: HTMLElement }) => void | (() => void),
  deps: React.DependencyList = []
) {
  useEffect(() => {
    const scope = targetRef.current;
    if (!scope) return;
    const reduced = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const cleanup = callback({ reduced, scope });
    return () => {
      if (typeof cleanup === "function") cleanup();
    };
  }, deps);
}

export function revealOnScroll(
  targets: string | Element | Element[] | NodeListOf<Element>,
  options?: { trigger?: string | Element; reduced?: boolean; y?: number; stagger?: number; duration?: number }
) {
  if (options?.reduced) return;
  const trigger = options?.trigger || targets;
  gsap.from(targets, {
    y: options?.y ?? 30,
    opacity: 0,
    duration: options?.duration ?? 0.8,
    stagger: options?.stagger ?? 0.1,
    ease: "power2.out",
    scrollTrigger: {
      trigger: trigger as string | Element,
      start: "top 95%",
      fastScrollEnd: true,
      once: true,
    },
  });
}

export function useCountOnView(end: number, duration: number = 1.5) {
  const ref = useRef<HTMLElement>(null);
  const [value, setValue] = useState(0);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;

    let startTime: number | null = null;
    let animationFrameId: number;

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            const animate = (timestamp: number) => {
              if (!startTime) startTime = timestamp;
              const progress = Math.min((timestamp - startTime) / (duration * 1000), 1);
              setValue(Math.floor(progress * end));
              if (progress < 1) {
                animationFrameId = requestAnimationFrame(animate);
              } else {
                setValue(end);
              }
            };
            animationFrameId = requestAnimationFrame(animate);
            observer.disconnect();
          }
        });
      },
      { threshold: 0.1 }
    );

    observer.observe(element);

    return () => {
      observer.disconnect();
      if (animationFrameId) cancelAnimationFrame(animationFrameId);
    };
  }, [end, duration]);

  return { ref, value };
}
