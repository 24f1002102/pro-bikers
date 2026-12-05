import { motion } from "framer-motion";
import { Phone, Mail, MapPin, ArrowRight } from "lucide-react";
import WhatsAppIcon from "@/components/icons/WhatsAppIcon";
import { STORE } from "@/lib/storeInfo";

export const ContactCardsSection = () => {
  const contactCards = [
    {
      title: "WhatsApp Us",
      description: "Chat with our experts for quick assistance.",
      cta: "CHAT ON WHATSAPP",
      href: STORE.whatsappUrl(),
      isExternal: true,
      color: "text-[#25D366]",
      bgHover: "hover:border-[#25D366]/40 hover:shadow-[0_12px_28px_rgba(37,211,102,0.12)]",
      btnColor: "text-[#25D366] group-hover:text-[#1eb855]",
      icon: (
        <div className="w-14 h-14 rounded-full bg-[#E8F9EE] flex items-center justify-center text-[#25D366] mb-5 group-hover:scale-110 transition-transform duration-300 shadow-sm">
          <WhatsAppIcon className="w-7 h-7" />
        </div>
      ),
    },
    {
      title: "Call Us",
      description: "Speak to our team",
      subInfo: STORE.phoneDisplay,
      cta: "CALL NOW",
      href: STORE.telUrl(),
      color: "text-[#F5B400]",
      bgHover: "hover:border-[#F5B400]/40 hover:shadow-[0_12px_28px_rgba(245,180,0,0.12)]",
      btnColor: "text-[#F5B400] group-hover:text-[#d49b00]",
      icon: (
        <div className="w-14 h-14 rounded-full bg-[#FFF8E6] flex items-center justify-center text-[#F5B400] mb-5 group-hover:scale-110 transition-transform duration-300 shadow-sm">
          <Phone className="w-7 h-7 fill-current" />
        </div>
      ),
    },
    {
      title: "Email Us",
      description: "Drop us an email anytime",
      subInfo: "info@probikers.in",
      cta: "SEND EMAIL",
      href: "https://mail.google.com/mail/?view=cm&fs=1&to=info@probikers.in",
      isExternal: true,
      color: "text-[#00A8DC]",
      bgHover: "hover:border-[#111111]/40 hover:shadow-[0_12px_28px_rgba(17,17,17,0.12)]",
      btnColor: "text-[#00A8DC] group-hover:text-[#008db8]",
      icon: (
        <div className="w-14 h-14 rounded-full bg-[#F2F2F2] flex items-center justify-center text-[#00A8DC] mb-5 group-hover:scale-110 transition-transform duration-300 shadow-sm">
          <Mail className="w-7 h-7" />
        </div>
      ),
    },
    {
      title: "Visit Us",
      description: "Come by the store",
      subInfo: "Perungudi, OMR, Chennai",
      cta: "GET DIRECTIONS",
      href: "https://maps.google.com/?q=Pro-Bikers+Perungudi+Chennai",
      isExternal: true,
      color: "text-[#E63946]",
      bgHover: "hover:border-[#E63946]/40 hover:shadow-[0_12px_28px_rgba(230,57,70,0.12)]",
      btnColor: "text-[#E63946] group-hover:text-[#c72835]",
      icon: (
        <div className="w-14 h-14 rounded-full bg-[#FDF0F1] flex items-center justify-center text-[#E63946] mb-5 group-hover:scale-110 transition-transform duration-300 shadow-sm">
          <MapPin className="w-7 h-7 fill-current" />
        </div>
      ),
    },
  ];

  return (
    <section className="py-20 bg-[#FBFDFF] border-b border-[#EAECEF]">
      <div className="container mx-auto px-4 md:px-6">
        {/* Section Header */}
        <div className="text-center max-w-xl mx-auto mb-14">
          <p className="text-[11px] font-heading font-extrabold uppercase tracking-[0.25em] text-[#888888] mb-2">
            CONTACT INFO
          </p>
          <h2 className="text-3xl md:text-4xl font-display font-black uppercase tracking-tight text-[#111111]">
            We&apos;re Here To Help
          </h2>
        </div>

        {/* 4 Cards Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {contactCards.map((card, i) => (
            <motion.a
              key={card.title}
              href={card.href}
              target={card.isExternal ? "_blank" : undefined}
              rel={card.isExternal ? "noopener noreferrer" : undefined}
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ delay: i * 0.1, duration: 0.4 }}
              className={`bg-white rounded-3xl p-8 border border-[#E5E5E5]/80 shadow-[0_4px_20px_rgba(0,0,0,0.03)] flex flex-col items-center text-center group transition-all duration-300 ${card.bgHover}`}
            >
              {card.icon}

              <h3 className="text-lg font-heading font-bold text-[#111111] mb-2">
                {card.title}
              </h3>

              <p className="text-xs text-[#666666] font-body mb-1">
                {card.description}
              </p>

              {card.subInfo && (
                <p className="text-xs font-heading font-bold text-[#111111] mb-5">
                  {card.subInfo}
                </p>
              )}

              {!card.subInfo && <div className="mb-5" />}

              <div className={`mt-auto pt-3 inline-flex items-center gap-1.5 text-xs font-heading font-extrabold uppercase tracking-wider transition-colors duration-200 ${card.btnColor}`}>
                <span>{card.cta}</span>
                <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
              </div>
            </motion.a>
          ))}
        </div>
      </div>
    </section>
  );
};

export default ContactCardsSection;
