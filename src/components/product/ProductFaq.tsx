import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import type { FaqItem } from "@/lib/productDetail";

interface Props {
  items: FaqItem[];
}

/** "Good to know" accordion with category-specific questions. The first item starts open. */
const ProductFaq = ({ items }: Props) => {
  if (items.length === 0) return null;
  return (
    <div className="min-w-0">
      <h2 className="uppercase leading-[0.95] tracking-tight text-[#0b0f14] text-[clamp(1.75rem,3.5vw,2.5rem)]">Good to know</h2>
      <Accordion type="single" collapsible defaultValue="faq-0" className="mt-6 border-t border-[#e5eaf0]">
        {items.map((item, i) => (
          <AccordionItem key={item.q} value={`faq-${i}`} className="border-[#e5eaf0]">
            <AccordionTrigger className="py-4 text-left text-[14px] font-semibold text-[#0b0f14] hover:no-underline">
              {item.q}
            </AccordionTrigger>
            <AccordionContent className="text-[14px] leading-relaxed text-[#4b5563]">{item.a}</AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </div>
  );
};

export default ProductFaq;
