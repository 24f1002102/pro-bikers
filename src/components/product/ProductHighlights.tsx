import type { Highlight } from "@/lib/productDetail";

interface Props {
  headline: [string, string];
  lead: string;
  highlights: Highlight[];
}

/**
 * Dark "why this product" band: a two-line headline, a short lead taken from the product's own description,
 * and up to three headline facts taken from its specifications. Renders nothing if there is nothing to say.
 */
const ProductHighlights = ({ headline, lead, highlights }: Props) => {
  if (highlights.length === 0 && !lead) return null;

  return (
    <section className="bg-[#0b0f14] text-white" aria-labelledby="pdp-highlights-title">
      <div className="mx-auto w-full max-w-[1440px] px-[clamp(18px,3vw,48px)] py-14 md:py-20">
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:items-end">
          <h2
            id="pdp-highlights-title"
            className="uppercase leading-[0.95] tracking-tight text-[clamp(2rem,6.5vw,4.25rem)]"
          >
            {headline[0]}
            <br />
            <span className="text-primary">{headline[1]}</span>
          </h2>
          {lead && <p className="text-[15px] leading-relaxed text-white/70 max-w-xl lg:justify-self-end">{lead}</p>}
        </div>

        {highlights.length > 0 && (
          <div
            className={`mt-10 md:mt-14 grid gap-4 md:gap-5 ${
              highlights.length === 1 ? "md:grid-cols-1" : highlights.length === 2 ? "md:grid-cols-2" : "md:grid-cols-3"
            }`}
          >
            {highlights.map((h) => (
              <div key={`${h.label}-${h.value}`} className="rounded-2xl border border-white/10 bg-white/[0.03] p-6 md:p-7">
                <p
                  className={`font-display uppercase leading-[1.05] text-primary break-words ${
                    h.value.length <= 16 ? "text-[clamp(1.75rem,3.6vw,2.75rem)]" : "text-[clamp(1.25rem,2.2vw,1.6rem)]"
                  }`}
                >
                  {h.value}
                </p>
                <p className="mt-3 text-[12px] font-heading font-black uppercase tracking-[0.18em] text-white/80">{h.label}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};

export default ProductHighlights;
