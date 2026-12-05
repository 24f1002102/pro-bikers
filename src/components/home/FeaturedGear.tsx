import { useEffect, useMemo, useRef, useState } from "react";
import { supabase, type DbProduct } from "@/lib/supabase";
import { DbProductCard, getPrimaryProductImage } from "@/components/DbProductCard";
import ArrowCta from "@/components/motion/ArrowCta";
import { ScrollTrigger, useGsap, revealOnScroll } from "@/lib/motion";

const FETCH_LIMIT = 40;
const DISPLAY_LIMIT = 8;

type GearFilter = "all" | "bike" | "road" | "mtb" | "hybrid" | "gear" | "sale";
type SortOption = "featured" | "price-asc" | "price-desc" | "discount";

const FILTER_TABS: { id: GearFilter; label: string }[] = [
  { id: "all", label: "All Arrivals" },
  { id: "bike", label: "All Bikes" },
  { id: "road", label: "Road & Aero" },
  { id: "mtb", label: "Mountain" },
  { id: "hybrid", label: "Hybrid & City" },
  { id: "gear", label: "Components & Gear" },
  { id: "sale", label: "On Sale" },
];

const isPublicStorefrontProduct = (p: DbProduct): boolean => {
  const name = (p.name || "").trim();
  const brand = (p.brand || "").trim().toLowerCase();
  if (!name || name.startsWith("__") || brand === "testbrand" || brand === "test") return false;
  return Boolean(getPrimaryProductImage(p));
};

const sortStorefrontPriority = (a: DbProduct, b: DbProduct): number => {
  const aInStock = (a.stock_status || "").toLowerCase() !== "out of stock" ? 1 : 0;
  const bInStock = (b.stock_status || "").toLowerCase() !== "out of stock" ? 1 : 0;
  if (aInStock !== bInStock) return bInStock - aInStock;
  return 0;
};

const SkeletonCard = () => (
  <div className="w-[78%] shrink-0 snap-start sm:w-[46%] md:w-[38%] lg:w-auto" aria-hidden="true">
    <div className="flex h-full flex-col items-center rounded-xl border border-slate-200 bg-white select-none">
      <div className="w-full aspect-square animate-pulse bg-slate-100" />
      <div className="flex w-full flex-col items-center space-y-3 p-5 text-center">
        <div className="h-4 w-3/4 animate-pulse rounded bg-slate-100" />
        <div className="h-3 w-1/2 animate-pulse rounded bg-slate-100" />
        <div className="h-4 w-1/3 animate-pulse rounded bg-slate-100" />
      </div>
    </div>
  </div>
);

const matchesFilter = (p: DbProduct, tab: GearFilter): boolean => {
  if (tab === "all") return true;
  if (tab === "bike") return p.type === "bike";
  if (tab === "gear") return p.type !== "bike";
  if (tab === "sale") return Boolean(p.on_sale || (p.original_price && p.original_price > p.price));
  const cat = (p.category || "").toLowerCase();
  if (tab === "road") return p.type === "bike" && (cat.includes("road") || cat.includes("triathlon"));
  if (tab === "mtb") return p.type === "bike" && (cat.includes("mtb") || cat.includes("mountain"));
  if (tab === "hybrid") return p.type === "bike" && (cat.includes("hybrid") || cat.includes("city"));
  return true;
};

