import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Clock, Wrench, Phone, Car, Train } from "lucide-react";
import ArrowCta from "@/components/motion/ArrowCta";
import WhatsAppIcon from "@/components/icons/WhatsAppIcon";
import showroomRealImg from "@/assets/about/cannondale_lab71.jpg";
import { imageLoadingProps } from "@/lib/image";
import { STORE } from "@/lib/storeInfo";
import { useGsap, revealOnScroll } from "@/lib/motion";

const getIstHour = (): number => {
  const now = new Date();
  const istString = now.toLocaleString("en-US", { timeZone: "Asia/Kolkata", hour: "numeric", hour12: false });
  return Number.parseInt(istString, 10) || 12;
};

const StoreShowcaseSection = () => {
  const sectionRef = useRef<HTMLElement>(null);
  const [isOpenNow, setIsOpenNow] = useState<boolean>(true);

  useEffect(() => {
    const h = getIstHour();
    setIsOpenNow(h >= 10 && h < 20);
  }, []);

  useGsap(sectionRef, ({ reduced }) => {
    revealOnScroll("[data-store-reveal]", { trigger: "[data-store-reveal]", reduced, y: 24, stagger: 0.1 });
  });

  const googleMapsUrl =
    "https://www.google.com/maps/search/?api=1&query=Pro+Bikers+Perungudi+OMR+Chennai";

  return (
    <section
      id="store"
      ref={sectionRef}
      aria-labelledby="store-showcase-title"
      className="relative overflow-hidden bg-[#0b0f14] py-16 text-white md:py-24"
    >
      <div className="container relative z-10 mx-auto px-4 md:px-6">
        <div data-store-reveal className="mb-12 grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-12">
          {/* Store info & direct showroom actions */}
          <div className="lg:col-span-5 space-y-6">
            <div>
              <div className="mb-3 inline-flex items-center gap-2.5">
                <span className="h-px w-8 bg-[#00a6d6]" aria-hidden="true" />
                <span className="font-heading text-xs font-extrabold uppercase tracking-[0.2em] text-primary">
                  Visit Perungudi
                </span>
              </div>

              <h2
                id="store-showcase-title"
                className="font-heading text-3xl font-extrabold uppercase tracking-tight text-white md:text-4xl lg:text-[2.75rem]"
              >
                Visit Our <span className="text-primary">Store.</span>
              </h2>
            </div>

            <div className="space-y-3 font-body text-slate-300">
              <p className="text-lg font-semibold leading-snug text-white">
                Pro-Bikers Cycling Store &amp; Workshop
              </p>
              <p className="text-sm leading-relaxed text-slate-400">
                {STORE.addressLine}
                <br />
                {STORE.city} – {STORE.postalCode}, {STORE.region}
              </p>
            </div>

            <div className="space-y-3 pt-1">
              <div className="flex items-center gap-3 text-xs font-medium text-slate-300 md:text-sm">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#00a6d6]/30 bg-[#00a6d6]/15 text-primary">
                  <Car className="h-4 w-4" />
                </div>
                <span>Easy parking available on OMR for test rides &amp; drop-offs</span>
              </div>
              <div className="flex items-center gap-3 text-xs font-medium text-slate-300 md:text-sm">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#00a6d6]/30 bg-[#00a6d6]/15 text-primary">
                  <Train className="h-4 w-4" />
                </div>
                <span>Nehru Nagar · Near Perungudi MRTS</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <a
                href={googleMapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="group inline-flex items-center gap-3 rounded-xl bg-white px-7 py-3.5 font-heading text-xs font-extrabold uppercase tracking-[0.14em] text-[#0b0f14] transition-all duration-200 hover:bg-[#00a6d6] hover:text-white active:scale-[0.98]"
              >
                <span
                  aria-hidden="true"
                  className="h-3.5 w-1 rounded-full bg-[#00a6d6] transition-colors duration-200 group-hover:bg-white"
                />
                <span>Get Directions</span>
              </a>
              <ArrowCta variant="outline-light" to="/servicing">
                Book Service
              </ArrowCta>
            </div>
          </div>

          {/* Exclusive Perungudi Showroom & Cannondale LAB71 Elite crew photograph */}
          <div className="lg:col-span-7">
            <figure className="group overflow-hidden rounded-xl border border-white/15 bg-[#141920]">
              <div className="aspect-[16/10] w-full overflow-hidden bg-[#141920]">
                <img
                  src={showroomRealImg}
                  alt="Pro-Bikers Perungudi OMR showroom team holding the limited edition Cannondale LAB71 SuperSix EVO toolkit box"
                  className="h-full w-full object-cover object-center transition-transform duration-700 group-hover:scale-[1.02]"
                  {...imageLoadingProps({ priority: true })}
                />
              </div>
              <figcaption className="flex flex-wrap items-center justify-between gap-2 border-t border-white/12 bg-[#141920] px-5 py-3.5">
                <span className="inline-flex items-center gap-2 font-heading text-[11px] font-bold uppercase tracking-[0.14em] text-slate-200">
                  <span className="h-2 w-2 rounded-full bg-[#00a6d6]" aria-hidden="true" />
                  Perungudi Flagship Showroom · OMR Chennai
                </span>
                <span className="font-heading text-[10px] font-extrabold uppercase tracking-[0.16em] text-primary">
                  Cannondale LAB71 · No. 24 / 30 Worldwide
                </span>
              </figcaption>
            </figure>
          </div>
        </div>

        {/* All 4 telemetry cells interactive with hover motion & direct action */}
        <div
          data-store-reveal
          className="grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-white/12 bg-white/12 sm:grid-cols-2 lg:grid-cols-4"
        >
          <a
            href={googleMapsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="group flex items-center gap-3.5 bg-[#141920] p-5 transition-colors hover:bg-[#1a2029]"
          >
            <div className="relative shrink-0">
              <Clock className="h-5 w-5 text-primary transition-transform duration-300 group-hover:rotate-12 group-hover:scale-110" />
              {isOpenNow && (
                <span className="absolute -right-0.5 -top-0.5 flex h-2 w-2" aria-hidden="true">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#25D366] opacity-75" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-[#25D366]" />
                </span>
              )}
            </div>
            <div>
              <p className="font-heading text-[10px] uppercase tracking-wider text-slate-400">
                Monday – Sunday · {isOpenNow ? "Open Now" : "Walk In"}
              </p>
              <p className="font-heading text-xs font-bold text-white transition-colors group-hover:text-primary md:text-sm">
                10:00 AM – 8:00 PM
              </p>
            </div>
          </a>

          <Link
            to="/servicing"
            className="group flex items-center gap-3.5 bg-[#141920] p-5 transition-colors hover:bg-[#1a2029]"
          >
            <Wrench className="h-5 w-5 shrink-0 text-primary transition-transform duration-300 group-hover:-rotate-12 group-hover:scale-110" />
            <div>
              <p className="font-heading text-[10px] uppercase tracking-wider text-slate-400">
                Workshop · Book Slot
              </p>
              <p className="font-heading text-xs font-bold text-white transition-colors group-hover:text-primary md:text-sm">
                9:00 AM – 7:00 PM
              </p>
            </div>
          </Link>

          <a
            href={STORE.telUrl()}
            className="group flex items-center gap-3.5 bg-[#141920] p-5 transition-colors hover:bg-[#1a2029]"
          >
            <Phone className="h-5 w-5 shrink-0 text-primary transition-transform duration-300 group-hover:scale-110" />
            <div>
              <p className="font-heading text-[10px] uppercase tracking-wider text-slate-400">
                Call Us
              </p>
              <p className="font-heading text-xs font-bold text-white transition-colors group-hover:text-primary md:text-sm">
                {STORE.phoneDisplay}
              </p>
            </div>
          </a>

          <a
            href={STORE.whatsappUrl("Hi Pro-Bikers! I'd like bike advice from your showroom team.")}
            target="_blank"
            rel="noopener noreferrer"
            className="group flex items-center gap-3.5 bg-[#141920] p-5 transition-colors hover:bg-[#1a2029]"
          >
            <WhatsAppIcon className="h-5 w-5 shrink-0 text-[#25D366] transition-transform duration-300 group-hover:scale-110" />
            <div>
              <p className="font-heading text-[10px] uppercase tracking-wider text-slate-400">
                WhatsApp
              </p>
              <p className="font-heading text-xs font-bold text-[#25D366] transition-colors group-hover:text-white md:text-sm">
                Chat with Us
              </p>
            </div>
          </a>
        </div>
      </div>
    </section>
  );
};

export default StoreShowcaseSection;
