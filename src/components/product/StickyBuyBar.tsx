import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

interface Props {
  visible: boolean;
  name: string;
  price: number;
  summary: string;
  ctaLabel: string;
  onCta: () => void;
}

/**
 * Bottom bar shown once the main buy buttons have scrolled out of view. The right padding keeps the floating
 * WhatsApp button (fixed bottom-right, site-wide) from covering the call to action.
 */
const StickyBuyBar = ({ visible, name, price, summary, ctaLabel, onCta }: Props) => {
  const reduceMotion = useReducedMotion();
  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          initial={reduceMotion ? { opacity: 0 } : { y: "100%" }}
          animate={reduceMotion ? { opacity: 1 } : { y: 0 }}
          exit={reduceMotion ? { opacity: 0 } : { y: "100%" }}
          transition={{ duration: 0.25 }}
          className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-[#0b0f14] text-white"
          data-testid="pdp-sticky-bar"
        >
          <div className="mx-auto flex w-full max-w-[1440px] items-center gap-3 px-[clamp(14px,3vw,48px)] py-3 pr-[88px] sm:pr-[104px]">
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] sm:text-[15px] font-heading font-black uppercase tracking-tight">
                <span className="hidden sm:inline">{name} · </span>
                <span className="text-primary">₹{price.toLocaleString("en-IN")}</span>
              </p>
              <p className="truncate text-[11px] text-white/60 sm:hidden">{name}</p>
            </div>
            {summary && <span className="hidden md:block text-[12px] text-white/60 truncate max-w-[220px]">{summary}</span>}
            <button
              type="button"
              onClick={onCta}
              className="flex-shrink-0 rounded-lg bg-white px-4 sm:px-6 py-2.5 text-[12px] sm:text-[13px] font-heading font-black uppercase tracking-wider text-[#0b0f14] transition-opacity hover:opacity-90"
            >
              {ctaLabel}
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default StickyBuyBar;
