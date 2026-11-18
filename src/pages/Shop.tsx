import { BikeCard } from "@/components/BikeCard";
import { ProductCard } from "@/components/ProductCard";
import { DbProductCard } from "@/components/DbProductCard";
import Footer from "@/components/Footer";
import Header from "@/components/Header";
import { Button } from "@/components/ui/button";
import {
  bikeCategories,
  bikes,
  Bike
} from "@/data/bikes";
import { products, Product } from "@/data/products";
import { supabase, DbProduct } from "@/lib/supabase";
import { computeSearchRelevance } from "@/lib/search";
import { getProductBrand } from "@/lib/utils";
import { useCart } from "@/contexts/CartContext";
import { motion, AnimatePresence } from "framer-motion";
import { 
  Filter, 
  Search, 
  ArrowRight, 
  Check, 
  HelpCircle,
  X,
  ChevronDown,
  LayoutGrid,
  List,
  Minus,
  Plus,
  ChevronLeft,
  ChevronRight
} from "lucide-react";
import { useState, useMemo, useEffect } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { Slider } from "@/components/ui/slider";
import sidebarBikerBanner from "@/assets/sidebar_biker_banner.png";

// Bike brands to show in the BIKES filter sidebar (only cycle/bike brands)
const BIKE_FILTER_BRANDS = [
  "Argon 18",
  "Bergamont",
  "Cannondale",
  "Cervelo",
  "Colnago",
  "Corratec",
  "Look",
  "Merida",
  "Pinarello",
  "Polygon",
  "Scott",
  "Specialized",
  "Surly",
  "Trek",
];

const sidebarCategories = [
  { label: "Road Bikes", key: "road" },
  { label: "Gravel Bikes", key: "gravel" },
  { label: "Mountain Bikes", key: "mtb" },
  { label: "Hybrid Bikes", key: "hybrid" },
  { label: "Triathlon / TT Bikes", key: "triathlon" },
  { label: "Track Bikes", key: "track" },
  { label: "E-Bikes", key: "ebikes" },
  { label: "Frame Sets", key: "framesets" },
  { label: "Electric Bikes", key: "electric" },
  { label: "Folding Bikes", key: "folding" },
  { label: "BMX Bikes", key: "bmx" },
  { label: "Single Speed Bikes", key: "single-speed" },
  { label: "Kids Bikes", key: "kids" },
  { label: "Junior Bikes", key: "junior" },
  { label: "Womens Bikes", key: "womens" }
];

const topCategories = [
  { key: "all", label: "All Bikes" },
  { key: "race-road", label: "Race Road" },
  { key: "endurance-road", label: "Endurance Road" },
  { key: "gravel", label: "Gravel & Adventure" },
  { key: "mtb", label: "MTB (XC & Trail)" },
  { key: "city-fitness", label: "City & Fitness" },
  { key: "hybrid", label: "Hybrid" },
  { key: "triathlon", label: "Triathlon / TT" },
  { key: "track", label: "Track Bikes" },
  { key: "ebikes", label: "E-Bikes" },
  { key: "framesets", label: "Frame Sets" },
  { key: "kids", label: "Kids Bikes" },
  { key: "pre-owned", label: "Pre-Owned Bikes" },
];

