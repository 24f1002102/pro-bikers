import { useState } from "react";
import { Calendar } from "lucide-react";

interface EventImageProps {
  src?: string;
  alt: string;
  className?: string;
  loading?: "lazy" | "eager";
}

/** Event banner with a branded fallback for missing / broken images. */
const EventImage = ({ src, alt, className = "", loading }: EventImageProps) => {
  const [hasError, setHasError] = useState(false);

  if (!src || hasError) {
    return (
      <span
        role="img"
        aria-label={alt}
        className={`bg-gradient-to-br from-slate-900 via-slate-800 to-slate-950 flex flex-col items-center justify-center p-6 text-center select-none ${className}`}
      >
        <Calendar className="w-8 h-8 text-white/20 mb-2" aria-hidden="true" />
        <span className="text-[10px] font-heading font-black text-slate-400 uppercase tracking-widest">
          Pro-Bikers Event
        </span>
      </span>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading={loading}
      decoding="async"
      onError={() => setHasError(true)}
      className={className}
    />
  );
};

export default EventImage;
