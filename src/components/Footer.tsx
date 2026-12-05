import { Link } from "react-router-dom";
import { Phone, Mail, MapPin, Instagram, Facebook, Youtube, ArrowUpRight } from "lucide-react";
import WhatsAppIcon from "@/components/icons/WhatsAppIcon";
import ProBikersLogo from "@/components/ProBikersLogo";
import { STORE } from "@/lib/storeInfo";

const SHOP_LINKS = [
  { name: "Road Bikes", href: "/shop/race-road" },
  { name: "Mountain Bikes", href: "/shop/mtb" },
  { name: "Hybrid Bikes", href: "/shop/city-fitness" },
  { name: "Components", href: "/components" },
  { name: "Apparel", href: "/apparels" },
  { name: "Accessories", href: "/accessories" },
  { name: "Pre-Owned", href: "/pre-owned" },
  { name: "Sale", href: "/sales" },
];

// Each label goes to the page that actually covers it (these all used to point at /servicing).
const SERVICE_LINKS = [
  { name: "Bike Servicing", href: "/servicing" },
  { name: "Book an Appointment", href: "/servicing/schedule" },
  { name: "Bike Fitting & Workshop", href: "/services" },
  { name: "Bike Rental", href: "/rental" },
  { name: "Group Rides & Events", href: "/community" },
];

const SOCIALS = [
  { Icon: Instagram, label: "Instagram", href: STORE.social.instagram },
  { Icon: Facebook, label: "Facebook", href: STORE.social.facebook },
  { Icon: Youtube, label: "YouTube", href: STORE.social.youtube },
].filter((s) => s.href);

const heading = "mb-5 font-heading text-[13px] font-bold uppercase tracking-[0.16em] text-white";
const link = "text-[14px] text-white/65 transition-colors duration-200 hover:text-white";
const iconBtn =
  "flex h-10 w-10 items-center justify-center rounded-full border border-white/15 text-white/80 transition-colors hover:border-white/40 hover:text-white";

const Footer = () => {
  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    `${STORE.name}, ${STORE.addressLine}, ${STORE.city} ${STORE.postalCode}`,
  )}`;

  return (
    <footer className="bg-[#0b0f14] text-white">
      <div className="container mx-auto px-5 pb-8 pt-16 md:px-8 md:pt-20">
        <div className="grid grid-cols-2 gap-x-8 gap-y-12 lg:grid-cols-[1.4fr_1fr_1fr_1.3fr] lg:gap-12">
          {/* Brand */}
          <div className="col-span-2 lg:col-span-1">
            <Link to="/" className="inline-block">
              <ProBikersLogo variant="dark" size="footer" />
            </Link>
            <p className="mt-5 max-w-xs text-[14px] leading-relaxed text-white/65">
              Chennai's premium cycling store and workshop. Riding with the city since 1975, from Balaji Cycles to Pro-Bikers.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-2.5">
              <a href={STORE.whatsappUrl()} target="_blank" rel="noopener noreferrer" aria-label="Chat with us on WhatsApp" className={iconBtn}>
                <WhatsAppIcon className="h-4 w-4" />
              </a>
              {SOCIALS.map(({ Icon, label, href }) => (
                <a key={label} href={href} target="_blank" rel="noopener noreferrer" aria-label={label} className={iconBtn}>
                  <Icon className="h-4 w-4" />
                </a>
              ))}
              {STORE.social.instagram && (
                <a
                  href={STORE.social.instagram}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-10 items-center gap-2 rounded-full border border-white/15 px-3.5 font-heading text-[11px] font-bold uppercase tracking-[0.12em] text-white/80 transition-colors hover:border-[#00a6d6] hover:text-white"
                >
                  {STORE.social.instagramHandle}
                </a>
              )}
            </div>
          </div>

          {/* Shop */}
          <nav aria-label="Shop">
            <h4 className={heading}>Shop</h4>
            <ul className="space-y-3">
              {SHOP_LINKS.map((item) => (
                <li key={item.name}>
                  <Link to={item.href} className={link}>
                    {item.name}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          {/* Services */}
          <nav aria-label="Services">
            <h4 className={heading}>Services</h4>
            <ul className="space-y-3">
              {SERVICE_LINKS.map((item) => (
                <li key={item.name}>
                  <Link to={item.href} className={link}>
                    {item.name}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          {/* Visit */}
          <div className="col-span-2 lg:col-span-1">
            <h4 className={heading}>Visit the store</h4>
            <ul className="space-y-4 text-[14px] text-white/65">
              <li>
                <a href={mapsUrl} target="_blank" rel="noopener noreferrer" className="flex items-start gap-3 transition-colors hover:text-white">
                  <MapPin className="mt-0.5 h-4 w-4 flex-shrink-0 text-primary" />
                  <span>
                    {STORE.addressLine}, {STORE.city} {STORE.postalCode}
                    <span className="mt-1.5 flex items-center gap-1 text-[12px] font-semibold uppercase tracking-wider text-primary">
                      Get directions <ArrowUpRight className="h-3.5 w-3.5" />
                    </span>
                  </span>
                </a>
              </li>
              <li>
                <a href={STORE.telUrl()} className="flex items-center gap-3 transition-colors hover:text-white">
                  <Phone className="h-4 w-4 flex-shrink-0 text-primary" />
                  {STORE.phoneDisplay}
                </a>
              </li>
              <li>
                <a href={`mailto:${STORE.email}`} className="flex items-center gap-3 transition-colors hover:text-white">
                  <Mail className="h-4 w-4 flex-shrink-0 text-primary" />
                  {STORE.email}
                </a>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-14 flex flex-col items-center justify-between gap-4 border-t border-white/10 pt-7 text-[12px] text-white/45 md:flex-row">
          <p>© {new Date().getFullYear()} Pro-Bikers. All rights reserved.</p>
          <div className="flex items-center gap-6">
            <Link to="/contact" className="transition-colors hover:text-white">
              Contact
            </Link>
            <Link to="/admin" className="transition-colors hover:text-white">
              Admin Portal
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
