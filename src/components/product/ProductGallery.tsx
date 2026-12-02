import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ImageOff, Maximize2 } from "lucide-react";
import TrimmedProductImage from "@/components/TrimmedProductImage";

interface Props {
  images: string[];
  current: number;
  onSelect: (index: number) => void;
  onOpen: () => void;
  productName: string;
  /** Large faded word behind the product (brand name). */
  watermark?: string;
  /** Chip in the top-left corner (tag or category). */
  badge?: string | null;
  discountPercent?: number | null;
}

/**
 * Product media card: a large rounded stage with a faded brand watermark behind the product, a category chip,
 * and thumbnail tiles under it. Works with zero, one or many images.
 */
const ProductGallery = ({ images, current, onSelect, onOpen, productName, watermark, badge, discountPercent }: Props) => {
  const reduceMotion = useReducedMotion();
  const hasImage = images.length > 0 && Boolean(images[current]);

  return (
    <div className="min-w-0">
      <div
        role={hasImage ? "button" : undefined}
        tabIndex={hasImage ? 0 : undefined}
        aria-label={hasImage ? `Open ${productName} image ${current + 1} full screen` : undefined}
        onClick={hasImage ? onOpen : undefined}
        onKeyDown={(e) => {
          if (hasImage && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            onOpen();
          }
        }}
        className={`group relative overflow-hidden rounded-[28px] border border-[#e8edf2] bg-white aspect-[4/3] sm:aspect-[5/4] lg:aspect-[6/5] ${hasImage ? "cursor-zoom-in" : ""}`}
      >
        {watermark && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-[8%] select-none text-center font-display uppercase leading-none text-[#eef2f6] text-[clamp(64px,17vw,220px)] lg:text-[clamp(96px,11vw,220px)] whitespace-nowrap overflow-hidden"
          >
            {watermark}
          </span>
        )}

        {badge && (
          <span className="absolute left-4 top-4 sm:left-6 sm:top-6 z-10 max-w-[60%] truncate rounded-full bg-[#111111] px-3.5 py-1.5 text-[10px] sm:text-[11px] font-heading font-black uppercase tracking-[0.15em] text-white">
            {badge}
          </span>
        )}
        {discountPercent ? (
          <span className="absolute right-4 top-4 sm:right-6 sm:top-6 z-10 rounded-full bg-white px-3 py-1 text-[11px] font-heading font-black uppercase tracking-wider text-primary shadow-sm ring-1 ring-[#e8edf2]">
            Save {discountPercent}%
          </span>
        ) : null}

        {hasImage ? (
          <>
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={current}
                initial={reduceMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={reduceMotion ? undefined : { opacity: 0 }}
                transition={{ duration: 0.2 }}
                className="absolute inset-0 flex items-center justify-center p-6 sm:p-10"
              >
                <TrimmedProductImage
                  src={images[current]}
                  alt={images.length > 1 ? `${productName} — view ${current + 1} of ${images.length}` : productName}
                  className="max-h-full max-w-full w-auto h-auto object-contain"
                  style={{ mixBlendMode: "multiply" }}
                />
              </motion.div>
            </AnimatePresence>
            <span className="absolute bottom-4 right-4 z-10 hidden sm:flex h-9 w-9 items-center justify-center rounded-full bg-white/90 text-[#111] opacity-0 shadow-sm ring-1 ring-[#e8edf2] transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
              <Maximize2 className="h-4 w-4" />
            </span>
          </>
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-[#9aa4b2]">
            <ImageOff className="h-10 w-10 opacity-60" />
            <span className="text-[12px] font-heading font-black uppercase tracking-[0.2em]">Image coming soon</span>
          </div>
        )}
      </div>

      {images.length > 1 && (
        <div className="mt-4 grid grid-cols-4 sm:grid-cols-5 gap-2.5 sm:gap-3" role="tablist" aria-label="Product images">
          {images.slice(0, 10).map((img, idx) => (
            <button
              key={`${img}-${idx}`}
              type="button"
              role="tab"
              aria-selected={idx === current}
              aria-label={`Show image ${idx + 1}`}
              onClick={() => onSelect(idx)}
              className={`relative aspect-square overflow-hidden rounded-2xl border bg-white p-1.5 transition-all ${
                idx === current ? "border-[#111111] border-2 shadow-sm" : "border-[#e8edf2] hover:border-[#9aa4b2]"
              }`}
            >
              <img src={img} alt="" loading="lazy" className="h-full w-full object-contain" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export default ProductGallery;
