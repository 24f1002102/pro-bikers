import { motion } from "framer-motion";
import { Link } from "react-router-dom";
import {
  ShieldCheck,
  Award,
  Wrench,
  Compass,
  HeartHandshake,
  MessageCircle,
  Phone,
  MapPin,
  ArrowRight,
} from "lucide-react";
import heroImg from "@/assets/coastal_road_cyclist.jpg";

const trustPoints = [
  { icon: ShieldCheck, text: "100% Genuine Products" },
  { icon: Award, text: "Authorised Dealer" },
  { icon: Wrench, text: "Shimano TEC Certified" },
  { icon: Compass, text: "Expert Advice & Bike Fitting" },
  { icon: HeartHandshake, text: "Service & Support You Can Trust" },
];

const HomeHero = () => {
  return (
    <section className="relative min-h-screen w-full overflow-hidden pt-[var(--header-total-height)] lg:pt-[var(--header-total-height-lg)] bg-black flex flex-col justify-between">
      {/* Background Image with Cinematic Overlay */}
      <div className="absolute inset-0 z-0">
        <img
          src={heroImg}
          alt="Cyclist riding on coastal highway"
          className="w-full h-full object-cover object-center scale-105 animate-fade-in"
        />
        {/* Gradients: Left dark mask for text legibility, subtle bottom vignette */}
        <div className="absolute inset-0 bg-gradient-to-r from-black/90 via-black/60 to-black/20" />
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/30 pointer-events-none" />
      </div>

      {/* Main Hero Content (2 columns on large screens) */}
      <div className="container mx-auto px-4 md:px-6 relative z-10 flex-1 flex items-center py-12 lg:py-20">
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          {/* Left Column: Headlines & CTAs */}
          <motion.div
            initial={{ opacity: 0, x: -30 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.6, ease: "easeOut" }}
            className="lg:col-span-8 max-w-2xl"
          >
            <div className="inline-flex items-center gap-2 mb-4">
              <span className="text-xs md:text-sm font-heading font-extrabold uppercase tracking-[0.2em] text-primary">
                CHENNAI&apos;S PREMIUM CYCLING STORE
              </span>
            </div>

            <h1 className="text-4xl sm:text-5xl md:text-6xl lg:text-[68px] font-heading font-black text-white leading-[1.06] tracking-tight uppercase mb-6">
              MORE THAN A STORE.<br />
              WE&apos;RE YOUR CYCLING<br />
              <span className="text-primary">PARTNER.</span>
            </h1>

            <p className="text-base sm:text-lg md:text-xl text-slate-200 font-body mb-8 leading-relaxed">
              Buy the best. Service the best.<br />
              Ride with the best.
            </p>

            <div className="flex flex-wrap gap-4 items-center">
              <Link
                to="/shop"
                className="bg-primary hover:bg-primary/90 text-white font-heading font-black text-xs md:text-sm uppercase tracking-wider px-8 py-3.5 rounded-lg shadow-[0_4px_20px_rgba(0,168,220,0.35)] transition-all transform hover:-translate-y-0.5 inline-flex items-center gap-2"
              >
                <span>SHOP BIKES</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                to="/servicing"
                className="bg-transparent border-2 border-white/80 hover:border-white text-white hover:bg-white hover:text-black font-heading font-black text-xs md:text-sm uppercase tracking-wider px-8 py-3.5 rounded-lg backdrop-blur-sm transition-all transform hover:-translate-y-0.5"
              >
                BOOK A SERVICE
              </Link>
            </div>
          </motion.div>

          {/* Right Column: Floating Glass Contact Cards */}
          <motion.div
            initial={{ opacity: 0, x: 30 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.6, delay: 0.2, ease: "easeOut" }}
            className="lg:col-span-4 flex flex-col gap-3.5 lg:items-end justify-center mt-6 lg:mt-0"
          >
            {/* WhatsApp Card */}
            <a
              href="https://wa.me/919884057575"
              target="_blank"
              rel="noopener noreferrer"
              className="w-full sm:w-72 bg-white/10 hover:bg-white/20 backdrop-blur-xl rounded-2xl p-4 shadow-[0_8px_32px_0_rgba(0,0,0,0.3)] border border-white/20 hover:border-white/40 flex items-center gap-3.5 group transition-all duration-300 hover:scale-[1.03] hover:shadow-[0_12px_28px_rgba(37,211,102,0.25)]"
            >
              <div className="w-11 h-11 rounded-full bg-[#25D366]/20 text-[#25D366] border border-[#25D366]/30 flex items-center justify-center shrink-0 shadow-sm group-hover:scale-110 group-hover:bg-[#25D366] group-hover:text-white transition-all duration-300">
                <MessageCircle className="w-5 h-5 fill-current" />
              </div>
              <div className="text-left">
                <p className="text-[11px] text-white/70 font-heading font-medium uppercase tracking-wider leading-tight">Chat on</p>
                <p className="text-sm font-heading font-bold text-white group-hover:text-[#25D366] transition-colors leading-tight">WhatsApp</p>
              </div>
            </a>

            {/* Call Us Card */}
            <a
              href="tel:+919884057575"
              className="w-full sm:w-72 bg-white/10 hover:bg-white/20 backdrop-blur-xl rounded-2xl p-4 shadow-[0_8px_32px_0_rgba(0,0,0,0.3)] border border-white/20 hover:border-white/40 flex items-center gap-3.5 group transition-all duration-300 hover:scale-[1.03] hover:shadow-[0_12px_28px_rgba(0,168,220,0.25)]"
            >
              <div className="w-11 h-11 rounded-full bg-[#00A8DC]/20 text-[#00A8DC] border border-[#00A8DC]/30 flex items-center justify-center shrink-0 shadow-sm group-hover:scale-110 group-hover:bg-[#00A8DC] group-hover:text-white transition-all duration-300">
                <Phone className="w-5 h-5 fill-current" />
              </div>
              <div className="text-left">
                <p className="text-[11px] text-white/70 font-heading font-medium uppercase tracking-wider leading-tight">Call Us</p>
                <p className="text-sm font-heading font-bold text-white group-hover:text-[#00A8DC] transition-colors leading-tight">+91 98840 57575</p>
              </div>
            </a>

            {/* Visit Store Card */}
            <a
              href="https://maps.google.com/?q=Pro-Bikers+Perungudi+Chennai"
              target="_blank"
              rel="noopener noreferrer"
              className="w-full sm:w-72 bg-white/10 hover:bg-white/20 backdrop-blur-xl rounded-2xl p-4 shadow-[0_8px_32px_0_rgba(0,0,0,0.3)] border border-white/20 hover:border-white/40 flex items-center gap-3.5 group transition-all duration-300 hover:scale-[1.03] hover:shadow-[0_12px_28px_rgba(230,57,70,0.25)]"
            >
              <div className="w-11 h-11 rounded-full bg-[#E63946]/20 text-[#E63946] border border-[#E63946]/30 flex items-center justify-center shrink-0 shadow-sm group-hover:scale-110 group-hover:bg-[#E63946] group-hover:text-white transition-all duration-300">
                <MapPin className="w-5 h-5 fill-current" />
              </div>
              <div className="text-left">
                <p className="text-[11px] text-white/70 font-heading font-medium uppercase tracking-wider leading-tight">Visit Our Store</p>
                <p className="text-xs md:text-sm font-heading font-bold text-white group-hover:text-[#E63946] transition-colors leading-tight line-clamp-1">Perungudi, OMR, Chennai</p>
              </div>
            </a>
          </motion.div>
        </div>
      </div>

      {/* Bottom Features / Trust Badges Bar */}
      <div className="relative z-10 bg-black/60 backdrop-blur-md border-t border-white/10 py-3.5 px-4">
        <div className="container mx-auto">
          <div className="flex flex-wrap items-center justify-between gap-4 md:gap-6 text-slate-300 text-xs font-heading font-semibold uppercase tracking-wider">
            {trustPoints.map((item, i) => {
              const Icon = item.icon;
              return (
                <div key={i} className="flex items-center gap-2">
                  <Icon className="w-4 h-4 text-primary shrink-0" />
                  <span>{item.text}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
};

export default HomeHero;
