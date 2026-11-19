import React from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ArrowUpRight } from "lucide-react";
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
    "bg-[#111111] text-white hover:bg-[#000000] focus-visible:ring-[#111111] shadow-md hover:shadow-lg",
  light:
    "bg-white text-slate-900 hover:bg-slate-100 focus-visible:ring-slate-400 shadow-sm",
  dark:
    "bg-slate-900 text-white hover:bg-slate-800 focus-visible:ring-slate-500 shadow-sm",
  "outline-light":
    "border border-white/40 text-white hover:bg-white/10 focus-visible:ring-white/50 backdrop-blur-xs",
  "outline-dark":
    "border border-slate-300 text-slate-900 hover:border-slate-900 hover:bg-slate-900/5 focus-visible:ring-slate-400",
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
      "group inline-flex items-center justify-center gap-2.5 rounded-full px-6 py-3.5 text-sm font-semibold transition-all duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 active:scale-[0.98]",
      variantStyles[variant],
      className
    );

    const Icon = external ? ArrowUpRight : ArrowRight;

    const content = (
      <>
        <span>{children}</span>
        <Icon className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1" />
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
