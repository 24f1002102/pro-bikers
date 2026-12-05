import logoWordmark from "@/assets/logo.png";
import cyclistDark from "@/assets/brand/cyclist-dark.png";
import cyclistWhite from "@/assets/brand/cyclist-white.png";
import { cn } from "@/lib/utils";

interface ProBikersLogoProps {
  /** Light background (white navbar / drawer) vs dark background (footer / hero). */
  variant?: "light" | "dark";
  size?: "header" | "footer" | "compact";
  className?: string;
}

/**
 * Full official Pro-Bikers brand lockup matching the @probikers.omr showroom mark:
 * speed streaks + cyan wordmark + "the way to go" tagline + racing cyclist icon.
 */
const ProBikersLogo = ({
  variant = "light",
  size = "header",
  className,
}: ProBikersLogoProps) => {
  const isDark = variant === "dark";
  const cyclistSrc = isDark ? cyclistWhite : cyclistDark;

  const sizeConfig =
    size === "footer"
      ? {
          streaks: "h-[22px] w-[26px]",
          wordmark: "h-7 w-auto",
          tagline: "text-[16px] mt-0 pr-0.5",
          cyclist: "h-8 w-8",
          gap: "gap-1.5",
        }
      : size === "compact"
        ? {
            streaks: "h-[18px] w-[20px]",
            wordmark: "h-5 w-auto",
            tagline: "text-[12.5px] -mt-[1px] pr-0.5",
            cyclist: "h-6 w-6",
            gap: "gap-1",
          }
        : {
            streaks: "hidden sm:block h-[20px] xl:h-[22px] min-[1600px]:h-[28px] w-[22px] xl:w-[26px]",
            wordmark: "h-[22px] sm:h-6 xl:h-[26px] min-[1600px]:h-8 w-auto",
            tagline: "text-[13px] sm:text-[14px] xl:text-[15px] min-[1600px]:text-[18px] -mt-[1px] pr-0.5",
            cyclist: "h-6 w-6 sm:h-7 sm:w-7 xl:h-8 xl:w-8 min-[1600px]:h-10 min-[1600px]:w-10",
            gap: "gap-1 sm:gap-1.5",
          };

  return (
    <span className={cn("inline-flex items-center select-none", sizeConfig.gap, className)}>
      {/* Tapered horizontal motion speed streaks */}
      <svg
        viewBox="0 0 36 22"
        className={cn("shrink-0 text-[#00a6d6]", sizeConfig.streaks)}
        fill="currentColor"
        aria-hidden="true"
      >
        <polygon points="10,3 36,3 35,5 12,5" />
        <polygon points="3,10 34,10 33,12 5,12" />
        <polygon points="8,17 31,17 30,19 10,19" />
      </svg>

      {/* Wordmark + nested "the way to go" signature */}
      <span className="inline-flex flex-col items-end leading-none pb-0.5">
        <img
          src={logoWordmark}
          alt="Pro-Bikers — the way to go"
          width={640}
          height={80}
          className={cn("block object-contain", sizeConfig.wordmark)}
        />
        <span
          aria-hidden="true"
          style={{ fontFamily: "'Caveat', cursive" }}
          className={cn(
            "font-semibold leading-none tracking-normal",
            sizeConfig.tagline,
            isDark ? "text-white/90" : "text-[#0b0f14]",
          )}
        >
          the way to go
        </span>
      </span>

      {/* Iconic track-racer silhouette */}
      <img
        src={cyclistSrc}
        alt=""
        aria-hidden="true"
        width={114}
        height={112}
        className={cn("shrink-0 object-contain", sizeConfig.cyclist)}
      />
    </span>
  );
};

export default ProBikersLogo;
