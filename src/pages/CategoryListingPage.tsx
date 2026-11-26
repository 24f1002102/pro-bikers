import { ProductCard } from "@/components/ProductCard";
import { DbProductCard } from "@/components/DbProductCard";
import Footer from "@/components/Footer";
import Header from "@/components/Header";
import { Button } from "@/components/ui/button";
import { products, Product } from "@/data/products";
import { supabase, DbProduct } from "@/lib/supabase";
import { dedupeBrands, brandMatches, catalogPriceCeiling } from "@/lib/catalogFilters";
import { useCart } from "@/contexts/CartContext";
import { motion, AnimatePresence } from "framer-motion";
import { Slider } from "@/components/ui/slider";
import {
  Filter,
  Search,
  ArrowRight,
  X,
  HelpCircle,
  Plus,
  Minus,
  Check,
} from "lucide-react";
import { useState, useMemo, useEffect, useRef } from "react";
import { useSearchParams } from "react-router-dom";

interface CategoryListingPageProps {
  type: "apparel" | "accessory" | "component";
  title: string;
  description: string;
}

// Price slider's ceiling before the catalogue has loaded (or if it's ever empty). Once products are in,
// the real ceiling is derived from the catalogue's own highest price — see `maxCatalogPrice` below. Same
// fix as Shop.tsx's C9 (docs/testing/e2e-repair-p03.md): a hardcoded cap silently hides anything priced
// above it from the default listing, every search and every filter on this page too.
const DEFAULT_PRICE_CEILING = 500000;