const Shop = () => {
  const { addItem } = useCart();
  const { category } = useParams<{ category?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const isSale = searchParams.get("sale") === "true";
  const brandParam = searchParams.get("brand");

  const [searchQuery, setSearchQuery] = useState("");
  // Draft filter state (configured in sidebar)
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [selectedBrand, setSelectedBrand] = useState<string[]>([]);
  const [selectedWheelSizes, setSelectedWheelSizes] = useState<string[]>([]);
  const [priceRange, setPriceRange] = useState<[number, number]>([0, 450000]);
  const [selectedColors, setSelectedColors] = useState<string[]>([]);
  const [selectedFrameMaterials, setSelectedFrameMaterials] = useState<string[]>([]);

  // Applied filter state (applied on user action via Apply Filters)
  const [appliedCategory, setAppliedCategory] = useState("all");
  const [appliedBrand, setAppliedBrand] = useState<string[]>([]);
  const [appliedWheelSizes, setAppliedWheelSizes] = useState<string[]>([]);
  const [appliedPriceRange, setAppliedPriceRange] = useState<[number, number]>([0, 450000]);
  const [appliedColors, setAppliedColors] = useState<string[]>([]);
  const [appliedFrameMaterials, setAppliedFrameMaterials] = useState<string[]>([]);

  const [sortBy, setSortBy] = useState("featured");
  const [showFilters, setShowFilters] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [dbProducts, setDbProducts] = useState<DbProduct[]>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");

  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({
    category: true,
    brand: false,
    wheelSize: true,
    price: true,
    color: true,
    frameMaterial: false,
  });

  useEffect(() => {
    supabase
      .from("db_products")
      .select("*")
      .eq("is_active", true)
      .order("created_at", { ascending: false })
      .then(({ data }) => setDbProducts(data || []));
  }, []);

  const allBrands = useMemo(() => {
    const brands = new Set<string>();
    bikes.forEach(b => brands.add(b.brand));
    products.forEach(p => brands.add(p.brand));
    dbProducts.forEach(p => brands.add(p.brand));
    return Array.from(brands).sort();
  }, [dbProducts]);

  // Sync parameters from URL
  useEffect(() => {
    const catParam = searchParams.get("category");
    const qParam = searchParams.get("q") || searchParams.get("search");
    const isMainHeaderClick = !category && !catParam && !brandParam && !isSale && !qParam;

    if (isMainHeaderClick) {
      setSearchQuery("");
      setPriceRange([0, 450000]);
      setAppliedPriceRange([0, 450000]);
      setSortBy("featured");
    }

    if (qParam) {
      setSearchQuery(qParam);
    }

    if (category) {
      setSelectedCategory(category);
      setAppliedCategory(category);
    } else {
      if (catParam) {
        setSelectedCategory(catParam);
        setAppliedCategory(catParam);
      } else {
        setSelectedCategory("all");
        setAppliedCategory("all");
      }
    }

    if (brandParam) {
      setSelectedBrand([brandParam]);
      setAppliedBrand([brandParam]);
    } else {
      setSelectedBrand([]);
      setAppliedBrand([]);
    }
    setCurrentPage(1);
  }, [category, searchParams, brandParam, isSale]);

  useEffect(() => {
    // Simulate loading for skeletons
    const timer = setTimeout(() => setIsLoading(false), 800);
    return () => clearTimeout(timer);
  }, []);

  const matchesSidebarCategory = (item: any) => {
    if (appliedCategory === "all") return true;

    if (appliedCategory === "triathlon") {
      const name = (item.name || "").toLowerCase();
      const tag = (item.tag || "").toLowerCase();
      const desc = (item.description || "").toLowerCase();
      const bikeType = (item.bikeType || "").toLowerCase();
      const pCat = (item.category || "").toLowerCase();
      return pCat === "triathlon" || tag.includes("triathlon") || name.includes("triathlon") || name.includes("plasma") || name.includes("tt") || name.includes("time trial") || bikeType.includes("triathlon") || bikeType.includes("time trial") || desc.includes("triathlon") || desc.includes("time trial");
    }
    if (appliedCategory === "track") {
      const name = (item.name || "").toLowerCase();
      const desc = (item.description || "").toLowerCase();
      const tag = (item.tag || "").toLowerCase();
      const bikeType = (item.bikeType || "").toLowerCase();
      const pCat = (item.category || "").toLowerCase();
      return pCat === "track" || tag.includes("track") || tag.includes("velodrome") || name.includes("track") || name.includes("pista") || bikeType.includes("track") || desc.includes("track") || desc.includes("velodrome") || desc.includes("fixed gear");
    }
    if (appliedCategory === "ebikes" || appliedCategory === "electric") {
      const name = (item.name || "").toLowerCase();
      const desc = (item.description || "").toLowerCase();
      const bikeType = (item.bikeType || "").toLowerCase();
      const pCat = (item.category || "").toLowerCase();
      return pCat === "ebikes" || pCat === "electric" || name.includes("electric") || name.includes("e-bike") || desc.includes("electric") || desc.includes("e-bike") || bikeType.includes("electric") || bikeType.includes("e-bike");
    }
    if (appliedCategory === "framesets") {
      const name = (item.name || "").toLowerCase();
      const desc = (item.description || "").toLowerCase();
      const tag = (item.tag || "").toLowerCase();
      const pCat = (item.category || "").toLowerCase();
      return pCat === "framesets" || pCat === "frameset" || tag.includes("frame") || name.includes("frame") || desc.includes("frameset") || desc.includes("frame set");
    }
    if (appliedCategory === "folding") {
      const name = item.name.toLowerCase();
      return name.includes("folding") || name.includes("fold");
    }
    if (appliedCategory === "bmx") {
      return item.name.toLowerCase().includes("bmx");
    }
    if (appliedCategory === "single-speed") {
      const name = item.name.toLowerCase();
      const gears = (item.gears || "").toLowerCase();
      return gears.includes("1 speed") || gears.includes("single speed") || name.includes("single speed") || name.includes("fixed gear");
    }
    if (appliedCategory === "junior") {
      const name = item.name.toLowerCase();
      return item.category === "kids" || item.size === "24" || name.includes("junior");
    }
    if (appliedCategory === "womens") {
      const name = item.name.toLowerCase();
      return name.includes("women") || name.includes("womens") || name.includes("liv") || name.includes("female");
    }
    
    const pCat = item.category ? item.category.toLowerCase() : "";
    return pCat === appliedCategory ||
      (appliedCategory === "road" && (pCat === "road" || pCat === "race-road" || pCat === "endurance-road" || pCat === "race road" || pCat === "endurance road")) ||
      (appliedCategory === "city-fitness" && (pCat === "hybrid" || pCat === "city & fitness" || pCat === "city fitness" || pCat === "city-fitness")) ||
      (appliedCategory === "hybrid" && (pCat === "hybrid" || pCat === "city-fitness")) ||
      (appliedCategory === "race-road" && (pCat === "road" || pCat === "race-road" || pCat === "race road")) ||
      (appliedCategory === "endurance-road" && (pCat === "road" || pCat === "endurance-road" || pCat === "endurance road")) ||
      (appliedCategory === "gravel" && (pCat === "gravel" || pCat === "road")) ||
      (appliedCategory === "mtb" && (pCat === "mtb" || pCat === "mountain")) ||
      (appliedCategory === "kids" && (item.size === "20" || item.size === "24" || item.name.toLowerCase().includes("kids") || item.name.toLowerCase().includes("junior") || pCat === "kids")) ||
      (appliedCategory === "pre-owned" && (item.tag === "Pre-Owned" || item.name.toLowerCase().includes("used") || item.name.toLowerCase().includes("pre-owned") || (item.description && item.description.toLowerCase().includes("used")) || pCat === "pre-owned")) ||
      (appliedCategory === "restoration" && (item.tag === "Restoration" || pCat === "restoration"));
  };

  const combinedItems = useMemo(() => {
    // If we have a search query, calculate relevance scores for all items
    const scoredItems = [...bikes, ...products, ...dbProducts].map(item => {
      // Default: if no search query, relevance is 1 and all match
      if (!searchQuery.trim()) {
        const isBike = (item as any).type === "bike" || !(item as any).type; // fallback for hardcoded bikes
        return {
          item,
          relevance: 1,
          isSearchMatch: isBike // if no search, only show bikes by default
        };
      }
      const rel = computeSearchRelevance(item, searchQuery);
      return {
        item,
        relevance: rel.score,
        isSearchMatch: rel.isMatch
      };
    });

    const filterItem = (scored: any) => {
      const { item, isSearchMatch } = scored;
      
      // 1. Search Match
      if (!isSearchMatch) return false;

      // 2. Category
      const matchesCategory = matchesSidebarCategory(item);

      // 3. Brand
      const matchesBrand = appliedBrand.length === 0 || appliedBrand.includes(getProductBrand(item));

      // 4. Price Slider
      const matchesPrice = item.price >= appliedPriceRange[0] && item.price <= appliedPriceRange[1];

      // 5. Wheel Size
      const matchesWheelSize = appliedWheelSizes.length === 0 || (() => {
        const cleanSize = (s: string) => s.replace(/"/g, "").trim();
        const cleanedItemSize = cleanSize(item.wheelSize || "");
        return appliedWheelSizes.some(selected => cleanSize(selected) === cleanedItemSize);
      })();

      // 6. Color
      const matchesColor = appliedColors.length === 0 || (() => {
        const itemColor = (item.color || "").toLowerCase();
        const itemName = (item.name || "").toLowerCase();
        return appliedColors.some(color => {
          const c = color.toLowerCase();
          if (c === "grey" || c === "gray") {
            return itemColor.includes("grey") || itemColor.includes("gray") || itemName.includes("grey") || itemName.includes("gray");
          }
          return itemColor.includes(c) || itemName.includes(c);
        });
      })();

      // 7. Frame Material
      const matchesFrameMaterial = appliedFrameMaterials.length === 0 || (() => {
        const itemMat = (item.frameMaterial || "").toLowerCase();
        return appliedFrameMaterials.some(mat => itemMat.includes(mat.toLowerCase()));
      })();

      // 8. Sale tag
      const isOnSale = item.originalPrice && item.originalPrice > item.price;
      const isDbOnSale = item.original_price && item.original_price > item.price;
      const matchesSale = !isSale || item.tag === "Sale" || item.tag === "Stock Clearance/Sale" || isOnSale || isDbOnSale;

      return matchesCategory && matchesBrand && matchesPrice && matchesWheelSize && matchesColor && matchesFrameMaterial && matchesSale;
    };

    const filtered = scoredItems.filter(filterItem);

    // Sorting
    // Default sorting when a search query is active should be "relevance" if sortBy is "featured"
    const actualSortBy = searchQuery.trim() && sortBy === "featured" ? "relevance" : sortBy;

    switch (actualSortBy) {
      case "relevance":
        filtered.sort((a, b) => b.relevance - a.relevance);
        break;
      case "price-low":
        filtered.sort((a, b) => a.item.price - b.item.price);
        break;
      case "price-high":
        filtered.sort((a, b) => b.item.price - a.item.price);
        break;
      case "best-selling":
        filtered.sort((a, b) => (('reviews' in b.item ? b.item.reviews : 0) || 0) - (('reviews' in a.item ? a.item.reviews : 0) || 0));
        break;
      case "newest":
        filtered.sort((a, b) => (typeof b.item.id === 'number' ? b.item.id : 0) - (typeof a.item.id === 'number' ? a.item.id : 0));
        break;
      default:
        break;
    }

    return filtered.map(f => f.item);
  }, [
    searchQuery,
    appliedCategory,
    appliedBrand,
    appliedPriceRange,
    appliedWheelSizes,
    appliedColors,
    appliedFrameMaterials,
    sortBy,
    isSale,
    dbProducts
  ]);

  const toggleBrand = (brand: string) => {
    setSelectedBrand(prev => 
      prev.includes(brand) ? prev.filter(b => b !== brand) : [...prev, brand]
    );
  };

  const toggleSection = (section: string) => {
    setExpandedSections((prev) => ({ ...prev, [section]: !prev[section] }));
  };

  const toggleWheelSize = (size: string) => {
    setSelectedWheelSizes((prev) =>
      prev.includes(size) ? prev.filter((s) => s !== size) : [...prev, size]
    );
  };

  const toggleColor = (color: string) => {
    setSelectedColors((prev) =>
      prev.includes(color) ? prev.filter((c) => c !== color) : [...prev, color]
    );
  };

  const toggleFrameMaterial = (mat: string) => {
    setSelectedFrameMaterials((prev) =>
      prev.includes(mat) ? prev.filter((m) => m !== mat) : [...prev, mat]
    );
  };

  const isSidebarCategoryActive = (key: string) => {
    if (key === "electric") return selectedCategory === "electric";
    if (key === "road") return selectedCategory === "race-road" || selectedCategory === "endurance-road";
    if (key === "hybrid") return selectedCategory === "hybrid" || selectedCategory === "city-fitness";
    if (key === "mtb") return selectedCategory === "mtb";
    if (key === "folding") return selectedCategory === "folding";
    if (key === "bmx") return selectedCategory === "bmx";
    if (key === "single-speed") return selectedCategory === "single-speed";
    if (key === "road-tt") return selectedCategory === "road-tt";
    if (key === "kids") return selectedCategory === "kids";
    if (key === "junior") return selectedCategory === "junior";
    if (key === "womens") return selectedCategory === "womens";
    return false;
  };

  const handleSidebarCategoryClick = (key: string) => {
    if (isSidebarCategoryActive(key)) {
      setSelectedCategory("all");
    } else {
      if (key === "road") setSelectedCategory("race-road");
      else if (key === "hybrid") setSelectedCategory("hybrid");
      else setSelectedCategory(key);
    }
  };

  const handleApplyFilters = () => {
    setAppliedCategory(selectedCategory);
    setAppliedBrand(selectedBrand);
    setAppliedWheelSizes(selectedWheelSizes);
    setAppliedPriceRange(priceRange);
    setAppliedColors(selectedColors);
    setAppliedFrameMaterials(selectedFrameMaterials);
    setCurrentPage(1);
    setShowFilters(false);
  };

  const handleResetFilters = () => {
    setSelectedCategory("all");
    setSelectedBrand([]);
    setSelectedWheelSizes([]);
    setPriceRange([0, 450000]);
    setSelectedColors([]);
    setSelectedFrameMaterials([]);

    setAppliedCategory("all");
    setAppliedBrand([]);
    setAppliedWheelSizes([]);
    setAppliedPriceRange([0, 450000]);
    setAppliedColors([]);
    setAppliedFrameMaterials([]);

    setSearchQuery("");
    setSearchParams({});
    setCurrentPage(1);
    setShowFilters(false);
  };

  const clearFilters = () => {
    handleResetFilters();
  };

  const clearSearch = () => {
    setSearchQuery("");
    const newParams = new URLSearchParams(searchParams);
    newParams.delete("q");
    newParams.delete("search");
    setSearchParams(newParams);
    setCurrentPage(1);
  };

  const getCategoryLabel = (key: string) => {
    const found = bikeCategories.find(c => c.key === key);
    if (found) return found.label;
    const sidebarFound = sidebarCategories.find(c => c.key === key);
    if (sidebarFound) return sidebarFound.label;
    return key;
  };

  // Pagination calculations
  const ITEMS_PER_PAGE = 9;
  const totalPages = Math.ceil(combinedItems.length / ITEMS_PER_PAGE);

  useEffect(() => {
    if (currentPage > totalPages && totalPages > 0) {
      setCurrentPage(1);
    }
  }, [combinedItems.length, totalPages, currentPage]);

  const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
  const paginatedItems = combinedItems.slice(startIndex, startIndex + ITEMS_PER_PAGE);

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
              {sidebarCategories.map((cat) => {
                const active = isSidebarCategoryActive(cat.key);
                return (
                  <div 
                    key={cat.key} 
                    onClick={() => handleSidebarCategoryClick(cat.key)}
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
                    }`}>
                      {cat.label}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Brand */}
        <div className="border-b border-gray-100 pb-5">
          <button 
            onClick={() => toggleSection("brand")}
            className="flex items-center justify-between w-full text-left font-heading font-black text-xs uppercase tracking-widest text-[#111111]"
          >
            <span>Brand</span>
            <div className="w-5 h-5 rounded-full border border-gray-200 flex items-center justify-center text-gray-500 transition-colors hover:border-gray-400">
              {expandedSections.brand ? <Minus className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
            </div>
          </button>
          {expandedSections.brand && (
            <div className="mt-4 space-y-2.5 max-h-48 overflow-y-auto pr-1 no-scrollbar">
              {BIKE_FILTER_BRANDS.map((brand) => {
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

        {/* Price */}
        <div className="border-b border-gray-100 pb-5">
          <button 
            onClick={() => toggleSection("price")}
            className="flex items-center justify-between w-full text-left font-heading font-black text-xs uppercase tracking-widest text-[#111111]"
          >
            <span>Price</span>
            <div className="w-5 h-5 rounded-full border border-gray-200 flex items-center justify-center text-gray-500 transition-colors hover:border-gray-400">
              {expandedSections.price ? <Minus className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
            </div>
          </button>
          {expandedSections.price && (
            <div className="mt-4 px-1">
              <Slider 
                min={0}
                max={450000}
                step={5000}
                value={priceRange}
                onValueChange={(val) => { setPriceRange(val as [number, number]); setCurrentPage(1); }}
                className="my-5"
              />
              <div className="flex items-center justify-between text-[11px] text-[#555] font-semibold mt-2">
                <span>Rs. {new Intl.NumberFormat('en-IN').format(priceRange[0])}</span>
                <span>Rs. {new Intl.NumberFormat('en-IN').format(priceRange[1])}</span>
              </div>
            </div>
          )}
        </div>

        {/* Color */}
        <div className="border-b border-gray-100 pb-5">
          <button 
            onClick={() => toggleSection("color")}
            className="flex items-center justify-between w-full text-left font-heading font-black text-xs uppercase tracking-widest text-[#111111]"
          >
            <span>Color</span>
            <div className="w-5 h-5 rounded-full border border-gray-200 flex items-center justify-center text-gray-500 transition-colors hover:border-gray-400">
              {expandedSections.color ? <Minus className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
            </div>
          </button>
          {expandedSections.color && (
            <div className="mt-4 space-y-3">
              {[
                { label: "Blue", value: "Blue", colorClass: "bg-blue-600" },
                { label: "Red", value: "Red", colorClass: "bg-red-500" },
                { label: "Orange", value: "Orange", colorClass: "bg-orange-500" },
                { label: "Dark Blue", value: "Dark Blue", colorClass: "bg-blue-900" },
                { label: "Green", value: "Green", colorClass: "bg-green-500" },
                { label: "Grey", value: "Grey", colorClass: "bg-gray-400" },
              ].map((col) => {
                const active = selectedColors.includes(col.value);
                return (
                  <div 
                    key={col.value} 
                    onClick={() => toggleColor(col.value)}
                    className="flex items-center gap-3 cursor-pointer group py-0.5"
                  >
                    <div className={`w-4 h-4 rounded-full ${col.colorClass} flex items-center justify-center shadow-inner relative`}>
                      {active && <div className="w-1.5 h-1.5 bg-white rounded-full" />}
                    </div>
                    <span className={`text-[13px] transition-colors ${
                      active ? "text-[#111111] font-bold" : "text-[#555555] group-hover:text-[#111111]"
                    }`}>
                      {col.label}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Frame Material */}
        <div className="border-b border-gray-100 pb-5">
          <button 
            onClick={() => toggleSection("frameMaterial")}
            className="flex items-center justify-between w-full text-left font-heading font-black text-xs uppercase tracking-widest text-[#111111]"
          >
            <span>Frame Material</span>
            <div className="w-5 h-5 rounded-full border border-gray-200 flex items-center justify-center text-gray-500 transition-colors hover:border-gray-400">
              {expandedSections.frameMaterial ? <Minus className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
            </div>
          </button>
          {expandedSections.frameMaterial && (
            <div className="mt-4 space-y-2.5">
              {["Carbon", "Aluminum", "Steel", "Titanium", "Carbon Fiber"].map((mat) => {
                const checked = selectedFrameMaterials.includes(mat);
                return (
                  <div 
                    key={mat} 
                    onClick={() => toggleFrameMaterial(mat)}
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
                      {mat}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Apply & Reset Action Buttons */}
        <div className="pt-4 border-t border-gray-100 space-y-2.5">
          <Button
            type="button"
            onClick={handleApplyFilters}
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

  return (
    <div className="min-h-screen bg-[#FBFDFF]">
      <Header />
      
      {/* 2. Category Quick Links */}
      <div className="bg-white pt-28 pb-4">
        <div className="container mx-auto px-4 md:px-6">
          <div className="flex flex-col">
            <div className="flex items-center gap-4 overflow-x-auto no-scrollbar pb-3">
              {topCategories.map((cat) => {
                const isActive = appliedCategory === cat.key;
                return (
                  <button
                    key={cat.key}
                    onClick={() => {
                      setSelectedCategory(cat.key);
                      setAppliedCategory(cat.key);
                      setCurrentPage(1);
                    }}
                    className={`flex-shrink-0 px-6 py-2.5 rounded-full font-heading font-extrabold text-[12px] uppercase tracking-wider transition-all duration-300 ${
                      isActive
                        ? "bg-[#111111] border border-[#111111] text-white shadow-[0_4px_12px_rgba(17,17,17,0.25)]"
                        : "bg-white border border-[#D4D4D4] text-[#0b0f14] hover:border-[#111111] hover:text-[#00A8DC]"
                    }`}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>
            {/* Thick gray bar under pills */}
            <div className="w-full h-[6px] bg-[#EAECEF] mt-2 rounded-full" />
          </div>
        </div>
      </div>

      <div id="shop-listings" className="container mx-auto px-4 md:px-6 pt-6 pb-16">
        {/* Breadcrumbs & Sorting Row */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-8 border-b border-gray-100 pb-4">
          {/* Breadcrumbs */}
          <div className="flex items-center gap-1.5 text-[11px] text-[#888888] font-heading font-black uppercase tracking-wider">
            <Link to="/" className="hover:text-primary transition-colors">Home</Link>
            <span className="opacity-60 text-[9px]">&gt;</span>
            <Link to="/shop" className="hover:text-primary transition-colors">Bikes</Link>
            {appliedCategory !== "all" && (
              <>
                <span className="opacity-60 text-[9px]">&gt;</span>
                <span className="text-[#111111] font-black">
                  {getCategoryLabel(appliedCategory)}
                </span>
              </>
            )}
            {searchQuery && (
              <>
                <span className="opacity-60 text-[9px]">&gt;</span>
                <span className="text-[#111111] font-black">
                  Search: "{searchQuery}"
                </span>
              </>
            )}
          </div>

          {/* Sorting and Layout Toggles */}
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 sm:justify-end sm:gap-6">
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-[#888888] font-heading font-black uppercase tracking-wider">Sort By:</span>
              <select 
                value={sortBy}
                onChange={(e) => { setSortBy(e.target.value); setCurrentPage(1); }}
                className="text-[11px] font-heading font-black uppercase tracking-wider text-[#111111] bg-transparent border-none cursor-pointer focus:outline-none"
              >
                <option value="featured">We Recommend</option>
                <option value="price-low">Price: Low to High</option>
                <option value="price-high">Price: High to Low</option>
                <option value="best-selling">Top Rated</option>
                <option value="newest">Newest</option>
              </select>
            </div>
            
            <div className="flex shrink-0 items-center gap-1.5 border-l border-gray-200 pl-3 sm:pl-4">
              <button 
                onClick={() => setViewMode("grid")}
                className={`p-1 rounded transition-colors ${viewMode === "grid" ? "text-[#111111]" : "text-gray-300 hover:text-gray-500"}`}
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
              <button 
                onClick={() => setViewMode("list")}
                className={`p-1 rounded transition-colors ${viewMode === "list" ? "text-[#111111]" : "text-gray-300 hover:text-gray-500"}`}
              >
                <List className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-col lg:flex-row gap-8">
          {/* Desktop Sidebar */}
          <aside className="hidden lg:block w-64 xl:w-72 flex-shrink-0">
            <div className="bg-white border border-[#EAECEF] rounded-2xl p-6 shadow-sm sticky top-28">
              {renderSidebarFilters()}
              
              {/* Sidebar Mountain Biker Banner */}
              <div className="mt-8 rounded-xl overflow-hidden shadow-sm relative group aspect-[3/4]">
                <img 
                  src={sidebarBikerBanner} 
                  alt="Mountain Biking"
                  width={1024}
                  height={1024}
                  loading="lazy"
                  decoding="async"
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                />
              </div>
            </div>
          </aside>

          {/* Main Product Area */}
          <div className="flex-1">
            {/* Search query description and status */}
            {searchQuery && (
              <div className="mb-6 p-4 bg-[#F5F5F5] rounded-2xl flex items-center justify-between border border-[#111111]/20">
                <p className="text-[13px] text-[#555555]">
                  Search results for "<span className="font-bold text-[#111111]">{searchQuery}</span>"
                  <span className="ml-2 text-xs text-[#888888]">({combinedItems.length} products found)</span>
                </p>
                <button
                  onClick={clearSearch}
                  className="text-xs font-heading font-black text-[#111111] uppercase tracking-wider hover:text-primary transition-colors flex items-center gap-1"
                >
                  Clear Search <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Mobile Filter Button */}
            <div className="lg:hidden flex items-center justify-between mb-6">
              <p className="text-[13px] text-[#666666]">
                Showing <span className="font-bold text-[#111111]">{combinedItems.length}</span> items
              </p>
              <button 
                onClick={() => setShowFilters(true)}
                className="flex items-center gap-2 px-5 py-2.5 rounded-full border border-[#111111] text-[#00A8DC] hover:bg-[#111111] hover:text-white font-heading font-black text-[11px] uppercase tracking-widest transition-all duration-300 shadow-sm"
              >
                <Filter className="w-3.5 h-3.5" />
                Filter Options
              </button>
            </div>

            {/* Product Cards Grid/List */}
            <AnimatePresence mode="wait">
              {isLoading ? (
                <motion.div 
                  key="skeleton"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className={viewMode === "grid" 
                    ? "grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-6" 
                    : "flex flex-col gap-6"
                  }
                >
                  {[...Array(6)].map((_, i) => (
                    <div key={i} className="bg-white p-4 h-auto flex flex-col items-center select-none py-2 border border-gray-100 rounded-xl animate-pulse">
                      <div className="w-full aspect-square bg-[#f5f5f5] rounded-xl mb-4" />
                      <div className="h-5 w-3/4 bg-[#f5f5f5] rounded mb-2.5" />
                      <div className="h-4 w-1/2 bg-[#f5f5f5] rounded mb-3" />
                      <div className="h-4 w-1/3 bg-[#f5f5f5] rounded mb-2.5" />
                      <div className="h-3.5 w-1/2 bg-[#f5f5f5] rounded" />
                    </div>
                  ))}
                </motion.div>
              ) : paginatedItems.length > 0 ? (
                <motion.div 
                  key="grid"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className={viewMode === "grid" 
                    ? "grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-6" 
                    : "flex flex-col gap-6"
                  }
                >
                  {paginatedItems.map((item, index) => {
                    if ('gears' in item) {
                      return <BikeCard key={`bike-${item.id}`} bike={item as Bike} index={index} layout="left" onAddItem={addItem} />;
                    }
                    if ('stock_status' in item) {
                      return <DbProductCard key={`db-${(item as DbProduct).id}`} product={item as DbProduct} index={index} layout="left" />;
                    }
                    return <ProductCard key={`prod-${item.id}`} product={item as Product} index={index} layout="left" onAddItem={addItem} />;
                  })}
                </motion.div>
              ) : (
                <motion.div 
                  key="empty"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="flex flex-col items-center justify-center py-24 text-center"
                >
                  <div className="w-20 h-20 bg-[#F5F5F5] rounded-full flex items-center justify-center mb-6">
                    <Search className="w-8 h-8 text-[#00A8DC]" />
                  </div>
                  <h3 className="text-xl font-heading font-black text-[#111111] uppercase tracking-tight mb-2">No Matches Found</h3>
                  <p className="text-[#666666] mb-8 max-w-sm text-sm">
                    We couldn't find any items matching your current filters. Try adjusting your search or resetting all filters.
                  </p>
                  <Button onClick={clearFilters} className="bg-[#111111] hover:bg-[#111111]/90 text-white rounded-full font-heading font-bold uppercase tracking-wider px-8">
                    Reset All Filters
                  </Button>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Pagination Controls */}
            {totalPages > 1 && (
              <div className="flex items-center justify-center gap-1.5 mt-12 pb-8">
                <button
                  onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                  disabled={currentPage === 1}
                  className="w-9 h-9 border border-gray-200 rounded flex items-center justify-center text-gray-500 hover:bg-gray-50 disabled:opacity-40 disabled:hover:bg-transparent transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                {Array.from({ length: totalPages }).map((_, i) => {
                  const pageNum = i + 1;
                  const isActive = currentPage === pageNum;
                  return (
                    <button
                      key={pageNum}
                      onClick={() => setCurrentPage(pageNum)}
                      className={`w-9 h-9 flex items-center justify-center text-xs font-bold font-heading rounded transition-colors ${
                        isActive
                          ? "bg-[#111111] text-white border border-[#111111]"
                          : "border border-gray-200 text-[#555] hover:bg-gray-50 hover:text-[#111]"
                      }`}
                    >
                      {pageNum}
                    </button>
                  );
                })}
                <button
                  onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                  disabled={currentPage === totalPages}
                  className="w-9 h-9 border border-gray-200 rounded flex items-center justify-center text-gray-500 hover:bg-gray-50 disabled:opacity-40 disabled:hover:bg-transparent transition-colors"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Mobile Filter Drawer */}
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
                <h3 className="font-heading font-black text-[#111111] text-[16px] uppercase tracking-widest">Filters</h3>
                <button onClick={() => setShowFilters(false)}>
                  <X className="w-6 h-6 text-[#111111]" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-6 space-y-10 custom-scrollbar">
                {renderSidebarFilters()}

                {/* Need Advice section */}
                <div className="p-6 bg-[#111111]/5 rounded-2xl border border-[#111111]/10">
                  <HelpCircle className="w-8 h-8 text-[#00A8DC] mb-3" />
                  <h4 className="font-heading font-bold text-[#111111] text-[13px] mb-2">Need advice?</h4>
                  <p className="text-[12px] text-[#666666] leading-relaxed mb-4">
                    Our experts can help you choose the right bike for your riding style.
                  </p>
                  <a href="/contact" className="text-[#00A8DC] font-bold uppercase tracking-widest text-[11px] flex items-center gap-1 hover:underline">
                    Contact Us <ArrowRight className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
              <div className="p-4 border-t border-[#E5E5E5] bg-[#F9FBFF] space-y-2">
                <Button 
                  onClick={handleApplyFilters} 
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

export default Shop;
