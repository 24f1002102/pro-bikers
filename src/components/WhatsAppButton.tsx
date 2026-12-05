import { useRef } from "react";
import { motion } from "framer-motion";
import { STORE } from "@/lib/storeInfo";
import WhatsAppIcon from "@/components/icons/WhatsAppIcon";

const WhatsAppButton = () => {
  const btnRef = useRef<HTMLAnchorElement>(null);

  return (
    <div className="fixed bottom-6 right-6 z-50 flex items-center gap-3 sm:bottom-6 sm:right-6">
      {/* Button */}
      <motion.a
        ref={btnRef}
        href={STORE.whatsappUrl()}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Chat on WhatsApp"
        whileHover={{ scale: 1.08, y: -3 }}
        whileTap={{ scale: 0.96 }}
        transition={{ type: "tween", duration: 0.24, ease: [0.4, 0, 0.2, 1] }}
        className="relative w-12 h-12 rounded-full flex items-center justify-center overflow-hidden
          bg-[#25D366]
          border border-[#25D366]/60
          shadow-[0_0_12px_2px_rgba(37,211,102,0.25),0_4px_16px_-4px_rgba(0,0,0,0.4)]
          hover:bg-white hover:border-white/80
          hover:shadow-[0_0_20px_4px_rgba(37,211,102,0.35),0_6px_20px_-4px_rgba(0,0,0,0.5)]
          active:shadow-[0_0_8px_1px_rgba(37,211,102,0.2)]
          transition-[background-color,box-shadow,border-color] duration-300 ease-out
          motion-reduce:transition-none motion-reduce:hover:transform-none group"
        style={{ WebkitTapHighlightColor: "transparent" }}
      >
        <WhatsAppIcon className="relative w-6 h-6 text-white group-hover:text-black transition-colors duration-300 ease-out" />
      </motion.a>
    </div>
  );
};

export default WhatsAppButton;
