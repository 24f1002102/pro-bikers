import logo from "@/assets/logo.png";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/contexts/AuthContext";
import { useCart } from "@/contexts/CartContext";
import { bikes } from "@/data/bikes";
import { accessoryCategories, accessoryBrands, apparelCategories, apparelBrands } from "@/data/accessories";
import { componentCategories, componentBrands } from "@/data/components";
import { saleSubcategories } from "@/data/saleCategories";
import { cycleBrands } from "@/data/brands";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronRight, Menu, MessageCircle, Phone, Search, ShoppingCart, User as UserIcon, X, ChevronDown, Tag, UserCheck, Users, HeartHandshake, Trophy, Clock, Shield } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import AnnouncementBar from "./AnnouncementBar";
import { supabase, Sale } from "@/lib/supabase";

const navLinks = [
  { label: "Sale", href: "/sales" },
  { label: "Bikes", href: "/shop" },
  { label: "Components", href: "/components" },
  { label: "Apparels", href: "/apparels" },
  { label: "Accessories", href: "/accessories" },
  { label: "Service", href: "/servicing" },
  { label: "Community", href: "/community" },
  { label: "About", href: "/about" },
  { label: "Contact", href: "/contact" },
];

const bikeDropdownCategories = [
  { label: "Road Bikes", key: "road", href: "/shop/race-road" },
  { label: "Gravel Bikes", key: "gravel", href: "/shop/gravel" },
  { label: "Mountain Bikes", key: "mtb", href: "/shop/mtb" },
  { label: "Hybrid Bikes", key: "hybrid", href: "/shop/city-fitness" },
  { label: "Triathlon / TT bikes", key: "triathlon", href: "/shop?category=triathlon" },
  { label: "Track Bikes", key: "track", href: "/shop?category=track" },
  { label: "E-bikes", key: "ebikes", href: "/shop?category=ebikes" },
  { label: "Frame sets", key: "framesets", href: "/shop?category=framesets" },
  { label: "Kids Bikes", key: "kids", href: "/shop/kids" },
  { label: "Pre-owned Bikes", key: "pre-owned", href: "/shop/pre-owned" },
  { label: "Restoration Bikes", key: "restoration", href: "/shop/restoration" },
  { label: "Stock Clearance/Sale", key: "sale", href: "/sales" },
];

const aboutDropdownItems = [
  { label: "Our Journey", href: "/about#journey", description: "50 years of cycling heritage in Chennai", icon: Clock },
  { label: "Our Impact", href: "/about#stats", description: "Decades of service & happy riders", icon: Shield },
  { label: "Meet our owner", href: "/about#owner", description: "Meet Suresh & the story of Pro-Bikers", icon: UserCheck },
  { label: "Achievements", href: "/about#achievements", description: "50+ years of excellence & GCN recognition", icon: Trophy },
  { label: "Meet our customers", href: "/about#customers", description: "Rider stories & cycling community", icon: HeartHandshake },
  { label: "Meet our team", href: "/about#team", description: "Our master mechanics & fitting specialists", icon: Users },
];

const getBikesForCategory = (key: string) => {
  if (key === "road") {
    return bikes.filter(b => b.category === "race-road" || b.category === "endurance-road");
  }
  if (key === "gravel") {
    return bikes.filter(b => b.category === "gravel");
  }
  if (key === "mtb") {
    return bikes.filter(b => b.category === "mtb");
  }
  if (key === "hybrid") {
    return bikes.filter(b => b.category === "city-fitness" || b.category === "hybrid");
  }
  if (key === "triathlon") {
    return bikes.filter(b => b.category === "race-road" && (b.tag === "Triathlon" || b.name.toLowerCase().includes("plasma") || b.name.toLowerCase().includes("tt")));
  }
  if (key === "track") {
    return bikes.filter(b => b.category === "track" || b.bikeType?.toLowerCase().includes("track") || b.name.toLowerCase().includes("track") || b.name.toLowerCase().includes("pista"));
  }
  if (key === "ebikes") {
    return bikes.filter(b => b.bikeType?.toLowerCase().includes("electric") || b.bikeType?.toLowerCase().includes("e-bike") || b.category === "hybrid");
  }
  if (key === "framesets") {
    return bikes.filter(b => b.frameMaterial === "Carbon" || b.tag === "Pro");
  }
  if (key === "sale") {
    return bikes.filter(b => b.tag === "Sale" || b.tag === "Stock Clearance/Sale" || (b.originalPrice && b.originalPrice > b.price));
  }
  if (key === "kids") {
    return bikes.filter(b => b.size === "20" || b.size === "24" || b.name.toLowerCase().includes("kids") || b.name.toLowerCase().includes("junior"));
  }
  if (key === "pre-owned") {
    return bikes.filter(b => b.condition === "used" || b.tag === "Pre-Owned");
  }
  if (key === "restoration") {
    return bikes.filter(b => b.tag === "Restoration" || b.condition === "restored");
  }
  return [];
};

