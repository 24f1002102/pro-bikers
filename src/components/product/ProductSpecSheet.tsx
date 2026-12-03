import { useState } from "react";
import { Check } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { SpecSection } from "@/lib/productDetail";

interface Props {
  title: string;
  description?: string | null;
  sections: SpecSection[];
  keyFeatures: string[];
  inTheBox: string[];
}

const DESCRIPTION_CLAMP = 420;

/**
 * Spec sheet: title + description on the left, tabbed detail card on the right. Only tabs that have data are
 * shown (Specs / Highlights / In the box); with no data at all only the description is rendered.
 */
const ProductSpecSheet = ({ title, description, sections, keyFeatures, inTheBox }: Props) => {
  const [expanded, setExpanded] = useState(false);
  const text = (description || "").trim();
  const long = text.length > DESCRIPTION_CLAMP;

  const tabs = [
    sections.length > 0 && { id: "specs", label: "Specs" },
    keyFeatures.length > 0 && { id: "features", label: "Highlights" },
    inTheBox.length > 0 && { id: "box", label: "In the box" },
  ].filter(Boolean) as { id: string; label: string }[];

  if (tabs.length === 0 && !text) return null;

  return (
    <section className="mx-auto w-full max-w-[1440px] px-[clamp(18px,3vw,48px)] py-14 md:py-20" aria-labelledby="pdp-spec-title">
      <Tabs defaultValue={tabs[0]?.id} className="grid gap-8 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.4fr)] lg:gap-14">
        <div className="min-w-0">
          <h2 id="pdp-spec-title" className="uppercase leading-[0.95] tracking-tight text-[#0b0f14] text-[clamp(1.875rem,4vw,3rem)]">
            {title}
          </h2>
          {tabs.length > 1 && (
            <TabsList className="mt-6 h-auto flex-wrap justify-start gap-1 rounded-xl bg-[#eef2f6] p-1">
              {tabs.map((t) => (
                <TabsTrigger
                  key={t.id}
                  value={t.id}
                  className="rounded-lg px-4 py-2 text-[12px] font-heading font-black uppercase tracking-wider text-[#4b5563] data-[state=active]:bg-[#111111] data-[state=active]:text-white data-[state=active]:shadow-none"
                >
                  {t.label}
                </TabsTrigger>
              ))}
            </TabsList>
          )}
          {text && (
            <div className="mt-6">
              <p className={`whitespace-pre-line text-[14px] leading-relaxed text-[#4b5563] ${long && !expanded ? "line-clamp-6" : ""}`}>
                {text}
              </p>
              {long && (
                <button
                  type="button"
                  onClick={() => setExpanded((v) => !v)}
                  className="mt-3 inline-flex min-h-[24px] items-center text-[12px] font-heading font-black uppercase tracking-widest text-primary hover:underline"
                >
                  {expanded ? "Show less" : "Read more"}
                </button>
              )}
            </div>
          )}
        </div>

        {tabs.length > 0 && (
          <div className="min-w-0 rounded-[24px] border border-[#e8edf2] bg-white p-5 sm:p-8">
            <TabsContent value="specs" className="mt-0">
              <div className="space-y-8">
                {sections.map((section) => (
                  <div key={section.title}>
                    {sections.length > 1 && (
                      <h3 className="mb-2 text-[13px] uppercase tracking-[0.14em] text-[#0b0f14]">{section.title}</h3>
                    )}
                    <dl className="divide-y divide-[#eef2f6] border-y border-[#eef2f6]">
                      {section.rows.map(([k, v]) => (
                        <div key={k} className="grid grid-cols-1 gap-1 py-3 sm:grid-cols-[minmax(140px,0.45fr)_minmax(0,1fr)] sm:gap-6">
                          <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#6b7280] sm:pt-0.5">{k}</dt>
                          <dd className="text-[14px] text-[#0b0f14] break-words">{v}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                ))}
              </div>
            </TabsContent>
            <TabsContent value="features" className="mt-0">
              <ul className="grid gap-3 sm:grid-cols-2">
                {keyFeatures.map((f) => (
                  <li key={f} className="flex items-start gap-3 rounded-xl bg-[#f6f8fa] p-4">
                    <span className="mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-[#111111]">
                      <Check className="h-3 w-3 text-white" />
                    </span>
                    <span className="text-[14px] leading-snug text-[#374151]">{f}</span>
                  </li>
                ))}
              </ul>
            </TabsContent>
            <TabsContent value="box" className="mt-0">
              <ul className="divide-y divide-[#eef2f6] border-y border-[#eef2f6]">
                {inTheBox.map((item) => (
                  <li key={item} className="flex items-center gap-3 py-3 text-[14px] text-[#0b0f14]">
                    <Check className="h-4 w-4 flex-shrink-0 text-primary" />
                    {item}
                  </li>
                ))}
              </ul>
            </TabsContent>
          </div>
        )}
      </Tabs>
    </section>
  );
};

export default ProductSpecSheet;
