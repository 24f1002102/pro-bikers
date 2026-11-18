import { useRef } from "react";
import { MapPin, Navigation, Clock, Wrench, Phone, MessageCircle, Car, Train, ArrowRight } from "lucide-react";
import storefrontImg from "@/assets/probikers_storefront.jpg";
import { imageLoadingProps } from "@/lib/image";
import { RouteOverlay, SearchScene, ShopOutline } from "@/components/home/store-story/StoreStoryArt";
import { useStoreScrollStory } from "@/components/home/store-story/useStoreScrollStory";
import { STORE } from "@/lib/storeInfo";

export const StoreShowcaseSection = () => {
  const sectionRef = useRef<HTMLElement>(null);
  useStoreScrollStory(sectionRef);

  return (
    <section ref={sectionRef} className="py-16 md:py-24 bg-[#0d1117] text-white relative overflow-hidden">
      {/* Subtle ambient lighting */}
      <div className="absolute top-0 right-1/4 w-96 h-96 bg-primary/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-0 left-10 w-96 h-96 bg-primary/5 rounded-full blur-3xl pointer-events-none" />

      <div data-story="container" className="container mx-auto px-4 md:px-6 relative z-10">
        {/* Main 2-Column Content */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center mb-12">
          {/* Left Column: Address & Details */}
          <div data-story="scene-box" className="lg:col-span-5 space-y-6 relative">
            <div data-story-reveal>
              <p className="text-xs font-heading font-extrabold uppercase tracking-[0.2em] text-primary mb-2">
                WHERE ARE WE?
              </p>
              <h2 className="text-3xl md:text-5xl font-display font-black uppercase tracking-tight text-white">
                Visit Our Store
              </h2>
            </div>

            <div data-story-reveal className="space-y-2 pt-2">
              <h3 className="text-lg md:text-xl font-heading font-bold text-slate-100">
                Probikers Cycling Store & Workshop
              </h3>
              <p className="text-slate-400 text-sm md:text-base leading-relaxed font-body">
                Plot No. 4, 1st Main Road,<br />
                Perungudi, Chennai – 600096<br />
                Tamil Nadu, India.
              </p>
            </div>

            <div data-story-reveal className="space-y-3 pt-2">
              <div className="flex items-center gap-3 text-slate-300 text-sm font-body">
                <div className="w-8 h-8 rounded-full bg-primary/15 text-primary flex items-center justify-center shrink-0 border border-primary/30">
                  <Car className="w-4 h-4" />
                </div>
                <span>Easy parking available</span>
              </div>

              <div className="flex items-center gap-3 text-slate-300 text-sm font-body">
                <div className="w-8 h-8 rounded-full bg-primary/15 text-primary flex items-center justify-center shrink-0 border border-primary/30">
                  <Train className="w-4 h-4" />
                </div>
                <span>10 mins from OMR | Near Perungudi MRTS</span>
              </div>
            </div>

            <div data-story-reveal className="pt-4">
              <a
                href="https://maps.google.com/?q=Pro-Bikers+Perungudi+Chennai"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2.5 bg-white hover:bg-white/90 text-[#111111] font-heading font-extrabold text-xs md:text-sm uppercase tracking-wider px-7 py-3.5 rounded-xl transition-all shadow-[0_4px_20px_rgba(0,0,0,0.35)] group"
              >
                <span>GET DIRECTIONS</span>
                <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
              </a>
            </div>

            {/* Scroll story: person searching for the store (decorative) */}
            <SearchScene />
          </div>

          {/* Right Column: Storefront Photo */}
          <div data-story="card-box" className="lg:col-span-7 relative">
            <div data-story="card" className="relative rounded-2xl md:rounded-3xl overflow-hidden border border-white/10 shadow-[0_20px_50px_rgba(0,0,0,0.5)] group aspect-[16/10]">
              <img
                src={storefrontImg}
                alt="ProBikers Storefront in Perungudi, Chennai"
                width={1376}
                height={768}
                {...imageLoadingProps()}
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-transparent pointer-events-none" />
              <div className="absolute bottom-4 left-4 bg-black/70 backdrop-blur-md px-3.5 py-1.5 rounded-full border border-white/15 text-[11px] font-heading font-semibold uppercase tracking-wider text-slate-200">
                📍 Chennai Flagship Showroom
              </div>
            </div>
            <ShopOutline />
          </div>
        </div>

        {/* Bottom Floating Info Pill Bar */}
        <div
          data-story="pill-bar"
          className="bg-[#161b22]/90 backdrop-blur-md border border-white/10 rounded-2xl md:rounded-full p-4 md:px-8 shadow-xl"
        >
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 md:gap-8 divide-y md:divide-y-0 md:divide-x divide-white/10">
            {/* Store Hours */}
            <div data-story-pill className="flex items-center gap-3 pt-2 md:pt-0">
              <Clock className="w-5 h-5 text-primary shrink-0" />
              <div>
                <p className="text-[11px] text-slate-400 font-heading uppercase tracking-wider">Monday – Sunday</p>
                <p className="text-xs md:text-sm font-heading font-bold text-white">10:00 AM – 8:00 PM</p>
              </div>
            </div>

            {/* Workshop Hours */}
            <div data-story-pill className="flex items-center gap-3 pt-2 md:pt-0 md:pl-6">
              <Wrench className="w-5 h-5 text-primary shrink-0" />
              <div>
                <p className="text-[11px] text-slate-400 font-heading uppercase tracking-wider">Workshop Open</p>
                <p className="text-xs md:text-sm font-heading font-bold text-white">9:00 AM – 7:00 PM</p>
              </div>
            </div>

            {/* Call Us */}
            <a
              data-story-pill
              href={`tel:+${STORE.whatsappNumber}`}
              className="flex items-center gap-3 pt-2 md:pt-0 md:pl-6 group hover:opacity-90"
            >
              <Phone className="w-5 h-5 text-primary shrink-0 group-hover:scale-110 transition-transform" />
              <div>
                <p className="text-[11px] text-slate-400 font-heading uppercase tracking-wider">Call Us</p>
                <p className="text-xs md:text-sm font-heading font-bold text-white group-hover:text-primary transition-colors">{STORE.phoneDisplay}</p>
              </div>
            </a>

            {/* WhatsApp */}
            <a
              data-story-pill
              href={STORE.whatsappUrl()}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-3 pt-2 md:pt-0 md:pl-6 group hover:opacity-90"
            >
              <MessageCircle className="w-5 h-5 text-[#25D366] shrink-0 group-hover:scale-110 transition-transform" />
              <div>
                <p className="text-[11px] text-slate-400 font-heading uppercase tracking-wider">WhatsApp</p>
                <p className="text-xs md:text-sm font-heading font-bold text-[#25D366] group-hover:underline">Chat with Us</p>
              </div>
            </a>
          </div>
        </div>

        {/* Scroll story: route from the pin to the shop (decorative) */}
        <RouteOverlay />
      </div>
    </section>
  );
};

export default StoreShowcaseSection;