const Header = () => {
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [activeDropdown, setActiveDropdown] = useState<string | null>(null);
  const [hoveredCategory, setHoveredCategory] = useState<string | null>(null);
  const [hoveredBrand, setHoveredBrand] = useState<string | null>(null);
  const [mobileExpanded, setMobileExpanded] = useState<Record<string, boolean>>({});
  const [activeSales, setActiveSales] = useState<Sale[]>([]);

  useEffect(() => {
    const fetchSales = async () => {
      const now = new Date().toISOString();
      const { data } = await supabase
        .from("sales")
        .select("*")
        .eq("is_active", true)
        .or(`valid_until.is.null,valid_until.gte.${now}`)
        .order("created_at", { ascending: false });
      if (data) setActiveSales(data);
    };
    fetchSales();
  }, []);
  
  const toggleMobileExpanded = (key: string) => {
    setMobileExpanded(prev => ({ ...prev, [key]: !prev[key] }));
  };
  const dropdownTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const subTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const location = useLocation();
  const navigate = useNavigate();
  const { totalItems, setIsOpen } = useCart();
  const { user, signOut } = useAuth();

  const handleAboutLinkClick = (href: string) => {
    setActiveDropdown(null);
    setMobileOpen(false);
    const hashIndex = href.indexOf('#');
    if (hashIndex !== -1 && location.pathname === '/about') {
      const hash = href.slice(hashIndex);
      const element = document.querySelector(hash);
      if (element) {
        element.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }
  };

  const openDropdown = useCallback((key: string) => {
    if (dropdownTimeout.current) clearTimeout(dropdownTimeout.current);
    setActiveDropdown(key);
    setHoveredCategory(null);
    setHoveredBrand(null);
  }, []);

  const closeDropdown = useCallback(() => {
    dropdownTimeout.current = setTimeout(() => {
      setActiveDropdown(null);
      setHoveredCategory(null);
      setHoveredBrand(null);
    }, 150);
  }, []);

  const keepDropdownOpen = useCallback(() => {
    if (dropdownTimeout.current) clearTimeout(dropdownTimeout.current);
  }, []);

  const openSub = useCallback((key: string, type: "category" | "brand") => {
    if (subTimeout.current) clearTimeout(subTimeout.current);
    if (type === "category") setHoveredCategory(key);
    else setHoveredBrand(key);
  }, []);

  const closeSub = useCallback((type: "category" | "brand") => {
    subTimeout.current = setTimeout(() => {
      if (type === "category") setHoveredCategory(null);
      else setHoveredBrand(null);
    }, 100);
  }, []);

  const keepSubOpen = useCallback(() => {
    if (subTimeout.current) clearTimeout(subTimeout.current);
    if (dropdownTimeout.current) clearTimeout(dropdownTimeout.current);
  }, []);


  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 20);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    setMobileOpen(false);
    setActiveDropdown(null);
  }, [location]);

  useEffect(() => {
    document.body.style.overflow = mobileOpen ? "hidden" : "";
    return () => { document.body.style.overflow = ""; };
  }, [mobileOpen]);

  return (
    <header className="fixed top-0 left-0 right-0 z-50">
      <AnnouncementBar />
      <div
        className={`w-full border-b border-black/5 transition-all duration-300 h-[var(--navbar-height)] lg:h-[var(--navbar-height-lg)] ${
          scrolled ? "bg-white/95 backdrop-blur-md shadow-sm" : "bg-white"
        }`}
      >
        <div className="container mx-auto px-4 md:px-6 h-full flex items-center">
          <div className="flex items-center justify-between w-full h-full">
            {/* Logo */}
            <Link to="/" className={`z-50 mr-2 min-w-0 shrink ${searchOpen ? "hidden sm:block" : ""}`}>
              <img src={logo} alt="Pro-Bikers" width={640} height={80} className="block h-auto w-full max-w-[256px] xl:h-7 xl:w-auto xl:max-w-none min-[1600px]:h-10" />
            </Link>
            {/* Center nav */}
            <nav className="hidden xl:flex items-center gap-0 min-[1600px]:gap-1">
              {navLinks.map((link) => {
                const isActive = location.pathname === link.href;
                const hasDropdown = link.label === "Bikes" || link.label === "Components" || link.label === "Apparels" || link.label === "Accessories" || link.label === "Sale" || link.label === "About";
                return (
                  <div
                    key={link.label}
                    className="relative"
                    onMouseEnter={hasDropdown ? () => openDropdown(link.label) : undefined}
                    onMouseLeave={hasDropdown ? closeDropdown : undefined}
                  >
                    <Link
                      to={link.href}
                      className={`site-nav-link relative px-1.5 py-2 text-[10.5px] min-[1600px]:px-2.5 min-[1600px]:text-[11.5px] min-[1880px]:px-3.5 min-[1880px]:text-[13px] font-body font-semibold uppercase tracking-[0.04em] min-[1600px]:tracking-[0.08em] whitespace-nowrap transition-colors duration-300 ease-out flex items-center gap-1
                        ${isActive ? "text-primary" : link.label === "Sale" ? "text-red-500 hover:text-red-600" : "text-[#111111] hover:text-primary"}
                      `}
                    >
                      {link.label}
                      {link.label === "Sale" && activeSales.length > 0 && (
                        <span className="ml-1 inline-flex items-center bg-[#111111] text-white text-[8px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-full leading-none">
                          LIVE
                        </span>
                      )}
                      {hasDropdown && link.label !== "Sale" && <ChevronDown className="w-3 h-3 opacity-60" />}
                      {link.label === "Sale" && activeSales.length > 0 && <ChevronDown className="w-3 h-3 opacity-60" />}
                      <span
                        className={`absolute bottom-0 left-1/2 -translate-x-1/2 h-0.5 bg-primary transition-all duration-300
                          ${isActive ? "w-6 opacity-100" : "w-0 opacity-0 group-hover:w-4 group-hover:opacity-100"}
                        `}
                      />
                    </Link>

                    {/* Bikes Mega Dropdown */}
                    {hasDropdown && activeDropdown === link.label && link.label === "Bikes" && (
                      <AnimatePresence>
                        <motion.div
                          initial={{ opacity: 0, y: 10 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: 10 }}
                          transition={{ duration: 0.2 }}
                          className="absolute top-full left-0 mt-0 z-50 min-w-max pt-2"
                          onMouseEnter={keepDropdownOpen}
                          onMouseLeave={closeDropdown}
                        >
                          <div className="bg-white border border-[#E5E5E5] rounded-xl shadow-2xl p-1 inline-flex min-h-[220px]">
                            {/* Category list */}
                            <div className="w-56 border-r border-[#E5E5E5] p-3 max-h-[460px] overflow-y-auto no-scrollbar">
                              <p className="text-[10px] font-heading font-semibold uppercase tracking-[0.2em] text-primary mb-2 px-3">Bikes</p>
                              {bikeDropdownCategories.map((cat) => (
                                <div
                                  key={cat.key}
                                  onMouseEnter={() => openSub(cat.key, "category")}
                                  onMouseLeave={() => closeSub("category")}
                                >
                                  <Link
                                    to={cat.href}
                                    onClick={() => setActiveDropdown(null)}
                                    className={`flex items-center justify-between px-3 py-2 rounded-lg text-xs font-heading font-medium uppercase tracking-wider transition-all duration-150
                                      ${hoveredCategory === cat.key
                                        ? "bg-[#F2F2F2] text-primary font-bold"
                                        : "text-[#111111] hover:bg-[#F5F5F5]"
                                      }
                                    `}
                                  >
                                    {cat.label}
                                    <ChevronRight className="w-3.5 h-3.5 opacity-80" />
                                  </Link>
                                </div>
                              ))}
                            </div>

                            {/* Bikes sub-panel */}
                            <div className="w-64 p-4 max-h-[460px] overflow-y-auto no-scrollbar">
                              <AnimatePresence mode="wait">
                                {hoveredCategory ? (
                                  <motion.div
                                    key={hoveredCategory}
                                    initial={{ opacity: 0, x: 5 }}
                                    animate={{ opacity: 1, x: 0 }}
                                    exit={{ opacity: 0, x: 5 }}
                                    transition={{ duration: 0.15 }}
                                    onMouseEnter={keepSubOpen}
                                    onMouseLeave={() => closeSub("category")}
                                  >
                                    <p className="text-[10px] font-heading font-semibold uppercase tracking-[0.2em] text-primary mb-3">
                                      {bikeDropdownCategories.find((c) => c.key === hoveredCategory)?.label}
                                    </p>
                                    <div className="flex flex-col gap-1">
                                      {getBikesForCategory(hoveredCategory).length > 0 ? (
                                        getBikesForCategory(hoveredCategory)
                                          .slice(0, 6)
                                          .map((bike) => (
                                            <Link
                                              key={bike.id}
                                              to={`/product/${bike.id}`}
                                              onClick={() => setActiveDropdown(null)}
                                              className="flex items-center gap-3 p-2 rounded-lg hover:bg-[#F5F5F5] transition-all duration-150 group/bike"
                                            >
                                              <div className="flex flex-col min-w-0">
                                                <span className="text-xs font-heading font-semibold text-[#111111] truncate">{bike.name}</span>
                                                <span className="text-[10px] text-[#888888] font-heading uppercase tracking-wider">{bike.brand}</span>
                                              </div>
                                            </Link>
                                          ))
                                      ) : (
                                        <p className="text-[10px] text-[#888888] font-heading uppercase tracking-widest leading-relaxed p-2">Explore our collection online or at the store</p>
                                      )}
                                    </div>
                                  </motion.div>
                                ) : (
                                  <div className="h-full flex items-center justify-center text-center">
                                    <p className="text-[10px] text-[#888888] font-heading uppercase tracking-widest leading-relaxed">Hover a category<br/>to see bikes</p>
                                  </div>
                                )}
                              </AnimatePresence>
                            </div>
                          </div>
                        </motion.div>
                      </AnimatePresence>
                    )}

                    {/* Components Mega Dropdown */}
                    {hasDropdown && activeDropdown === link.label && link.label === "Components" && (
                      <AnimatePresence>
                        <motion.div
                          initial={{ opacity: 0, y: 10 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: 10 }}
                          transition={{ duration: 0.2 }}
                          className="absolute top-full left-0 mt-0 z-50 min-w-max pt-2"
                          onMouseEnter={keepDropdownOpen}
                          onMouseLeave={closeDropdown}
                        >
                          <div className="bg-white border border-[#E5E5E5] rounded-xl shadow-2xl p-1 inline-flex min-h-[220px]">
                            {/* Category list */}
                            <div className="w-56 border-r border-[#E5E5E5] p-3 max-h-[460px] overflow-y-auto no-scrollbar">
                              <p className="text-[10px] font-heading font-semibold uppercase tracking-[0.2em] text-primary mb-2 px-3">Components</p>
                              {componentCategories.map((cat) => (
                                <div
                                  key={cat.name}
                                  onMouseEnter={() => openSub(cat.name, "category")}
                                  onMouseLeave={() => closeSub("category")}
                                >
                                  <Link
                                    to={cat.href}
                                    onClick={() => setActiveDropdown(null)}
                                    className={`flex items-center justify-between px-3 py-2 rounded-lg text-xs font-heading font-medium uppercase tracking-wider transition-all duration-150
                                      ${hoveredCategory === cat.name
                                        ? "bg-[#F2F2F2] text-primary font-bold"
                                        : "text-[#111111] hover:bg-[#F5F5F5]"
                                      }
                                    `}
                                  >
                                    {cat.name}
                                    <ChevronRight className="w-3.5 h-3.5 opacity-80" />
                                  </Link>
                                </div>
                              ))}
                            </div>

                            {/* Subcategories & Brands sub-panel */}
                            <div className="w-80 p-4 max-h-[460px] overflow-y-auto no-scrollbar">
                              <AnimatePresence mode="wait">
                                {hoveredCategory ? (
                                  <motion.div
                                    key={hoveredCategory}
                                    initial={{ opacity: 0, x: 5 }}
                                    animate={{ opacity: 1, x: 0 }}
                                    exit={{ opacity: 0, x: 5 }}
                                    transition={{ duration: 0.15 }}
                                    onMouseEnter={keepSubOpen}
                                    onMouseLeave={() => closeSub("category")}
                                    className="space-y-4"
                                  >
                                    {/* Subcategories */}
                                    {componentCategories.find(c => c.name === hoveredCategory)?.subcategories && (
                                      <div>
                                        <p className="text-[9px] font-heading font-bold text-primary/70 uppercase tracking-widest mb-1.5">Types & Subcategories</p>
                                        <div className="grid grid-cols-2 gap-1">
                                          {componentCategories.find(c => c.name === hoveredCategory)?.subcategories?.map((subcat) => (
                                            <Link
                                              key={subcat.name}
                                              to={subcat.href}
                                              onClick={() => setActiveDropdown(null)}
                                              className="px-2 py-1.5 rounded-md text-[11px] font-heading font-semibold text-[#111111] hover:text-primary hover:bg-[#F5F5F5] transition-all uppercase tracking-wider"
                                            >
                                              {subcat.name}
                                            </Link>
                                          ))}
                                        </div>
                                      </div>
                                    )}

                                    {/* Brands */}
                                    {componentBrands[hoveredCategory] && (
                                      <div>
                                        <p className="text-[9px] font-heading font-bold text-primary/70 uppercase tracking-widest mb-1.5">Top Brands</p>
                                        <div className="grid grid-cols-2 gap-1">
                                          {componentBrands[hoveredCategory].map((brand) => (
                                            <Link
                                              key={brand}
                                              to={`/components?category=${componentCategories.find(c => c.name === hoveredCategory)?.href.split('category=')[1] || hoveredCategory}&brand=${encodeURIComponent(brand)}`}
                                              onClick={() => setActiveDropdown(null)}
                                              className="px-2 py-1.5 rounded-lg text-[10px] font-heading font-semibold text-muted-foreground hover:text-primary hover:bg-[#F5F5F5] transition-all duration-150 uppercase tracking-wider"
                                            >
                                              {brand}
                                            </Link>
                                          ))}
                                        </div>
                                      </div>
                                    )}
                                  </motion.div>
                                ) : (
                                  <div className="h-full min-h-[160px] flex items-center justify-center text-center">
                                    <p className="text-[10px] text-[#888888] font-heading uppercase tracking-widest leading-relaxed">Hover a component<br/>to view options</p>
                                  </div>
                                )}
                              </AnimatePresence>
                            </div>
                          </div>
                        </motion.div>
                      </AnimatePresence>
                    )}

                    {/* Apparels Mega Dropdown */}
                    {hasDropdown && activeDropdown === link.label && link.label === "Apparels" && (
                      <AnimatePresence>
                        <motion.div
                          initial={{ opacity: 0, y: 10 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: 10 }}
                          transition={{ duration: 0.2 }}
                          className="absolute top-full left-0 mt-0 z-50 min-w-max pt-2"
                          onMouseEnter={keepDropdownOpen}
                          onMouseLeave={closeDropdown}
                        >
                          <div className="bg-white border border-[#E5E5E5] rounded-xl shadow-2xl p-1 inline-flex min-h-[220px]">
                            {/* Category list */}
                            <div className="w-56 border-r border-[#E5E5E5] p-3 max-h-[460px] overflow-y-auto no-scrollbar">
                              <p className="text-[10px] font-heading font-semibold uppercase tracking-[0.2em] text-primary mb-2 px-3">Apparels</p>
                              {apparelCategories.map((cat) => (
                                <div
                                  key={cat.name}
                                  onMouseEnter={() => openSub(cat.name, "category")}
                                  onMouseLeave={() => closeSub("category")}
                                >
                                  <Link
                                    to={cat.href}
                                    onClick={() => setActiveDropdown(null)}
                                    className={`flex items-center justify-between px-3 py-2 rounded-lg text-xs font-heading font-medium uppercase tracking-wider transition-all duration-150
                                      ${hoveredCategory === cat.name
                                        ? "bg-[#F2F2F2] text-primary font-bold"
                                        : "text-[#111111] hover:bg-[#F5F5F5]"
                                      }
                                    `}
                                  >
                                    {cat.name}
                                    <ChevronRight className="w-3.5 h-3.5 opacity-80" />
                                  </Link>
                                </div>
                              ))}
                            </div>

                            {/* Brands sub-panel */}
                            <div className="w-64 p-4 max-h-[460px] overflow-y-auto no-scrollbar">
                              <AnimatePresence mode="wait">
                                {hoveredCategory ? (
                                  <motion.div
                                    key={hoveredCategory}
                                    initial={{ opacity: 0, x: 5 }}
                                    animate={{ opacity: 1, x: 0 }}
                                    exit={{ opacity: 0, x: 5 }}
                                    transition={{ duration: 0.15 }}
                                    onMouseEnter={keepSubOpen}
                                    onMouseLeave={() => closeSub("category")}
                                  >
                                    <p className="text-[10px] font-heading font-semibold uppercase tracking-[0.2em] text-primary mb-3">
                                      Brands for {hoveredCategory}
                                    </p>
                                    <div className="grid grid-cols-2 gap-1">
                                      {(apparelBrands[hoveredCategory as keyof typeof apparelBrands] || []).map((brand) => (
                                        <Link
                                          key={brand}
                                          to={`/apparels?category=${apparelCategories.find(c => c.name === hoveredCategory)?.href.split('category=')[1] || hoveredCategory}&brand=${encodeURIComponent(brand)}`}
                                          onClick={() => setActiveDropdown(null)}
                                          className="p-2 rounded-lg text-[11px] font-heading font-semibold text-[#111111] hover:bg-[#F5F5F5] transition-all duration-150 uppercase tracking-wider"
                                        >
                                          {brand}
                                        </Link>
                                      ))}
                                    </div>
                                  </motion.div>
                                ) : (
                                  <div className="h-full min-h-[160px] flex items-center justify-center text-center">
                                    <p className="text-[10px] text-[#888888] font-heading uppercase tracking-widest leading-relaxed">Hover an apparel type<br/>to see brands</p>
                                  </div>
                                )}
                              </AnimatePresence>
                            </div>
                          </div>
                        </motion.div>
                      </AnimatePresence>
                    )}

                    {/* Accessories Mega Dropdown */}
                    {hasDropdown && activeDropdown === link.label && link.label === "Accessories" && (
                      <AnimatePresence>
                        <motion.div
                          initial={{ opacity: 0, y: 10 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: 10 }}
                          transition={{ duration: 0.2 }}
                          className="absolute top-full left-0 mt-0 z-50 min-w-max pt-2"
                          onMouseEnter={keepDropdownOpen}
                          onMouseLeave={closeDropdown}
                        >
                          <div className="bg-white border border-[#E5E5E5] rounded-xl shadow-2xl p-1 inline-flex min-h-[220px]">
                            {/* Category list */}
                            <div className="w-56 border-r border-[#E5E5E5] p-3 max-h-[460px] overflow-y-auto no-scrollbar">
                              <p className="text-[10px] font-heading font-semibold uppercase tracking-[0.2em] text-primary mb-2 px-3">Accessories</p>
                              {accessoryCategories.map((cat) => (
                                <div
                                  key={cat.name}
                                  onMouseEnter={() => openSub(cat.name, "category")}
                                  onMouseLeave={() => closeSub("category")}
                                >
                                  <Link
                                    to={cat.href}
                                    onClick={() => setActiveDropdown(null)}
                                    className={`flex items-center justify-between px-3 py-2 rounded-lg text-xs font-heading font-medium uppercase tracking-wider transition-all duration-150
                                      ${hoveredCategory === cat.name
                                        ? "bg-[#F2F2F2] text-primary font-bold"
                                        : "text-[#111111] hover:bg-[#F5F5F5]"
                                      }
                                    `}
                                  >
                                    {cat.name}
                                    <ChevronRight className="w-3.5 h-3.5 opacity-80" />
                                  </Link>
                                </div>
                              ))}
                            </div>

                            {/* Subcategories & Brands sub-panel */}
                            <div className="w-72 p-4 max-h-[460px] overflow-y-auto no-scrollbar">
                              <AnimatePresence mode="wait">
                                {hoveredCategory ? (
                                  <motion.div
                                    key={hoveredCategory}
                                    initial={{ opacity: 0, x: 5 }}
                                    animate={{ opacity: 1, x: 0 }}
                                    exit={{ opacity: 0, x: 5 }}
                                    transition={{ duration: 0.15 }}
                                    onMouseEnter={keepSubOpen}
                                    onMouseLeave={() => closeSub("category")}
                                    className="space-y-4"
                                  >
                                    {/* Subcategories */}
                                    {accessoryCategories.find(c => c.name === hoveredCategory)?.subcategories && (
                                      <div>
                                        <p className="text-[9px] font-heading font-bold text-primary/60 uppercase tracking-widest mb-1.5">Types</p>
                                        <div className="grid grid-cols-2 gap-1">
                                          {accessoryCategories.find(c => c.name === hoveredCategory)?.subcategories?.map((subcat) => (
                                            <Link
                                              key={subcat.name}
                                              to={subcat.href}
                                              onClick={() => setActiveDropdown(null)}
                                              className="px-2 py-1 text-[11px] font-heading font-semibold text-[#111111] hover:text-primary transition-colors uppercase tracking-wider"
                                            >
                                              {subcat.name}
                                            </Link>
                                          ))}
                                        </div>
                                      </div>
                                    )}

                                    {/* Brands */}
                                    <div>
                                      <p className="text-[9px] font-heading font-bold text-primary/60 uppercase tracking-widest mb-1.5">Brands</p>
                                      <div className="grid grid-cols-2 gap-1">
                                        {(accessoryBrands[hoveredCategory as keyof typeof accessoryBrands] || []).slice(0, 8).map((brand) => (
                                          <Link
                                            key={brand}
                                            to={`/accessories?category=${accessoryCategories.find(c => c.name === hoveredCategory)?.href.split('category=')[1] || hoveredCategory}&brand=${encodeURIComponent(brand)}`}
                                            onClick={() => setActiveDropdown(null)}
                                            className="px-2 py-1.5 rounded-lg text-[10px] font-heading font-semibold text-muted-foreground hover:text-primary hover:bg-[#F5F5F5] transition-all duration-150 uppercase tracking-wider"
                                          >
                                            {brand}
                                          </Link>
                                        ))}
                                      </div>
                                    </div>
                                  </motion.div>
                                ) : (
                                  <div className="h-full min-h-[160px] flex items-center justify-center text-center">
                                    <p className="text-[10px] text-[#888888] font-heading uppercase tracking-widest leading-relaxed">Hover an accessory<br/>to view details</p>
                                  </div>
                                )}
                              </AnimatePresence>
                            </div>
                          </div>
                        </motion.div>
                      </AnimatePresence>
                    )}

                    {/* Sale Dropdown */}
                    {hasDropdown && activeDropdown === link.label && link.label === "Sale" && (
                      <AnimatePresence>
                        <motion.div
                          initial={{ opacity: 0, y: 10 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: 10 }}
                          transition={{ duration: 0.2 }}
                          className="absolute top-full left-0 mt-0 z-50 min-w-max pt-2"
                          onMouseEnter={keepDropdownOpen}
                          onMouseLeave={closeDropdown}
                        >
                          <div className="bg-white border border-[#E5E5E5] rounded-xl shadow-2xl p-1 inline-flex min-h-[220px]">
                            {/* Sale Categories List */}
                            <div className="w-56 border-r border-[#E5E5E5] p-3 max-h-[460px] overflow-y-auto no-scrollbar">
                              <p className="text-[10px] font-heading font-semibold uppercase tracking-[0.2em] text-[#00A8DC] mb-2 px-3 flex items-center gap-1.5">
                                <Tag className="w-3 h-3" /> Sale Categories
                              </p>
                              {saleSubcategories.map((cat) => (
                                <Link
                                  key={cat.key}
                                  to={cat.href}
                                  onClick={() => setActiveDropdown(null)}
                                  className="flex items-center justify-between px-3 py-2 rounded-lg text-xs font-heading font-medium uppercase tracking-wider text-[#111111] hover:bg-sky-50 hover:text-[#00A8DC] transition-all duration-150 group"
                                >
                                  <span>{cat.label}</span>
                                  {cat.badge ? (
                                    <span className="text-[8px] px-1.5 py-0.5 rounded bg-sky-100 text-[#00A8DC] font-bold leading-none">
                                      {cat.badge}
                                    </span>
                                  ) : (
                                    <ChevronRight className="w-3.5 h-3.5 opacity-60 group-hover:opacity-100 group-hover:translate-x-0.5 transition-all" />
                                  )}
                                </Link>
                              ))}
                            </div>

                            {/* Active Sales / Promo Panel */}
                            <div className="w-72 p-4 flex flex-col justify-between max-h-[460px] overflow-y-auto no-scrollbar">
                              <div>
                                <p className="text-[10px] font-heading font-semibold uppercase tracking-[0.2em] text-[#00A8DC] mb-2.5">
                                  Current Promotions
                                </p>
                                {activeSales.length > 0 ? (
                                  <div className="flex flex-col gap-2.5">
                                    {activeSales.slice(0, 2).map((sale) => (
                                      <Link
                                        key={sale.id}
                                        to="/sales"
                                        onClick={() => setActiveDropdown(null)}
                                        className="flex items-center gap-3 p-2 rounded-lg bg-sky-50/50 hover:bg-sky-50 border border-sky-100 transition-all duration-150 group"
                                      >
                                        {sale.banner_image ? (
                                          <img
                                            src={sale.banner_image}
                                            alt={sale.title}
                                            loading="lazy"
                                            decoding="async"
                                            className="w-14 h-10 object-cover rounded-md border border-sky-100 shrink-0"
                                          />
                                        ) : (
                                          <div className="w-14 h-10 bg-gradient-to-br from-[#111111] to-[#000000] rounded-md shrink-0 flex items-center justify-center">
                                            <Tag className="w-4 h-4 text-white" />
                                          </div>
                                        )}
                                        <div className="flex-1 min-w-0">
                                          <p className="text-xs font-heading font-bold text-[#111111] truncate">{sale.title}</p>
                                          {sale.discount_percentage && (
                                            <span className="text-[10px] font-heading font-bold text-[#00A8DC] uppercase tracking-wider">
                                              {sale.discount_percentage}% OFF
                                            </span>
                                          )}
                                        </div>
                                      </Link>
                                    ))}
                                  </div>
                                ) : (
                                  <div className="p-3 bg-sky-50/60 rounded-lg border border-sky-100">
                                    <p className="text-xs font-heading font-bold text-[#111111] mb-1">Seasonal Clearance Live</p>
                                    <p className="text-[10px] text-[#666666] font-body">Save up to 40% on certified bikes, components, open box gear, and demo models.</p>
                                  </div>
                                )}
                              </div>

                              <Link
                                to="/sales"
                                onClick={() => setActiveDropdown(null)}
                                className="mt-3 w-full flex items-center justify-center gap-2 bg-[#111111] hover:bg-[#000000] text-white font-heading font-bold uppercase tracking-[0.1em] text-[11px] px-4 py-2.5 rounded-lg transition-colors shadow-sm"
                              >
                                View All Sale Deals
                              </Link>
                            </div>
                          </div>
                        </motion.div>
                      </AnimatePresence>
                    )}

                    {/* About Dropdown */}
                    {hasDropdown && activeDropdown === link.label && link.label === "About" && (
                      <AnimatePresence>
                        <motion.div
                          initial={{ opacity: 0, y: 10 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: 10 }}
                          transition={{ duration: 0.2 }}
                          className="absolute top-full left-0 mt-0 z-50 min-w-max pt-2"
                          onMouseEnter={keepDropdownOpen}
                          onMouseLeave={closeDropdown}
                        >
                          <div className="bg-white border border-[#E5E5E5] rounded-xl shadow-2xl p-2 w-72">
                            <p className="text-[10px] font-heading font-semibold uppercase tracking-[0.2em] text-primary mb-2 px-3 pt-2">
                              About Us
                            </p>
                            <div className="flex flex-col gap-1">
                              {aboutDropdownItems.map((item) => {
                                const ItemIcon = item.icon;
                                return (
                                  <Link
                                    key={item.label}
                                    to={item.href}
                                    onClick={() => handleAboutLinkClick(item.href)}
                                    className="flex items-start gap-3 p-2.5 rounded-lg hover:bg-[#F5F5F5] transition-all duration-150 group"
                                  >
                                    <div className="p-2 rounded-md bg-[#F2F2F2] text-primary group-hover:bg-primary group-hover:text-white transition-colors shrink-0">
                                      <ItemIcon className="w-4 h-4" />
                                    </div>
                                    <div className="flex flex-col min-w-0">
                                      <span className="text-xs font-heading font-bold text-[#111111] group-hover:text-primary transition-colors">
                                        {item.label}
                                      </span>
                                      <span className="text-[10px] text-[#777777] font-body line-clamp-1">
                                        {item.description}
                                      </span>
                                    </div>
                                  </Link>
                                );
                              })}
                            </div>
                          </div>
                        </motion.div>
                      </AnimatePresence>
                    )}
                  </div>
                );
              })}
            </nav>

            {/* Right icons */}
            <div className={`flex items-center justify-end gap-0 sm:gap-2 ${searchOpen ? "min-w-0 flex-1 sm:flex-none" : "shrink-0"}`}>
              {searchOpen ? (
                <form 
                  onSubmit={(e) => {
                    e.preventDefault();
                    const formData = new FormData(e.currentTarget);
                    const q = formData.get("q") as string;
                    if (q.trim()) {
                      navigate(`/shop?q=${encodeURIComponent(q.trim())}`);
                      setSearchOpen(false);
                    }
                  }}
                  className="flex min-w-0 flex-1 items-center gap-2 bg-slate-100/90 rounded-full pl-3 pr-2 py-1 border border-slate-200/80 focus-within:ring-2 focus-within:ring-primary/20 transition-all sm:flex-none"
                >
                  <input
                    type="text"
                    name="q"
                    placeholder="Search..."
                    autoFocus
                    className="bg-transparent border-none outline-none text-xs text-slate-800 min-w-0 w-full sm:w-48 font-body placeholder:text-slate-400"
                  />
                  <button type="submit" className="text-slate-500 hover:text-primary p-1">
                    <Search className="w-4 h-4" />
                  </button>
                  <button 
                    type="button" 
                    onClick={() => setSearchOpen(false)}
                    className="text-slate-400 hover:text-red-500 p-1 border-l border-slate-200"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </form>
              ) : (
                <button
                  onClick={() => setSearchOpen(true)}
                  className="p-2 text-[#111111] hover:text-primary transition-colors duration-200"
                >
                  <Search className="w-5 h-5" />
                </button>
              )}
              
              {user ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button className="p-2 text-[#111111] hover:text-primary transition-colors duration-200">
                      <UserIcon className="w-5 h-5" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-48 bg-white border border-[#E5E5E5] shadow-xl">
                    <DropdownMenuItem onClick={() => navigate("/dashboard")} className="text-black cursor-pointer font-heading font-semibold text-xs uppercase tracking-wider p-3 focus:bg-[#F5F5F5]">
                      Dashboard
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={async () => { await signOut(); navigate("/"); }} className="cursor-pointer font-heading font-semibold text-xs uppercase tracking-wider p-3 text-destructive focus:text-destructive focus:bg-destructive/5">
                      Sign Out
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : (
                <button
                  onClick={() => navigate("/auth")}
                  className="p-2 text-[#111111] hover:text-primary transition-colors duration-200"
                >
                  <UserIcon className="w-5 h-5" />
                </button>
              )}

              <button
                onClick={() => setIsOpen(true)}
                className="p-2 text-[#111111] hover:text-primary transition-colors duration-200 relative"
              >
                <ShoppingCart className="w-5 h-5" />
                {totalItems > 0 && (
                  <span className="absolute top-1 right-1 w-4 h-4 bg-primary text-white text-[9px] font-bold rounded-full flex items-center justify-center shadow-sm">
                    {totalItems}
                  </span>
                )}
              </button>
              
              <button
                className="xl:hidden p-2 text-[#111111]"
                onClick={() => setMobileOpen(!mobileOpen)}
              >
                {mobileOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Fullscreen mobile menu */}
      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            initial={{ opacity: 0, x: "100%" }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: "100%" }}
            transition={{ type: "spring", damping: 25, stiffness: 200 }}
            className="fixed inset-0 z-[60] bg-white flex flex-col"
          >
            <div className="flex items-center justify-between h-16 px-4 border-b border-border">
              <img src={logo} alt="Pro-Bikers" className="h-8" />
              <button onClick={() => setMobileOpen(false)}>
                <X className="w-6 h-6 text-[#111111]" />
              </button>
            </div>
            
            <nav className="flex-1 flex flex-col py-8 px-6 overflow-y-auto">
              {navLinks.map((link, i) => {
                const hasDropdown = link.label === "Sale" || link.label === "Bikes" || link.label === "Components" || link.label === "Apparels" || link.label === "Accessories" || link.label === "About";
                const isExpanded = !!mobileExpanded[link.label];
                
                return (
                  <div key={link.label} className="border-b border-[#F5F5F5] py-2">
                    {hasDropdown ? (
                      <div>
                        <button
                          onClick={() => toggleMobileExpanded(link.label)}
                          className={`site-nav-link w-full flex items-center justify-between py-2 text-lg font-heading font-bold uppercase tracking-widest ${link.label === "Sale" ? "text-[#00A8DC]" : "text-[#111111]"}`}
                        >
                          <span className="flex items-center gap-2">
                            {link.label}
                            {link.label === "Sale" && (
                              <span className="bg-[#111111] text-white text-[9px] px-1.5 py-0.5 rounded-full font-bold uppercase">
                                Sale
                              </span>
                            )}
                          </span>
                          <ChevronDown className={`w-5 h-5 transition-transform duration-200 ${isExpanded ? "rotate-180" : ""}`} />
                        </button>
                        <AnimatePresence>
                          {isExpanded && (
                            <motion.div
                              initial={{ opacity: 0, height: 0 }}
                              animate={{ opacity: 1, height: "auto" }}
                              exit={{ opacity: 0, height: 0 }}
                              className="pl-4 pb-2 flex flex-col gap-2 overflow-hidden"
                            >
                              {link.label === "Sale" &&
                                saleSubcategories.map((sub) => (
                                  <Link
                                    key={sub.key}
                                    to={sub.href}
                                    onClick={() => setMobileOpen(false)}
                                    className="py-1 text-sm font-heading font-semibold text-muted-foreground hover:text-[#00A8DC] uppercase tracking-wider flex items-center justify-between pr-4"
                                  >
                                    <span>{sub.label}</span>
                                    {sub.badge && (
                                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-sky-100 text-[#00A8DC] font-bold">
                                        {sub.badge}
                                      </span>
                                    )}
                                  </Link>
                                ))
                              }
                              {link.label === "Bikes" &&
                                bikeDropdownCategories.map((sub) => (
                                  <Link
                                    key={sub.label}
                                    to={sub.href}
                                    onClick={() => setMobileOpen(false)}
                                    className="py-1 text-sm font-heading font-semibold text-muted-foreground hover:text-primary uppercase tracking-wider"
                                  >
                                    {sub.label}
                                  </Link>
                                ))
                              }
                              {link.label === "Components" &&
                                componentCategories.map((sub) => (
                                  <div key={sub.name} className="py-1">
                                    <Link
                                      to={sub.href}
                                      onClick={() => setMobileOpen(false)}
                                      className="text-sm font-heading font-bold text-muted-foreground hover:text-primary uppercase tracking-wider block"
                                    >
                                      {sub.name}
                                    </Link>
                                    {sub.subcategories && (
                                      <div className="pl-3 mt-1 flex flex-col gap-1 border-l border-primary/10">
                                        {sub.subcategories.map((subcat) => (
                                          <Link
                                            key={subcat.name}
                                            to={subcat.href}
                                            onClick={() => setMobileOpen(false)}
                                            className="text-xs font-heading font-semibold text-muted-foreground/80 hover:text-primary uppercase tracking-wider"
                                          >
                                            {subcat.name}
                                          </Link>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                ))
                              }
                              {link.label === "Apparels" &&
                                apparelCategories.map((sub) => (
                                  <Link
                                    key={sub.name}
                                    to={sub.href}
                                    onClick={() => setMobileOpen(false)}
                                    className="py-1 text-sm font-heading font-semibold text-muted-foreground hover:text-primary uppercase tracking-wider"
                                  >
                                    {sub.name}
                                  </Link>
                                ))
                              }
                              {link.label === "Accessories" &&
                                accessoryCategories.map((sub) => (
                                  <div key={sub.name} className="py-1">
                                    <Link
                                      to={sub.href}
                                      onClick={() => setMobileOpen(false)}
                                      className="text-sm font-heading font-bold text-muted-foreground hover:text-primary uppercase tracking-wider block"
                                    >
                                      {sub.name}
                                    </Link>
                                    {sub.subcategories && (
                                      <div className="pl-3 mt-1 flex flex-col gap-1 border-l border-primary/10">
                                        {sub.subcategories.map((subcat) => (
                                          <Link
                                            key={subcat.name}
                                            to={subcat.href}
                                            onClick={() => setMobileOpen(false)}
                                            className="text-xs font-heading font-semibold text-muted-foreground/80 hover:text-primary uppercase tracking-wider"
                                          >
                                            {subcat.name}
                                          </Link>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                ))
                              }
                              {link.label === "About" &&
                                aboutDropdownItems.map((sub) => (
                                  <Link
                                    key={sub.label}
                                    to={sub.href}
                                    onClick={() => handleAboutLinkClick(sub.href)}
                                    className="py-1 text-sm font-heading font-semibold text-muted-foreground hover:text-primary uppercase tracking-wider block"
                                  >
                                    {sub.label}
                                  </Link>
                                ))
                              }
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    ) : (
                      <Link
                        to={link.href}
                        onClick={() => setMobileOpen(false)}
                        className="site-nav-link block py-2 text-lg font-heading font-bold uppercase tracking-widest text-[#111111]"
                      >
                        {link.label}
                      </Link>
                    )}
                  </div>
                );
              })}
              
              <div className="mt-auto pt-10 grid grid-cols-2 gap-4">
                <a href="tel:+919876543210" className="flex flex-col items-center justify-center p-4 bg-[#F5F5F5] rounded-xl text-center">
                  <Phone className="w-5 h-5 mb-2 text-primary" />
                  <span className="text-[10px] font-heading font-bold uppercase tracking-wider text-[#111111]">Call Us</span>
                </a>
                <a href="https://wa.me/919876543210" target="_blank" rel="noopener noreferrer" className="flex flex-col items-center justify-center p-4 bg-[#F2F2F2] rounded-xl text-center">
                  <MessageCircle className="w-5 h-5 mb-2 text-primary" />
                  <span className="text-[10px] font-heading font-bold uppercase tracking-wider text-[#111111]">WhatsApp</span>
                </a>
              </div>
            </nav>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
};

export default Header;
