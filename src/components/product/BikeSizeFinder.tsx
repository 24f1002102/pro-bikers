import { useMemo, useState } from "react";
import { Slider } from "@/components/ui/slider";
import { bikeSizeRange, recommendBikeSize } from "@/lib/productDetail";

interface Props {
  sizes: string[];
  selectedSize: string;
  onRecommend: (size: string) => void;
}

/**
 * "Find my size": rider height slider → indicative frame size. Only rendered when every listed size maps to a
 * height range (letter, road-cm or MTB-inch sizes); the copy makes clear the ranges are indicative.
 */
const BikeSizeFinder = ({ sizes, selectedSize, onRecommend }: Props) => {
  const [height, setHeight] = useState(172);
  const mappable = useMemo(() => sizes.length > 0 && sizes.every((s) => bikeSizeRange(s) !== null), [sizes]);
  const recommended = useMemo(() => (mappable ? recommendBikeSize(height, sizes) : null), [height, sizes, mappable]);

  if (!mappable) return null;

  return (
    <div className="rounded-2xl border border-[#e8edf2] bg-white p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <span className="text-[11px] font-semibold uppercase tracking-[0.15em] text-[#0b0f14]">Find my size</span>
        <span className="text-[11px] text-[#6b7280]">Takes 5 seconds</span>
      </div>
      <div className="mt-4 flex items-center justify-between text-[13px] text-[#374151]">
        <label id="pdp-height-label">Your height</label>
        <span className="font-mono font-semibold text-[#0b0f14]" aria-live="polite">
          {height} cm
        </span>
      </div>
      <Slider
        className="mt-3"
        min={145}
        max={200}
        step={1}
        value={[height]}
        aria-labelledby="pdp-height-label"
        onValueChange={([v]) => setHeight(v)}
      />
      {recommended && (
        <p className="mt-4 text-[13px] text-[#374151]">
          We recommend <strong className="text-[#0b0f14]">{recommended}</strong>.{" "}
          {recommended !== selectedSize && (
            <button
              type="button"
              onClick={() => onRecommend(recommended)}
              className="inline-flex min-h-[24px] items-center font-semibold text-primary underline-offset-2 hover:underline"
            >
              Select {recommended}
            </button>
          )}
          <span className="mt-1 block text-[11px] text-[#6b7280]">
            Ranges are indicative — a fit session in store fine-tunes saddle, stem and reach.
          </span>
        </p>
      )}
    </div>
  );
};

export default BikeSizeFinder;
