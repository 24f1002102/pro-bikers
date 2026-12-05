import React from "react";
import { Link } from "react-router-dom";
import cyclistDark from "@/assets/brand/cyclist-dark.png";
import cyclistWhite from "@/assets/brand/cyclist-white.png";
import { cn } from "@/lib/utils";

export type ArrowCtaVariant = "primary" | "light" | "dark" | "outline-light" | "outline-dark";

export interface ArrowCtaProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ArrowCtaVariant;
  to?: string;
  href?: string;
  external?: boolean;
  className?: string;
  children?: React.ReactNode;
  "aria-label"?: string;
}

const variantStyles: Record<ArrowCtaVariant, string> = {
  primary:
    "bg-white text-[#0b0f14] hover:bg-[#00a6d6] hover:text-white focus-visible:ring-[#00a6d6] shadow-md hover:shadow-lg",
  light:
    "bg-white text-[#0b0f14] hover:bg-[#00a6d6] hover:text-white focus-visible:ring-[#00a6d6] shadow-sm",
  dark:
    "bg-[#0b0f14] text-white hover:bg-[#00a6d6] hover:text-white focus-visible:ring-[#00a6d6] shadow-sm",
  "outline-light":
    "border border-white/30 bg-white/[0.04] text-white hover:border-[#00a6d6] hover:bg-[#00a6d6] focus-visible:ring-[#00a6d6]",
  "outline-dark":
    "border border-slate-300 bg-white text-[#0b0f14] hover:border-[#0b0f14] hover:bg-[#0b0f14] hover:text-white focus-visible:ring-[#0b0f14]",
};

export const ArrowCta = React.forwardRef<HTMLButtonElement | HTMLAnchorElement, ArrowCtaProps>(
  (
    {
      variant = "primary",
      to,
      href,
      external,
      className,
      children,
      "aria-label": ariaLabel,
      onClick,
      ...props
    },
    ref
  ) => {
    const baseClasses = cn(
      "group inline-flex items-center justify-center gap-3 rounded-xl px-6 py-3.5 font-heading text-xs font-extrabold uppercase tracking-[0.14em] transition-all duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 active:scale-[0.98]",
      variantStyles[variant],
      className
    );

    const isSolid = variant === "primary" || variant === "light" || variant === "dark";
    const cyclistSrc = variant === "dark" ? cyclistWhite : cyclistDark;

    const content = (
      <>
        {isSolid && (
          <img
            src={cyclistSrc}
            alt=""
            aria-hidden="true"
            width={114}
            height={112}
            className="h-5 w-5 shrink-0 object-contain transition-transform duration-300 ease-out group-hover:translate-x-1 motion-reduce:transition-none motion-reduce:group-hover:transform-none"
          />
        )}
        <span>{children}</span>
      </>
    );

    if (to) {
      return (
        <Link
          to={to}
          className={baseClasses}
          aria-label={ariaLabel}
          onClick={onClick as unknown as React.MouseEventHandler<HTMLAnchorElement>}
          ref={ref as React.Ref<HTMLAnchorElement>}
        >
          {content}
        </Link>
      );
    }

    if (href) {
      return (
        <a
          href={href}
          className={baseClasses}
          aria-label={ariaLabel}
          target={external ? "_blank" : undefined}
          rel={external ? "noopener noreferrer" : undefined}
          onClick={onClick as unknown as React.MouseEventHandler<HTMLAnchorElement>}
          ref={ref as React.Ref<HTMLAnchorElement>}
        >
          {content}
        </a>
      );
    }

    return (
      <button
        ref={ref as React.Ref<HTMLButtonElement>}
        className={baseClasses}
        aria-label={ariaLabel}
        onClick={onClick}
        {...props}
      >
        {content}
      </button>
    );
  }
);

ArrowCta.displayName = "ArrowCta";

export default ArrowCta;
