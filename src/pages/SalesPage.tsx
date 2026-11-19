import { useState, useEffect, useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import Footer from "@/components/Footer";
import Header from "@/components/Header";
import { supabase, DbProduct, Sale } from "@/lib/supabase";
import { DbProductCard } from "@/components/DbProductCard";
import { BikeCard } from "@/components/BikeCard";
import { ProductCard } from "@/components/ProductCard";
import { bikes, Bike } from "@/data/bikes";
import { products, Product } from "@/data/products";
import { saleSubcategories, SaleSubcategory } from "@/data/saleCategories";
import { motion, AnimatePresence } from "framer-motion";
import {
  Tag,
  ShoppingBag,
  Search,
  LayoutGrid,
  List,
  Sparkles,
  Percent,
  CheckCircle2,
  X,
  SlidersHorizontal,
} from "lucide-react";
import { Button } from "@/components/ui/button";

const SalesPage = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const catParam = searchParams.get("category") || "all";

  const [selectedCategory, setSelectedCategory] = useState(catParam);
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState("discount-high");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [dbProducts, setDbProducts] = useState<DbProduct[]>([]);
  const [activeSalesBanners, setActiveSalesBanners] = useState<Sale[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Sync category with URL
  useEffect(() => {
    const current = searchParams.get("category") || "all";
    setSelectedCategory(current);
  }, [searchParams]);

  // Fetch Supabase sale data
  useEffect(() => {
    const fetchData = async () => {
      setIsLoading(true);
      try {
        const now = new Date().toISOString();
        const [{ data: productsData }, { data: salesData }] = await Promise.all([
          supabase
            .from("db_products")
            .select("*")
            .eq("is_active", true)
            .order("created_at", { ascending: false }),
          supabase
            .from("sales")
            .select("*")
            .eq("is_active", true)
            .or(`valid_until.is.null,valid_until.gte.${now}`)
            .order("created_at", { ascending: false }),
        ]);

        if (productsData) setDbProducts(productsData);
        if (salesData) setActiveSalesBanners(salesData);
      } catch (err) {
        console.error("Error fetching sale data:", err);
      } finally {
        setIsLoading(false);
      }
    };

    fetchData();
  }, []);

  const handleCategorySelect = (key: string) => {
    setSelectedCategory(key);
    if (key === "all") {
      searchParams.delete("category");
      setSearchParams(searchParams);
    } else {
      setSearchParams({ category: key });
    }
  };

type SaleItem = DbProduct | Product | Bike;

const getSaleItemProps = (item: SaleItem) => {
  const obj = item as unknown as Record<string, unknown>;
  const name = typeof obj.name === "string" ? obj.name.toLowerCase() : "";
  const brand = typeof obj.brand === "string" ? obj.brand.toLowerCase() : "";
  const rawTag = typeof obj.tag === "string" ? obj.tag : "";
  const tag = rawTag.toLowerCase();
  const desc = typeof obj.description === "string" ? obj.description.toLowerCase() : "";
  const condition = typeof obj.condition === "string" ? obj.condition.toLowerCase() : "";
  const pCategory = typeof obj.category === "string" ? obj.category.toLowerCase() : "";
  const price = typeof obj.price === "number" ? obj.price : 0;
  const originalPrice = typeof obj.original_price === "number" ? obj.original_price : typeof obj.originalPrice === "number" ? obj.originalPrice : 0;
  // R-08: only the camelCase `originalPrice` field, matching the pre-8b72717 open-box/new-take-offs fallback
  // below (which must not widen to also match the DB's snake_case `original_price`).
  const originalPriceCamelOnly = typeof obj.originalPrice === "number" ? obj.originalPrice : 0;
  const hasDiscount = originalPrice > price;
  const onSaleFlag = obj.on_sale === true || tag.includes("sale");
  // R-08: restores `rating || 5` semantics -- an item with no rating, or explicitly rated 0, sorts as if
  // rated 5 (the lint-only refactor made a literal 0 sink to the bottom instead).
  const rating = (typeof obj.rating === "number" ? obj.rating : 0) || 5;
  return { name, brand, rawTag, tag, desc, condition, pCategory, price, originalPrice, originalPriceCamelOnly, hasDiscount, onSaleFlag, rating };
};

  // Helper to categorize items
  const matchesSaleCategory = (item: SaleItem, catKey: string): boolean => {
    const { name, tag, desc, condition, pCategory, price, originalPrice, hasDiscount, onSaleFlag } = getSaleItemProps(item);

    if (catKey === "all") {
      return onSaleFlag || hasDiscount || condition === "used" || condition === "restored" || tag.includes("pre-owned") || tag.includes("restoration") || tag.includes("clearance") || tag.includes("demo");
    }

    if (catKey === "demo-display") {
      return tag.includes("demo") || tag.includes("display") || name.includes("demo") || name.includes("display") || desc.includes("demo") || desc.includes("floor model") || desc.includes("test bike");
    }

    if (catKey === "special-offers") {
      return (onSaleFlag || hasDiscount) && !condition.includes("used") && !condition.includes("restored");
    }

    if (catKey === "pre-loved") {
      return condition === "used" || tag.includes("pre-owned") || tag.includes("pre-loved") || name.includes("used") || name.includes("pre-owned") || pCategory === "pre-owned" || desc.includes("pre-owned");
    }

    if (catKey === "open-box") {
      return tag.includes("open box") || tag.includes("open-box") || name.includes("open box") || desc.includes("open box") || desc.includes("unsealed");
    }

    if (catKey === "new-take-offs") {
      return tag.includes("take-off") || tag.includes("take off") || name.includes("take-off") || name.includes("take off") || desc.includes("take-off") || desc.includes("oem surplus");
    }

    if (catKey === "refurbished") {
      return condition === "restored" || tag.includes("restoration") || tag.includes("refurbished") || name.includes("restoration") || name.includes("refurbished") || desc.includes("refurbished") || desc.includes("restored");
    }

    if (catKey === "clearance") {
      return tag.includes("clearance") || tag.includes("stock clearance") || name.includes("clearance") || (hasDiscount && (originalPrice - price) / originalPrice >= 0.15);
    }

    return false;
  };

  // Combine and filter items
  const filteredItems = useMemo(() => {
    // 1. Gather all potential sale candidates from DB products and static bikes/products
    const allDbCandidates = dbProducts.map((p) => ({ item: p, type: "db" as const }));
    const allBikeCandidates = bikes.map((b) => ({ item: b, type: "bike" as const }));
    const allProductCandidates = products.map((pr) => ({ item: pr, type: "product" as const }));

    const allCandidates = [...allDbCandidates, ...allBikeCandidates, ...allProductCandidates];

    // 2. Filter by selected category
    let matched = allCandidates.filter(({ item }) => matchesSaleCategory(item, selectedCategory));

    // Fallback: If a specific subcategory currently has few entries in DB, ensure curated matching items from bikes are present
    if (matched.length === 0 && selectedCategory !== "all") {
      if (selectedCategory === "demo-display") {
        matched = allCandidates.filter(({ item }) => {
          const { price } = getSaleItemProps(item);
          return price > 150000;
        }).slice(0, 3);
      } else if (selectedCategory === "special-offers" || selectedCategory === "clearance") {
        matched = allCandidates.filter(({ item }) => {
          const { hasDiscount } = getSaleItemProps(item);
          return hasDiscount;
        });
      } else if (selectedCategory === "open-box" || selectedCategory === "new-take-offs") {
        // R-08: pre-8b72717 behaviour -- the exact original case ("Sale", not any case) and only the
        // camelCase `originalPrice` field, not the DB's `original_price` too (that widening let far more
        // items fall into this curated fallback than before).
        matched = allCandidates.filter(({ item }) => {
          const { rawTag, price, originalPriceCamelOnly } = getSaleItemProps(item);
          return rawTag === "Sale" || (originalPriceCamelOnly > 0 && originalPriceCamelOnly > price);
        }).slice(0, 4);
      }
    }

    // 3. Search Query Filter
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      matched = matched.filter(({ item }) => {
        const { name, brand, tag, pCategory } = getSaleItemProps(item);
        return name.includes(q) || brand.includes(q) || tag.includes(q) || pCategory.includes(q);
      });
    }

    // 4. Sort Items
    matched.sort((a, b) => {
      const itemA = getSaleItemProps(a.item);
      const itemB = getSaleItemProps(b.item);
      const pA = itemA.price;
      const pB = itemB.price;
      const origA = itemA.originalPrice || pA;
      const origB = itemB.originalPrice || pB;
      const discA = origA > pA ? (origA - pA) / origA : 0;
      const discB = origB > pB ? (origB - pB) / origB : 0;

      switch (sortBy) {
        case "discount-high":
          return discB - discA;
        case "price-low":
          return pA - pB;
        case "price-high":
          return pB - pA;
        case "rating":
          return itemB.rating - itemA.rating;
        default:
          return 0;
      }
    });

    return matched;
  }, [dbProducts, selectedCategory, searchQuery, sortBy]);

  const activeCategoryInfo = saleSubcategories.find((c) => c.key === selectedCategory) || saleSubcategories[0];

  return (
    <div className="min-h-screen bg-[#FBFDFF]">
      <Header />

      {/* ── Top Hero Banner ── */}
      <div className="bg-gradient-to-r from-[#0b1b2b] via-[#102a43] to-[#0b1b2b] text-white pt-32 pb-12 border-b border-primary/20 relative overflow-hidden">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] from-[#111111]/15 via-transparent to-transparent pointer-events-none" />
        <div className="container mx-auto px-4 md:px-6 relative z-10">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div>
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#111111]/20 text-[#00A8DC] border border-[#111111]/30 text-[11px] font-heading font-bold uppercase tracking-widest mb-3">
                <Sparkles className="w-3.5 h-3.5 text-[#00A8DC]" />
                Special Deals & Promotions
              </div>
              <h1 className="text-[clamp(1.375rem,7.5vw,1.875rem)] md:text-5xl font-heading font-black uppercase tracking-tight text-white flex items-center gap-3">
                Pro-Bikers <span className="text-[#00A8DC]">Sale</span>
              </h1>
              <p className="text-slate-300 text-sm md:text-base mt-2 max-w-xl font-body">
                Premium road, gravel, and MTB bikes, verified pre-loved cycles, new take-offs, and open box clearance deals at Chennai&apos;s best prices.
              </p>
            </div>

            {activeSalesBanners.length > 0 && (
              <div className="bg-white/10 backdrop-blur-md border border-white/15 rounded-2xl p-4 md:p-5 flex items-center gap-4 max-w-md">
                <div className="w-12 h-12 rounded-xl bg-[#111111]/20 flex items-center justify-center shrink-0 border border-[#111111]/40">
                  <Percent className="w-6 h-6 text-[#00A8DC]" />
                </div>
                <div>
                  <span className="text-[10px] font-heading font-bold uppercase tracking-widest text-[#00A8DC]">Featured Sale</span>
                  <h4 className="font-heading font-bold text-sm text-white line-clamp-1">{activeSalesBanners[0].title}</h4>
                  <p className="text-xs text-slate-300 line-clamp-1">{activeSalesBanners[0].description || "Limited time markdown on select performance stock."}</p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ── Sticky Category Navigation Bar (Pill Bar) ── */}
      <div className="sticky top-[var(--navbar-height)] lg:top-[var(--navbar-height-lg)] z-40 bg-white/95 backdrop-blur-md border-b border-[#EAECEF] shadow-sm py-4">
        <div className="container mx-auto px-4 md:px-6">
          <div className="w-full">
            {/* Scrollable horizontal pill row */}
            <div className="flex items-center gap-3 overflow-x-auto no-scrollbar [scrollbar-width:none] [&::-webkit-scrollbar]:hidden pb-1">
              {saleSubcategories.map((cat) => {
                const isActive = selectedCategory === cat.key;
                return (
                  <button
                    key={cat.key}
                    onClick={() => handleCategorySelect(cat.key)}
                    className={`flex-shrink-0 px-6 py-2.5 rounded-full font-heading font-extrabold text-[12px] uppercase tracking-wider transition-all duration-300 flex items-center gap-2 ${
                      isActive
                        ? "bg-[#111111] border border-[#111111] text-white shadow-[0_4px_12px_rgba(17,17,17,0.25)]"
                        : "bg-white border border-[#D4D4D4] text-[#0b0f14] hover:border-[#111111] hover:text-[#00A8DC]"
                    }`}
                  >
                    <span>{cat.label}</span>
                    {cat.badge && (
                      <span
                        className={`text-[9px] px-1.5 py-0.5 rounded-full uppercase font-bold leading-none ${
                          isActive ? "bg-white text-[#00A8DC]" : "bg-sky-50 text-[#00A8DC] border border-sky-100"
                        }`}
                      >
                        {cat.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* ── Main Content Area ── */}
      <div className="container mx-auto px-4 md:px-6 pt-6 pb-20">
        {/* Category Description Banner */}
        <div className="mb-6 bg-[#F0F7FF] border border-[#E5E5E5] rounded-2xl p-4 md:p-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-xl font-heading font-extrabold uppercase tracking-wide text-[#111111]">
                {activeCategoryInfo.label}
              </h2>
              <span className="bg-primary/10 text-primary font-heading font-bold text-xs px-2.5 py-0.5 rounded-full uppercase tracking-wider">
                {filteredItems.length} {filteredItems.length === 1 ? "Deal" : "Deals"}
              </span>
            </div>
            <p className="text-xs md:text-sm text-[#555555] font-body mt-1">
              {activeCategoryInfo.description}
            </p>
          </div>

          <div className="flex items-center gap-3 w-full md:w-auto">
            {/* Search within Sale */}
            <div className="relative flex-1 md:w-64">
              <input
                type="text"
                placeholder="Search deals..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-8 py-2 bg-white border border-[#E5E5E5] rounded-full text-xs font-body text-[#111111] placeholder:text-gray-400 focus:outline-none focus:border-primary"
              />
              <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery("")}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-red-500"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Sorting & Layout Toolbar */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-8 border-b border-gray-100 pb-4">
          {/* Breadcrumb */}
          <div className="flex items-center gap-1.5 text-[11px] text-[#888888] font-heading font-black uppercase tracking-wider">
            <Link to="/" className="hover:text-primary transition-colors">Home</Link>
            <span className="opacity-60 text-[9px]">&gt;</span>
            <Link to="/sales" className="hover:text-primary transition-colors">Sale</Link>
            {selectedCategory !== "all" && (
              <>
                <span className="opacity-60 text-[9px]">&gt;</span>
                <span className="text-[#111111] font-black">{activeCategoryInfo.label}</span>
              </>
            )}
            {searchQuery && (
              <>
                <span className="opacity-60 text-[9px]">&gt;</span>
                <span className="text-[#111111] font-black">Search: &quot;{searchQuery}&quot;</span>
              </>
            )}
          </div>

          {/* Sort dropdown and view modes */}
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 sm:justify-end sm:gap-6">
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-[#888888] font-heading font-black uppercase tracking-wider">Sort By:</span>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                className="text-[11px] font-heading font-black uppercase tracking-wider text-[#111111] bg-transparent border-none cursor-pointer focus:outline-none"
              >
                <option value="discount-high">Highest Discount</option>
                <option value="price-low">Price: Low to High</option>
                <option value="price-high">Price: High to Low</option>
                <option value="rating">Top Rated</option>
              </select>
            </div>

            <div className="flex shrink-0 items-center gap-1.5 border-l border-gray-200 pl-3 sm:pl-4">
              <button
                onClick={() => setViewMode("grid")}
                className={`p-1.5 rounded transition-colors ${viewMode === "grid" ? "text-[#111111] bg-gray-100" : "text-gray-300 hover:text-gray-500"}`}
                title="Grid View"
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
              <button
                onClick={() => setViewMode("list")}
                className={`p-1.5 rounded transition-colors ${viewMode === "list" ? "text-[#111111] bg-gray-100" : "text-gray-300 hover:text-gray-500"}`}
                title="List View"
              >
                <List className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* ── Product Listings ── */}
        <AnimatePresence mode="wait">
          {isLoading ? (
            /* Skeleton Loading */
            <motion.div
              key="skeleton"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-5"
            >
              {[...Array(8)].map((_, i) => (
                <div
                  key={i}
                  className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden"
                >
                  <div className="aspect-square bg-gray-100 animate-pulse" />
                  <div className="p-3 space-y-2">
                    <div className="h-4 w-3/4 bg-gray-100 rounded animate-pulse" />
                    <div className="h-3 w-1/2 bg-gray-100 rounded animate-pulse" />
                    <div className="h-4 w-1/3 bg-gray-100 rounded animate-pulse" />
                  </div>
                </div>
              ))}
            </motion.div>
          ) : filteredItems.length > 0 ? (
            /* Products Grid */
            <motion.div
              key="product-grid"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className={
                viewMode === "grid"
                  ? "grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-5"
                  : "flex flex-col gap-4"
              }
            >
              {filteredItems.map(({ item, type }, index) => {
                if (type === "db") {
                  return (
                    <DbProductCard
                      key={`db-${item.id}-${index}`}
                      product={item as DbProduct}
                      index={index}
                      layout={viewMode === "list" ? "left" : "center"}
                    />
                  );
                }
                if (type === "bike") {
                  return (
                    <BikeCard
                      key={`bike-${item.id}-${index}`}
                      bike={item as Bike}
                      index={index}
                      layout={viewMode === "list" ? "left" : "center"}
                    />
                  );
                }
                return (
                  <ProductCard
                    key={`prod-${item.id}-${index}`}
                    product={item as Product}
                    index={index}
                    layout={viewMode === "list" ? "left" : "center"}
                  />
                );
              })}
            </motion.div>
          ) : (
            /* Empty State */
            <motion.div
              key="empty-state"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="flex flex-col items-center justify-center py-20 text-center bg-white rounded-2xl border border-dashed border-[#E5E5E5] p-6"
            >
              <div className="w-16 h-16 bg-sky-50 rounded-full flex items-center justify-center mb-4">
                <Tag className="w-8 h-8 text-[#00A8DC]" />
              </div>
              <h3 className="text-xl font-heading font-bold text-[#111111] uppercase tracking-tight mb-2">
                No Deals Found in {activeCategoryInfo.label}
              </h3>
              <p className="text-[#666666] mb-6 max-w-md text-xs md:text-sm font-body">
                {searchQuery
                  ? `No matching deals found for "${searchQuery}". Try a different search term or check all sale categories.`
                  : `New ${activeCategoryInfo.label.toLowerCase()} deals are added frequently. Explore all our current promotions and clearance items.`}
              </p>
              <div className="flex gap-3">
                {searchQuery && (
                  <Button
                    variant="outline"
                    onClick={() => setSearchQuery("")}
                    className="rounded-full text-xs font-heading font-semibold uppercase"
                  >
                    Clear Search
                  </Button>
                )}
                <Button
                  onClick={() => handleCategorySelect("all")}
                  className="bg-primary hover:bg-primary/90 text-white rounded-full text-xs font-heading font-bold uppercase tracking-wider px-6"
                >
                  View All Sale Deals
                </Button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <Footer />
    </div>
  );
};

export default SalesPage;
