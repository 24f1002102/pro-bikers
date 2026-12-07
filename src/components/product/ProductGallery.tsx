import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Image as ImageIcon, ImageOff, Maximize2, Rotate3d } from "lucide-react";
import TrimmedProductImage from "@/components/TrimmedProductImage";
import CycleModelViewer from "@/components/product/CycleModelViewer";

interface Props {
  images: string[];
  current: number;
  onSelect: (index: number) => void;
  onOpen: () => void;
  productName: string;
  /** Chip in the top-left corner (tag or category). */
  badge?: string | null;
  discountPercent?: number | null;
  /** Optional `.glb` 3D model URL (cycle products only). */
  modelUrl?: string | null;
  /** Optional handler to open the 3D view in a dedicated fullscreen modal. */
  onOpen3d?: () => void;
}

/**
 * Product media card: a large rounded stage with a category chip,
 * and thumbnail tiles under it. Works with zero, one or many images,
 * and supports interactive 3D `<model-viewer>` when `modelUrl` is provided.
 */
const ProductGallery = ({ images, current, onSelect, onOpen, productName, badge, discountPercent, modelUrl, onOpen3d }: Props) => {
  const reduceMotion = useReducedMotion();
  const [viewMode, setViewMode] = useState<"2d" | "3d">("2d");
  const hasImage = images.length > 0 && Boolean(images[current]);
  const is3dActive = Boolean(modelUrl) && viewMode === "3d";

  const handleOpen3d = () => {
    if (onOpen3d) {
      onOpen3d();
    } else {
      setViewMode("3d");
    }
  };

  useEffect(() => {
    setViewMode("2d");
  }, [modelUrl]);

  return (
    <div className="min-w-0">
      <div
        role={!is3dActive && hasImage ? "button" : undefined}
        tabIndex={!is3dActive && hasImage ? 0 : undefined}
        aria-label={!is3dActive && hasImage ? `Open ${productName} image ${current + 1} full screen` : undefined}
        onClick={!is3dActive && hasImage ? onOpen : undefined}
        onKeyDown={(e) => {
          if (!is3dActive && hasImage && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            onOpen();
          }
        }}
        className={`group relative overflow-hidden rounded-[28px] border border-[#e8edf2] bg-white aspect-[4/3] sm:aspect-[5/4] lg:aspect-[6/5] ${!is3dActive && hasImage ? "cursor-zoom-in" : ""}`}
      >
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

        {modelUrl && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute bottom-4 right-4 z-20 inline-flex items-center rounded-full bg-white/95 p-1 shadow-md ring-1 ring-[#e8edf2]"
            role="group"
            aria-label="Product view mode"
          >
            <button
              type="button"
              onClick={() => setViewMode("2d")}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-heading font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                !is3dActive ? "bg-[#0b0f14] text-white" : "text-[#4b5563] hover:text-[#0b0f14]"
              }`}
            >
              <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" />
              Photos
            </button>
            <button
              type="button"
              onClick={handleOpen3d}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-heading font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                is3dActive ? "bg-primary text-white" : "text-[#4b5563] hover:text-[#0b0f14]"
              }`}
            >
              <Rotate3d className="h-3.5 w-3.5" aria-hidden="true" />
              3D View
            </button>
          </div>
        )}

        {is3dActive && modelUrl ? (
          <CycleModelViewer
            modelUrl={modelUrl}
            poster={images[current] || images[0]}
            productName={productName}
          />
        ) : hasImage ? (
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
            {!modelUrl && (
              <span className="absolute bottom-4 right-4 z-10 hidden sm:flex h-9 w-9 items-center justify-center rounded-full bg-white/90 text-[#111] opacity-0 shadow-sm ring-1 ring-[#e8edf2] transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                <Maximize2 className="h-4 w-4" />
              </span>
            )}
          </>
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-[#9aa4b2]">
            <ImageOff className="h-10 w-10 opacity-60" />
            <span className="text-[12px] font-heading font-black uppercase tracking-[0.2em]">Image coming soon</span>
          </div>
        )}
      </div>

      {(images.length > 1 || Boolean(modelUrl)) && (
        <div className="mt-4 grid grid-cols-4 sm:grid-cols-5 gap-2.5 sm:gap-3" role="tablist" aria-label="Product media">
          {images.slice(0, 9).map((img, idx) => (
            <button
              key={`${img}-${idx}`}
              type="button"
              role="tab"
              aria-selected={!is3dActive && idx === current}
              aria-label={`Show image ${idx + 1}`}
              onClick={() => {
                setViewMode("2d");
                onSelect(idx);
              }}
              className={`relative aspect-square overflow-hidden rounded-2xl border bg-white p-1.5 transition-all ${
                !is3dActive && idx === current ? "border-[#111111] border-2 shadow-sm" : "border-[#e8edf2] hover:border-[#9aa4b2]"
              }`}
            >
              <img src={img} alt="" loading="lazy" className="h-full w-full object-contain" />
            </button>
          ))}
          {modelUrl && (
            <button
              type="button"
              role="tab"
              aria-selected={is3dActive}
              aria-label="Show interactive 3D model"
              onClick={handleOpen3d}
              className={`relative flex aspect-square flex-col items-center justify-center gap-1 overflow-hidden rounded-2xl border bg-[#f8fafc] p-1.5 transition-all ${
                is3dActive ? "border-primary border-2 text-primary shadow-sm" : "border-[#e8edf2] text-[#0b0f14] hover:border-[#9aa4b2]"
              }`}
            >
              <Rotate3d className="h-5 w-5" aria-hidden="true" />
              <span className="text-[10px] font-heading font-black uppercase tracking-wider">3D</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};

export default ProductGallery;
