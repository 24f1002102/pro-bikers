import { useEffect, useRef, useState } from "react";
import { supabase, type DbProduct } from "@/lib/supabase";
import { DbProductCard } from "@/components/DbProductCard";
import ArrowCta from "@/components/motion/ArrowCta";
import { useGsap, revealOnScroll } from "@/lib/motion";

const LIMIT = 8;

const SkeletonCard = () => (
  <div className="w-[78%] shrink-0 snap-start sm:w-[46%] md:w-[38%] lg:w-auto" aria-hidden="true">
    <div className="product-card h-full flex flex-col items-center select-none bg-white">
      <div className="w-full aspect-square animate-pulse bg-slate-100" />
      <div className="w-full space-y-3 p-5 text-center flex flex-col items-center">
        <div className="h-4 w-3/4 animate-pulse rounded bg-slate-100" />
        <div className="h-3 w-1/2 animate-pulse rounded bg-slate-100" />
        <div className="h-4 w-1/3 animate-pulse rounded bg-slate-100" />
      </div>
    </div>
  </div>
);

const FeaturedGear = () => {
  const sectionRef = useRef<HTMLElement>(null);
  const [products, setProducts] = useState<DbProduct[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const base = () => supabase.from("db_products").select("*").eq("is_active", true).order("created_at", { ascending: false });

    const load = async () => {
      try {
        const { data: bikes, error } = await base().eq("type", "bike").limit(LIMIT);
        let list: DbProduct[] = !error && bikes ? (bikes as DbProduct[]) : [];
        if (list.length < 4) {
          const { data: latest, error: latestErr } = await base().limit(LIMIT);
          if (!latestErr && latest) {
            const seen = new Set(list.map((p) => p.id));
            list = [...list, ...(latest as DbProduct[]).filter((p) => !seen.has(p.id))].slice(0, LIMIT);
          }
        }
        if (!cancelled) setProducts(list.filter((p) => !!p.id));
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

  useGsap(
    sectionRef,
    ({ reduced }) => {
      if (loading || products.length === 0) return;
      revealOnScroll("[data-gear-card]", { trigger: "[data-gear-rail]", reduced, y: 50, stagger: 0.08 });
      revealOnScroll("[data-gear-head]", { trigger: "[data-gear-head]", reduced, y: 24 });
    },
    [loading, products.length],
  );

  if (!loading && products.length === 0) return null;

  return (
    <section ref={sectionRef} aria-labelledby="featured-gear-title" className="bg-slate-50 py-16 md:py-24">
      <div className="container mx-auto px-4 md:px-6">
        <div data-gear-head className="mb-10 flex flex-col gap-6 md:mb-12 md:flex-row md:items-end md:justify-between">
          <div className="max-w-xl">
            <p className="mb-3 inline-flex items-center gap-3 font-heading text-xs font-extrabold uppercase tracking-[0.2em] text-primary">
              <span className="h-px w-8 bg-primary" aria-hidden="true" />
              Fresh in store
            </p>
            <h2 id="featured-gear-title" className="font-display text-4xl font-black uppercase leading-[1.02] tracking-tight text-slate-950 md:text-5xl">
              Ride-ready <span className="text-primary">gear.</span>
            </h2>
            <p className="mt-4 font-body text-base leading-relaxed text-slate-600 md:text-lg">
              The latest arrivals at ProBikers — 100% genuine and ready to ride.
            </p>
          </div>
          <ArrowCta variant="outline-dark" to="/shop" className="self-start md:self-auto">
            View all
          </ArrowCta>
        </div>

        <div
          data-gear-rail
          aria-busy={loading}
          className="-mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-6 pt-2 [scrollbar-width:none] md:-mx-6 md:px-6 lg:mx-0 lg:grid lg:grid-cols-4 lg:gap-6 lg:overflow-visible lg:px-0 lg:pb-0 [&::-webkit-scrollbar]:hidden"
        >
          {loading
            ? Array.from({ length: 4 }).map((_, i) => <SkeletonCard key={i} />)
            : products.map((p, index) => (
                <div key={p.id} data-gear-card className="w-[78%] shrink-0 snap-start sm:w-[46%] md:w-[38%] lg:w-auto h-full">
                  <DbProductCard product={p} index={index} />
                </div>
              ))}
        </div>
      </div>
    </section>
  );
};

export default FeaturedGear;