const FeaturedGear = () => {
  const sectionRef = useRef<HTMLElement>(null);
  const [products, setProducts] = useState<DbProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<GearFilter>("all");
  const [sortBy, setSortBy] = useState<SortOption>("featured");

  useEffect(() => {
    let cancelled = false;
    const base = () =>
      supabase
        .from("db_products")
        .select("*")
        .eq("is_active", true)
        .order("created_at", { ascending: false });

    const load = async () => {
      try {
        const [{ data: bikes }, { data: gear }] = await Promise.all([
          base().eq("type", "bike").limit(28),
          base().neq("type", "bike").limit(16),
        ]);
        const merged = [...((bikes as DbProduct[] | null) || []), ...((gear as DbProduct[] | null) || [])];
        const seen = new Set<string>();
        const unique = merged.filter((item) => {
          if (!item?.id || seen.has(item.id) || !isPublicStorefrontProduct(item)) return false;
          seen.add(item.id);
          return true;
        });
        unique.sort(sortStorefrontPriority);
        if (!cancelled) setProducts(unique.slice(0, FETCH_LIMIT));
      } catch (err) {
        console.warn("FeaturedGear: failed to load products", err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, []);

  const filtered = useMemo(() => {
    const list = products.filter((p) => matchesFilter(p, activeTab));
    if (sortBy === "price-asc") {
      return [...list].sort((a, b) => a.price - b.price).slice(0, DISPLAY_LIMIT);
    }
    if (sortBy === "price-desc") {
      return [...list].sort((a, b) => b.price - a.price).slice(0, DISPLAY_LIMIT);
    }
    if (sortBy === "discount") {
      return [...list]
        .sort((a, b) => {
          const discA = a.original_price && a.original_price > a.price ? a.original_price - a.price : 0;
          const discB = b.original_price && b.original_price > b.price ? b.original_price - b.price : 0;
          return discB - discA;
        })
        .slice(0, DISPLAY_LIMIT);
    }
    return list.slice(0, DISPLAY_LIMIT);
  }, [products, activeTab, sortBy]);

  useGsap(
    sectionRef,
    ({ reduced }) => {
      if (loading || products.length === 0) return;
      revealOnScroll("[data-gear-head]", { trigger: "[data-gear-head]", reduced, y: 20 });
    },
    [loading, products.length],
  );

  // Refresh downstream ScrollTrigger pins whenever async stock height or tab row count updates
  useEffect(() => {
    if (loading) return;
    const raf = requestAnimationFrame(() => {
      ScrollTrigger.sort();
      ScrollTrigger.refresh();
    });
    return () => cancelAnimationFrame(raf);
  }, [loading, filtered.length, activeTab]);

  if (!loading && products.length === 0) return null;

  return (
    <section ref={sectionRef} aria-labelledby="featured-gear-title" className="border-t border-slate-200 bg-slate-50 py-16 md:py-24">
      <div className="container mx-auto px-4 md:px-6">
        <div data-gear-head className="mb-8 flex flex-col gap-6 md:mb-10 md:flex-row md:items-end md:justify-between">
          <div className="max-w-xl">
            <p className="mb-3 inline-flex items-center gap-3 font-heading text-xs font-extrabold uppercase tracking-[0.2em] text-primary">
              <span className="h-px w-8 bg-primary" aria-hidden="true" />
              Live Showroom Stock
            </p>
            <h2
              id="featured-gear-title"
              className="font-display text-4xl font-black uppercase leading-[1.02] tracking-tight text-slate-950 md:text-5xl"
            >
              Ride-ready <span className="text-primary">gear.</span>
            </h2>
            <p className="mt-3 font-body text-sm leading-relaxed text-slate-600 md:text-base">
              Real inventory ready at Perungudi — filter by category, compare EMI, or open any build sheet.
            </p>
          </div>
          <ArrowCta variant="outline-dark" to={activeTab === "sale" ? "/sales" : "/shop"} className="self-start md:self-auto">
            {activeTab === "sale" ? "View All Deals" : "View All Products"}
          </ArrowCta>
        </div>

        {/* Live Storefront Filter Tabs + Sort Selector */}
        <div className="mb-8 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div
            role="tablist"
            aria-label="Filter featured inventory"
            className="flex items-center gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {FILTER_TABS.map((tab) => {
              const isActive = activeTab === tab.id;
              const count = products.filter((p) => matchesFilter(p, tab.id)).length;
              if (!loading && count === 0 && tab.id !== "all") return null;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveTab(tab.id)}
                  className={`shrink-0 rounded-xl border px-4 py-2.5 font-heading text-xs font-extrabold uppercase tracking-[0.12em] transition-colors cursor-pointer ${
                    isActive
                      ? "border-[#0b0f14] bg-[#0b0f14] text-white"
                      : "border-slate-200 bg-white text-slate-700 hover:border-[#0b0f14] hover:text-[#0b0f14]"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="flex shrink-0 items-center gap-2 self-start sm:self-auto">
            <label htmlFor="featured-sort" className="font-heading text-[11px] font-bold uppercase tracking-[0.12em] text-slate-500">
              Sort
            </label>
            <select
              id="featured-sort"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 font-heading text-xs font-bold uppercase tracking-[0.08em] text-[#0b0f14] focus:border-[#0b0f14] focus:outline-none cursor-pointer"
            >
              <option value="featured">Ready First</option>
              <option value="price-asc">Price: Low → High</option>
              <option value="price-desc">Price: High → Low</option>
              <option value="discount">Biggest Savings</option>
            </select>
          </div>
        </div>

        <div
          aria-busy={loading}
          className="-mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-6 pt-1 [scrollbar-width:none] md:-mx-6 md:px-6 lg:mx-0 lg:grid lg:grid-cols-4 lg:gap-6 lg:overflow-visible lg:px-0 lg:pb-0 [&::-webkit-scrollbar]:hidden"
        >
          {loading
            ? Array.from({ length: DISPLAY_LIMIT }).map((_, i) => <SkeletonCard key={i} />)
            : filtered.map((p, index) => (
                <div key={p.id} className="w-[78%] shrink-0 snap-start sm:w-[46%] md:w-[38%] lg:w-auto h-full">
                  <DbProductCard product={p} index={index} />
                </div>
              ))}
        </div>
      </div>
    </section>
  );
};

export default FeaturedGear;