const CategoryListingPage = ({ type, title, description }: CategoryListingPageProps) => {
  const { addItem } = useCart();
  const [searchParams] = useSearchParams();

  const [searchQuery, setSearchQuery] = useState("");
  // Draft filter state (configured in sidebar)
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [selectedSubType, setSelectedSubType] = useState<string | null>(null);
  const [selectedBrand, setSelectedBrand] = useState<string[]>([]);
  const [selectedAvailability, setSelectedAvailability] = useState<string[]>([]);
  const [priceRange, setPriceRange] = useState<[number, number]>([0, DEFAULT_PRICE_CEILING]);
  const [selectedSizes, setSelectedSizes] = useState<string[]>([]);
  const [selectedGenders, setSelectedGenders] = useState<string[]>([]);

  // Applied filter state (applied on user action via Apply Filters)
  const [appliedCategory, setAppliedCategory] = useState("all");
  const [appliedBrand, setAppliedBrand] = useState<string[]>([]);
  const [appliedAvailability, setAppliedAvailability] = useState<string[]>([]);
  const [appliedPriceRange, setAppliedPriceRange] = useState<[number, number]>([0, DEFAULT_PRICE_CEILING]);
  const [appliedSizes, setAppliedSizes] = useState<string[]>([]);
  const [appliedGenders, setAppliedGenders] = useState<string[]>([]);

  const [sortBy, setSortBy] = useState("featured");
  const [showFilters, setShowFilters] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [dbProducts, setDbProducts] = useState<DbProduct[]>([]);
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({
    category: true,
    availability: true,
    price: true,
    brand: true,
    size: true,
    gender: true,
  });

  const toggleSection = (section: string) => {
    setExpandedSections((prev) => ({ ...prev, [section]: !prev[section] }));
  };

  const toggleAvailability = (avail: string) => {
    setSelectedAvailability((prev) =>
      prev.includes(avail) ? prev.filter((a) => a !== avail) : [...prev, avail]
    );
  };

  const toggleSize = (size: string) => {
    setSelectedSizes((prev) =>
      prev.includes(size) ? prev.filter((s) => s !== size) : [...prev, size]
    );
  };

  const toggleGender = (gender: string) => {
    setSelectedGenders((prev) =>
      prev.includes(gender) ? prev.filter((g) => g !== gender) : [...prev, gender]
    );
  };

  const renderSidebarFilters = () => {
    return (
      <div className="space-y-6">
        {/* Filter Title & Quick Reset */}
        <div className="flex items-center justify-between pb-4 border-b border-gray-100">
          <div className="flex items-center gap-2">
            <Filter className="w-4 h-4 text-[#111111]" />
            <span className="font-heading font-black text-xs uppercase tracking-widest text-[#111111]">
              Filters
            </span>
          </div>
          <button
            type="button"
            onClick={clearFilters}
            className="text-[11px] font-heading font-bold text-gray-400 hover:text-red-500 uppercase tracking-wider transition-colors cursor-pointer"
          >
            Reset All
          </button>
        </div>
        {/* Category */}
        <div className="border-b border-gray-100 pb-5">
          <button 
            type="button"
            onClick={() => toggleSection("category")}
            className="flex items-center justify-between w-full text-left font-heading font-black text-xs uppercase tracking-widest text-[#111111]"
          >
            <span>Category</span>
            <div className="w-5 h-5 rounded-full border border-gray-200 flex items-center justify-center text-gray-500 transition-colors hover:border-gray-400">
              {expandedSections.category ? <Minus className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
            </div>
          </button>
          {expandedSections.category && (
            <div className="mt-4 space-y-2.5">
              <div 
                onClick={() => setSelectedCategory("all")}
                className="flex items-center gap-3 cursor-pointer group py-1"
              >
                <div className={`w-4 h-4 rounded-full border flex items-center justify-center transition-all ${
                  selectedCategory === "all"
                    ? "bg-[#111111] border-[#111111] text-white" 
                    : "border-gray-300 group-hover:border-gray-400"
                }`}>
                  {selectedCategory === "all" && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                </div>
                <span className={`text-[13px] transition-colors ${
                  selectedCategory === "all" ? "text-[#111111] font-bold" : "text-[#555555] group-hover:text-[#111111]"
                }`}>
                  All {title}
                </span>
              </div>
              {availableCategories.map((cat) => {
                const active = selectedCategory === cat;
                return (
                  <div 
                    key={cat} 
                    onClick={() => handleSubcategoryClick(cat)}
                    className="flex items-center gap-3 cursor-pointer group py-1"
                  >
                    <div className={`w-4 h-4 rounded-full border flex items-center justify-center transition-all ${
                      active 
                        ? "bg-[#111111] border-[#111111] text-white" 
                        : "border-gray-300 group-hover:border-gray-400"
                    }`}>
                      {active && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                    </div>
                    <span className={`text-[13px] transition-colors ${
                      active ? "text-[#111111] font-bold" : "text-[#555555] group-hover:text-[#111111]"
                    } capitalize`}>
                      {cat.replace(/-/g, " ")}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Size (Only for Apparels) */}
        {type === "apparel" && (
          <div className="border-b border-gray-100 pb-5">
            <button 
              type="button"
              onClick={() => toggleSection("size")}
              className="flex items-center justify-between w-full text-left font-heading font-black text-xs uppercase tracking-widest text-[#111111]"
            >
              <span>Size</span>
              <div className="w-5 h-5 rounded-full border border-gray-200 flex items-center justify-center text-gray-500 transition-colors hover:border-gray-400">
                {expandedSections.size ? <Minus className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
              </div>
            </button>
            {expandedSections.size && (
              <div className="mt-4 grid grid-cols-2 gap-y-3 gap-x-4">
                {["XXS", "XS", "S", "M", "L", "XL", "XXL"].map((size) => {
                  const checked = selectedSizes.includes(size);
                  return (
                    <div 
                      key={size} 
                      onClick={() => toggleSize(size)}
                      className="flex items-center gap-2.5 cursor-pointer group py-0.5"
                    >
                      <div className={`w-4 h-4 rounded border flex items-center justify-center transition-all ${
                        checked 
                          ? "bg-[#111111] border-[#111111] text-white" 
                          : "border-gray-300 group-hover:border-gray-400"
                      }`}>
                        {checked && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                      </div>
                      <span className={`text-[13px] transition-colors ${
                        checked ? "text-[#111111] font-bold" : "text-[#555555] group-hover:text-[#111111]"
                      }`}>
                        {size}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Gender (Only for Apparels) */}
        {type === "apparel" && (
          <div className="border-b border-gray-100 pb-5">
            <button 
              type="button"
              onClick={() => toggleSection("gender")}
              className="flex items-center justify-between w-full text-left font-heading font-black text-xs uppercase tracking-widest text-[#111111]"
            >
              <span>Gender</span>
              <div className="w-5 h-5 rounded-full border border-gray-200 flex items-center justify-center text-gray-500 transition-colors hover:border-gray-400">
                {expandedSections.gender ? <Minus className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
              </div>
            </button>
            {expandedSections.gender && (
              <div className="mt-4 space-y-2.5">
                {[
                  { label: "Male", value: "male" },
                  { label: "Female", value: "female" },
                  { label: "Unisex", value: "unisex" },
                ].map((g) => {
                  const checked = selectedGenders.includes(g.value);
                  return (
                    <div 
                      key={g.value} 
                      onClick={() => toggleGender(g.value)}
                      className="flex items-center gap-3 cursor-pointer group py-1"
                    >
                      <div className={`w-4 h-4 rounded border flex items-center justify-center transition-all ${
                        checked 
                          ? "bg-[#111111] border-[#111111] text-white" 
                          : "border-gray-300 group-hover:border-gray-400"
                      }`}>
                        {checked && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                      </div>
                      <span className={`text-[13px] transition-colors ${
                        checked ? "text-[#111111] font-bold" : "text-[#555555] group-hover:text-[#111111]"
                      }`}>
                        {g.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Availability */}
        <div className="border-b border-gray-100 pb-5">
          <button 
            type="button"
            onClick={() => toggleSection("availability")}
            className="flex items-center justify-between w-full text-left font-heading font-black text-xs uppercase tracking-widest text-[#111111]"
          >
            <span>Availability</span>
            <div className="w-5 h-5 rounded-full border border-gray-200 flex items-center justify-center text-gray-500 transition-colors hover:border-gray-400">
              {expandedSections.availability ? <Minus className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
            </div>
          </button>
          {expandedSections.availability && (
            <div className="mt-4 space-y-2.5">
              {[
                { label: "In Stock", value: "in_stock" },
                { label: "Out of Stock", value: "out_of_stock" },
              ].map((opt) => {
                const checked = selectedAvailability.includes(opt.value);
                return (
                  <div 
                    key={opt.value} 
                    onClick={() => toggleAvailability(opt.value)}
                    className="flex items-center gap-3 cursor-pointer group py-1"
                  >
                    <div className={`w-4 h-4 rounded border flex items-center justify-center transition-all ${
                      checked 
                        ? "bg-[#111111] border-[#111111] text-white" 
                        : "border-gray-300 group-hover:border-gray-400"
                    }`}>
                      {checked && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                    </div>
                    <span className={`text-[13px] transition-colors ${
                      checked ? "text-[#111111] font-bold" : "text-[#555555] group-hover:text-[#111111]"
                    }`}>
                      {opt.label}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Price Range */}
        <div className="border-b border-gray-100 pb-5">
          <button 
            type="button"
            onClick={() => toggleSection("price")}
            className="flex items-center justify-between w-full text-left font-heading font-black text-xs uppercase tracking-widest text-[#111111]"
          >
            <span>Price Range</span>
            <div className="w-5 h-5 rounded-full border border-gray-200 flex items-center justify-center text-gray-500 transition-colors hover:border-gray-400">
              {expandedSections.price ? <Minus className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
            </div>
          </button>
          {expandedSections.price && (
            <div className="mt-4 px-1">
              <Slider
                min={0}
                max={maxCatalogPrice}
                step={1000}
                value={priceRange}
                onValueChange={(val) => { hasUserMovedPriceRef.current = true; setPriceRange(val as [number, number]); }}
                className="my-5"
              />
              <div className="flex items-center justify-between text-[11px] text-[#555] font-semibold mt-2">
                <span>Rs. {new Intl.NumberFormat('en-IN').format(priceRange[0])}</span>
                <span>Rs. {new Intl.NumberFormat('en-IN').format(priceRange[1])}</span>
              </div>
            </div>
          )}
        </div>

        {/* Brand */}
        <div className="border-b border-gray-100 pb-5">
          <button 
            type="button"
            onClick={() => toggleSection("brand")}
            className="flex items-center justify-between w-full text-left font-heading font-black text-xs uppercase tracking-widest text-[#111111]"
          >
            <span>Brand</span>
            <div className="w-5 h-5 rounded-full border border-[#EAECEF] flex items-center justify-center text-gray-500 transition-colors hover:border-gray-400">
              {expandedSections.brand ? <Minus className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
            </div>
          </button>
          {expandedSections.brand && (
            <div className="mt-4 space-y-2.5 max-h-48 overflow-y-auto pr-1 no-scrollbar">
              {availableBrands.map((brand) => {
                const checked = selectedBrand.includes(brand);
                return (
                  <div 
                    key={brand} 
                    onClick={() => toggleBrand(brand)}
                    className="flex items-center gap-3 cursor-pointer group py-1"
                  >
                    <div className={`w-4 h-4 rounded border flex items-center justify-center transition-all ${
                      checked 
                        ? "bg-[#111111] border-[#111111] text-white" 
                        : "border-gray-300 group-hover:border-gray-400"
                    }`}>
                      {checked && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                    </div>
                    <span className={`text-[13px] transition-colors ${
                      checked ? "text-[#111111] font-bold" : "text-[#555555] group-hover:text-[#111111]"
                    }`}>
                      {brand}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Apply and Reset Filter Action Buttons */}
        <div className="pt-4 border-t border-gray-100 space-y-2.5">
          <Button
            type="button"
            onClick={applyFilters}
            className="w-full bg-[#111111] hover:bg-primary text-white font-heading font-extrabold text-xs uppercase tracking-wider py-3.5 rounded-xl shadow-md transition-all cursor-pointer"
          >
            Apply Filters
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={clearFilters}
            className="w-full border-gray-200 text-gray-700 hover:text-black hover:bg-gray-50 font-heading font-bold text-xs uppercase tracking-wider py-3 rounded-xl transition-all cursor-pointer"
          >
            Reset Filters
          </Button>
        </div>
      </div>
    );
  };

  useEffect(() => {
    let isCurrent = true;
    setIsLoading(true);
    supabase
      .from("db_products")
      .select("*")
      .eq("is_active", true)
      .eq("type", type)
      .order("created_at", { ascending: false })
      .then(({ data }) => {
        if (!isCurrent) return;
        setDbProducts(data || []);
        setIsLoading(false);
      });
    return () => {
      isCurrent = false;
    };
  }, [type]);

  // Get all products of this type
  const typeProducts = useMemo(
    () => products.filter((p) => p.type === type),
    [type]
  );

  // Price slider ceiling, derived from the catalogue's own highest price (same C9 fix as Shop.tsx) instead
  // of a hardcoded ₹5,00,000, so nothing on this category page is ever silently unreachable because it
  // costs more than that. Falls back to DEFAULT_PRICE_CEILING before the catalogue has loaded, or if every
  // price happens to be below it.
  const maxCatalogPrice = useMemo(() => {
    const prices = [...typeProducts, ...dbProducts].map((p) => p.price || 0);
    return catalogPriceCeiling(prices, DEFAULT_PRICE_CEILING, 1000);
  }, [typeProducts, dbProducts]);

  // Only auto-track the computed ceiling until the shopper actually moves the slider themselves.
  const hasUserMovedPriceRef = useRef(false);
  useEffect(() => {
    if (!hasUserMovedPriceRef.current) {
      setPriceRange([0, maxCatalogPrice]);
      setAppliedPriceRange([0, maxCatalogPrice]);
    }
  }, [maxCatalogPrice]);

  // Derive available categories from products
  const availableCategories = useMemo(() => {
    // For apparels: predefined list + any dynamic
    if (type === "apparel") {
      const predefined = [
        "jerseys",
        "shorts",
        "bib-shorts",
        "gloves",
        "socks",
        "eyewear",
        "jackets-rainwear",
        "triathlon",
        "arm-covers",
        "leg-covers",
        "shoes",
        "shoe-covers",
      ];
      const catSet = new Set<string>(predefined);
      typeProducts.forEach((p) => catSet.add(p.category));
      dbProducts.forEach((p) => catSet.add(p.category));
      return Array.from(catSet);
    }
    // For components: predefined list + any dynamic
    if (type === "component") {
      const predefined = [
        "groupsets",
        "drivetrain",
        "brakes",
        "wheels",
        "tyres-tubes",
        "pedals",
        "saddles",
        "handlebars",
        "stems",
        "seat-posts",
        "chains",
        "cockpit",
        "cassettes",
        "bottom-brackets",
        "small-parts",
        "shimano",
        "sram",
      ];
      const catSet = new Set<string>(predefined);
      typeProducts.forEach((p) => catSet.add(p.category));
      dbProducts.forEach((p) => catSet.add(p.category));
      return Array.from(catSet);
    }
    // For accessories: predefined list + any dynamic
    const predefined = [
      "helmets",
      "lights",
      "pumps",
      "locks",
      "tools",
      "bike-care",
      "bike-storage",
      "bags",
      "hydration",
      "car-racks",
      "training-tech",
      "indoor-training",
    ];
    const catSet = new Set<string>(predefined);
    typeProducts.forEach((p) => catSet.add(p.category));
    dbProducts.forEach((p) => catSet.add(p.category));
    return Array.from(catSet);
  }, [type, typeProducts, dbProducts]);

  // Derive available brands from products. C08 fix (docs/testing/e2e-repair-p03.md): brand spellings that
  // only differ by case or surrounding whitespace (e.g. "Token" and "TOKEN") used to appear as separate
  // options; `dedupeBrands` groups them and keeps the spelling used most often.
  const availableBrands = useMemo(() => {
    const raw = [...typeProducts.map((p) => p.brand), ...dbProducts.map((p) => p.brand)];
    return dedupeBrands(raw);
  }, [typeProducts, dbProducts]);

  // Sync from URL search params
  useEffect(() => {
    const catParam = searchParams.get("category");
    const brandParam = searchParams.get("brand");
    const subTypeParam = searchParams.get("type");

    const isMainHeaderClick = !catParam && !brandParam && !subTypeParam;

    if (isMainHeaderClick) {
      setSearchQuery("");
      setSortBy("featured");
      hasUserMovedPriceRef.current = false;
      setPriceRange([0, maxCatalogPrice]);
      setAppliedPriceRange([0, maxCatalogPrice]);
    }

    if (catParam) {
      setSelectedCategory(catParam);
      setAppliedCategory(catParam);
    } else {
      setSelectedCategory("all");
      setAppliedCategory("all");
    }

    if (subTypeParam) {
      setSelectedSubType(subTypeParam);
    } else {
      setSelectedSubType(null);
    }

    if (brandParam) {
      setSelectedBrand([brandParam]);
      setAppliedBrand([brandParam]);
    } else {
      setSelectedBrand([]);
      setAppliedBrand([]);
    }
  }, [searchParams]);

  const filteredItems = useMemo(() => {
    const matchesCategory = (pCategory: string) => {
      const pCat = pCategory ? pCategory.toLowerCase().trim() : "";
      const selCat = appliedCategory ? appliedCategory.toLowerCase().trim() : "all";
      const subType = selectedSubType ? selectedSubType.toLowerCase().trim() : null;

      if (selCat === "all") return true;

      // 1. Helmets
      if (selCat === "helmets") {
        if (subType) {
          if (subType === "road") return pCat === "road-helmets" || pCat.includes("road");
          if (subType === "mtb") return pCat === "mtb-helmets" || pCat.includes("mtb");
          if (subType === "aero") return pCat === "aero-helmets" || pCat.includes("aero");
          if (subType === "kids") return pCat === "kids-helmets" || pCat.includes("kids");
          return pCat.includes("helmets");
        }
        return pCat.includes("helmets");
      }

      // 2. Handlebars & Grips
      if (selCat === "handlebars" || selCat === "handlebars-grips") {
        if (subType) {
          if (subType === "bar-tape") return pCat.includes("bar-tape") || pCat.includes("tape");
          if (subType === "grips") return pCat.includes("grips");
        }
        return pCat.includes("handlebar") || pCat === "bar-tape" || pCat === "grips";
      }

      // 3. Record Your Training / Training Tech
      if (selCat === "training-tech") {
        if (subType) {
          if (subType === "mounts") return pCat.includes("mounts");
          if (subType === "hrm") return pCat.includes("hrm") || pCat.includes("heart rate");
          if (subType === "computers") return pCat.includes("computer") || pCat.includes("gps");
          if (subType === "power") return pCat.includes("power");
        }
        return pCat === "training-tech" || pCat.includes("computer") || pCat.includes("sensor") || pCat.includes("mount") || pCat.includes("hrm");
      }

      if (subType) {
        if (pCat.includes(subType) || subType.includes(pCat)) return true;
      }

      // 4. Default case-insensitive & hyphen-tolerant match
      return pCat === selCat || 
             pCat.replace(/[^a-z0-9]/g, "") === selCat.replace(/[^a-z0-9]/g, "") ||
             pCat.includes(selCat) || 
             selCat.includes(pCat);
    };

    const filter = (p: Product | DbProduct) => {
      const matchesSearch = p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
                            p.brand.toLowerCase().includes(searchQuery.toLowerCase());
      if (!matchesSearch) return false;

      if (!matchesCategory(p.category)) return false;

      const matchesBrand = brandMatches(appliedBrand, p.brand);
      if (!matchesBrand) return false;

      // Size match
      if (type === "apparel" && appliedSizes.length > 0) {
        if (!p.size) return false;
        const itemSizes = p.size.split("/").map((s: string) => s.trim().toLowerCase());
        const hasMatchingSize = appliedSizes.some((selectedSize) =>
          itemSizes.includes(selectedSize.toLowerCase())
        );
        if (!hasMatchingSize) return false;
      }

      // Gender match
      if (type === "apparel" && appliedGenders.length > 0) {
        const nameLower = p.name.toLowerCase();
        const descLower = (p.description || "").toLowerCase();
        
        const hasMaleKeywords = /\b(men|mens|men's|male|man|gentlemen)\b/.test(nameLower) || /\b(men|mens|men's|male|man|gentlemen)\b/.test(descLower);
        const hasFemaleKeywords = /\b(women|womens|women's|female|woman|lady|ladies)\b/.test(nameLower) || /\b(women|womens|women's|female|woman|lady|ladies)\b/.test(descLower);
        
        let itemGender = "unisex";
        if (nameLower.includes("unisex") || descLower.includes("unisex")) {
          itemGender = "unisex";
        } else if (hasMaleKeywords && !hasFemaleKeywords) {
          itemGender = "male";
        } else if (hasFemaleKeywords && !hasMaleKeywords) {
          itemGender = "female";
        } else {
          itemGender = "unisex";
        }

        if (!appliedGenders.includes(itemGender)) return false;
      }

      // Price match
      if (p.price < appliedPriceRange[0] || p.price > appliedPriceRange[1]) return false;

      // Availability match
      if (appliedAvailability.length > 0) {
        let isOutOfStock = false;
        if ('stock_status' in p) {
          const st = (p.stock_status || "").toLowerCase();
          if (st.includes("out of stock") || p.stock_quantity === 0) {
            isOutOfStock = true;
          }
        } else if ('stockStatus' in p) {
          const st = (p.stockStatus || "").toLowerCase();
          if (st.includes("out of stock")) {
            isOutOfStock = true;
          }
        }
        
        const matchesInStock = appliedAvailability.includes("in_stock") && !isOutOfStock;
        const matchesOutOfStock = appliedAvailability.includes("out_of_stock") && isOutOfStock;

        if (!matchesInStock && !matchesOutOfStock) return false;
      }

      return true;
    };

    const staticFiltered = typeProducts.filter(filter);
    const dbFiltered = dbProducts.filter(filter);
    const combined: (Product | DbProduct)[] = [...staticFiltered, ...dbFiltered];

    switch (sortBy) {
      case "price-low": combined.sort((a, b) => a.price - b.price); break;
      case "price-high": combined.sort((a, b) => b.price - a.price); break;
      case "best-selling": combined.sort((a, b) => (('reviews' in b ? b.reviews : 0) || 0) - (('reviews' in a ? a.reviews : 0) || 0)); break;
      case "newest": combined.sort((a, b) => (typeof b.id === 'number' ? b.id : 0) - (typeof a.id === 'number' ? a.id : 0)); break;
      default: break;
    }

    return combined;
  }, [type, typeProducts, dbProducts, searchQuery, appliedCategory, selectedSubType, appliedBrand, appliedSizes, appliedGenders, appliedAvailability, appliedPriceRange, sortBy]);

  const toggleBrand = (brand: string) => {
    setSelectedBrand((prev) =>
      prev.includes(brand) ? prev.filter((b) => b !== brand) : [...prev, brand]
    );
  };

  const applyFilters = () => {
    setAppliedCategory(selectedCategory);
    setAppliedBrand(selectedBrand);
    setAppliedSizes(selectedSizes);
    setAppliedGenders(selectedGenders);
    setAppliedAvailability(selectedAvailability);
    setAppliedPriceRange(priceRange);
    setShowFilters(false);
  };

  const clearFilters = () => {
    hasUserMovedPriceRef.current = false;
    setSelectedCategory("all");
    setSelectedBrand([]);
    setSelectedSizes([]);
    setSelectedGenders([]);
    setSelectedAvailability([]);
    setPriceRange([0, maxCatalogPrice]);
    setSearchQuery("");

    setAppliedCategory("all");
    setAppliedBrand([]);
    setAppliedSizes([]);
    setAppliedGenders([]);
    setAppliedAvailability([]);
    setAppliedPriceRange([0, maxCatalogPrice]);
    setShowFilters(false);
  };

  const handleSubcategoryClick = (categoryKey: string, isDirectApply = false) => {
    setSelectedCategory(categoryKey);
    if (isDirectApply) {
      setAppliedCategory(categoryKey);
    }
    const element = document.getElementById("shop-listings");
    if (element) {
      const offset = 140;
      const bodyRect = document.body.getBoundingClientRect().top;
      const elementRect = element.getBoundingClientRect().top;
      const elementPosition = elementRect - bodyRect;
      const offsetPosition = elementPosition - offset;

      window.scrollTo({
        top: offsetPosition,
        behavior: "smooth",
      });
    }
  };

  return (
    <div className="min-h-screen bg-[#FBFDFF]">
      <Header />

      {/* Hero Section */}
      <section className="pt-28 pb-10 bg-white">
        <div className="container mx-auto px-4 md:px-6">
          <motion.div
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
            className="text-center max-w-2xl mx-auto"
          >
            <h1 className="text-[clamp(1.375rem,7.5vw,1.875rem)] md:text-4xl font-heading font-black text-[#111111] uppercase tracking-tight mb-3">
              {title}
            </h1>
            <p className="text-[14px] text-[#666666] font-body leading-relaxed">
              {description}
            </p>
          </motion.div>
        </div>
      </section>

      {/* Category Quick Links */}
      <div className="bg-white">
        <div className="container mx-auto px-4 md:px-6">
          <div className="flex items-center gap-4 py-4 overflow-x-auto no-scrollbar">
            {/* Filter Toggle Button */}
            <button
              onClick={() => setShowFilters(true)}
              className="flex items-center gap-2 px-5 py-2.5 rounded-full border border-primary text-primary hover:bg-primary hover:text-white font-heading font-black text-[11px] uppercase tracking-widest transition-all duration-300 shadow-sm flex-shrink-0 lg:hidden"
            >
              <Filter className="w-3.5 h-3.5" />
              Filter Options
            </button>

            <div className="h-6 w-px bg-[#E5E5E5] flex-shrink-0 lg:hidden" />

            {/* Category Buttons */}
            <div className="flex items-center justify-start md:justify-center gap-4 flex-1">
              <button
                onClick={() => {
                  setSelectedCategory("all");
                  setAppliedCategory("all");
                }}
                className={`whitespace-nowrap flex-shrink-0 px-6 py-2.5 rounded-full font-heading font-bold text-[11px] uppercase tracking-widest transition-all duration-300 border ${
                  appliedCategory === "all"
                    ? "bg-primary border-primary text-white shadow-lg"
                    : "bg-white border-[#E5E5E5] text-[#111111] hover:border-primary hover:text-primary"
                }`}
              >
                All {title}
              </button>
              {availableCategories.map((cat) => (
                <button
                  key={cat}
                  onClick={() => handleSubcategoryClick(cat, true)}
                  className={`whitespace-nowrap flex-shrink-0 px-6 py-2.5 rounded-full font-heading font-bold text-[11px] uppercase tracking-widest transition-all duration-300 border ${
                    appliedCategory === cat
                      ? "bg-primary border-primary text-white shadow-lg"
                      : "bg-white border-[#E5E5E5] text-[#111111] hover:border-primary hover:text-primary"
                  }`}
                >
                  {cat.replace(/-/g, " ")}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Product Grid */}
      <div id="shop-listings" className="container mx-auto px-4 md:px-6 pt-8 pb-16">
        <div className="flex flex-col lg:flex-row gap-8">
          {/* Desktop Sidebar */}
          <aside className="hidden lg:block w-64 xl:w-72 flex-shrink-0">
            <div className="bg-white border border-[#EAECEF] rounded-2xl p-6 shadow-sm sticky top-28">
              {renderSidebarFilters()}
            </div>
          </aside>

          {/* Main Product Area */}
          <div className="flex-1">
            <main className="w-full">
              {/* Results Info */}
              <div className="flex items-center justify-between mb-8">
                <p className="text-[13px] text-[#666666]">
                  Showing{" "}
                  <span className="font-bold text-[#111111]">
                    {filteredItems.length}
                  </span>{" "}
                  items
                  {appliedCategory !== "all" && (
                    <span>
                      {" "}
                      in{" "}
                      <span className="text-primary font-bold uppercase tracking-wider">
                        {appliedCategory.replace(/-/g, " ")}
                      </span>
                    </span>
                  )}
                </p>

                {(appliedCategory !== "all" ||
                  appliedBrand.length > 0 ||
                  appliedAvailability.length > 0 ||
                  appliedSizes.length > 0 ||
                  appliedGenders.length > 0 ||
                  appliedPriceRange[0] > 0 ||
                  appliedPriceRange[1] < maxCatalogPrice ||
                  searchQuery !== "") && (
                  <button
                    onClick={clearFilters}
                    className="text-[11px] font-heading font-black text-[#111111] uppercase tracking-[0.15em] flex items-center gap-1 hover:text-primary transition-colors cursor-pointer"
                  >
                    Clear All <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Grid */}
              <AnimatePresence mode="wait">
                {isLoading ? (
                  <motion.div
                    key="skeleton"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-6"
                  >
                    {[...Array(6)].map((_, i) => (
                      <div
                        key={i}
                        className="bg-white p-4 h-auto flex flex-col items-center select-none py-2"
                      >
                        <div className="w-full aspect-square bg-[#f5f5f5] rounded-xl animate-pulse mb-4" />
                        <div className="h-5 w-3/4 bg-[#F9FBFF] rounded animate-pulse mb-2.5" />
                        <div className="h-4 w-1/2 bg-[#F9FBFF] rounded animate-pulse mb-3" />
                        <div className="h-4 w-1/3 bg-[#F9FBFF] rounded animate-pulse mb-2.5" />
                        <div className="h-3.5 w-1/2 bg-[#F9FBFF] rounded animate-pulse" />
                      </div>
                    ))}
                  </motion.div>
                ) : filteredItems.length > 0 ? (
                  <motion.div
                    key="grid"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-6"
                  >
                   {filteredItems.map((item, index) =>
                    'stock_status' in item ? (
                      <DbProductCard
                        key={`db-${(item as DbProduct).id}`}
                        product={item as DbProduct}
                        index={index}
                        layout="left"
                      />
                    ) : (
                      <ProductCard
                        key={`prod-${item.id}`}
                        product={item as Product}
                        index={index}
                        layout="left"
                        onAddItem={addItem}
                      />
                    )
                  )}
                </motion.div>
              ) : (
                <motion.div
                  key="empty"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="flex flex-col items-center justify-center py-24 text-center"
                >
                  <div className="w-20 h-20 bg-[#F5F5F5] rounded-full flex items-center justify-center mb-6">
                    <Search className="w-8 h-8 text-primary" />
                  </div>
                  <h3 className="text-2xl font-heading font-black text-[#111111] uppercase tracking-tight mb-2">
                    No Products Found
                  </h3>
                  <p className="text-[#666666] mb-8 max-w-sm">
                    No products found in this category. Try adjusting your
                    filters or browse all {title.toLowerCase()}.
                  </p>
                  <Button
                    onClick={clearFilters}
                    className="bg-primary hover:bg-primary/90 text-white rounded-full font-heading font-bold uppercase tracking-wider px-8"
                  >
                    Reset All Filters
                  </Button>
                </motion.div>
              )}
            </AnimatePresence>
          </main>
        </div>
      </div>
    </div>

      {/* Filter Drawer */}
      <AnimatePresence>
        {showFilters && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowFilters(false)}
              className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100]"
            />
            <motion.div
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ type: "spring", damping: 25, stiffness: 200 }}
              className="fixed top-0 right-0 bottom-0 w-full max-w-[320px] bg-white z-[101] shadow-2xl flex flex-col"
            >
              <div className="p-6 border-b border-[#E5E5E5] flex items-center justify-between">
                <h3 className="font-heading font-black text-[#111111] text-[16px] uppercase tracking-widest">
                  Filters
                </h3>
                <button onClick={() => setShowFilters(false)}>
                  <X className="w-6 h-6 text-[#111111]" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-6 space-y-10 custom-scrollbar">
                {renderSidebarFilters()}

                {/* Need Advice */}
                <div className="p-6 bg-primary/5 rounded-2xl border border-primary/10">
                  <HelpCircle className="w-8 h-8 text-primary mb-3" />
                  <h4 className="font-heading font-bold text-[#111111] text-[13px] mb-2">
                    Need advice?
                  </h4>
                  <p className="text-[12px] text-[#666666] leading-relaxed mb-4">
                    Our experts can help you choose the right{" "}
                    {type === "apparel" ? "apparel" : "accessories"} for your
                    riding style.
                  </p>
                  <a
                    href="/contact"
                    className="text-primary font-bold uppercase tracking-widest text-[11px] flex items-center gap-1 hover:underline"
                  >
                    Contact Us <ArrowRight className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
              <div className="p-4 border-t border-[#E5E5E5] bg-[#F9FBFF] space-y-2">
                <Button
                  onClick={applyFilters}
                  className="w-full bg-[#111111] hover:bg-primary text-white font-heading font-extrabold text-xs uppercase tracking-wider h-12 rounded-xl shadow-md cursor-pointer"
                >
                  Apply Filters
                </Button>
                <Button
                  variant="outline"
                  onClick={clearFilters}
                  className="w-full border-gray-300 text-gray-700 hover:text-black font-heading font-bold text-xs uppercase tracking-wider h-10 rounded-xl cursor-pointer"
                >
                  Reset Filters
                </Button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      <Footer />
    </div>
  );
};

export default CategoryListingPage;
