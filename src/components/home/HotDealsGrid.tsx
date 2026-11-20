import { DbProductCard } from "@/components/DbProductCard";
import { supabase, DbProduct } from "@/lib/supabase";
import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import { useEffect, useState } from "react";

const HotDealsGrid = () => {
  const [hotDeals, setHotDeals] = useState<DbProduct[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let isCurrent = true;
    supabase
      .from("db_products")
      .select("*")
      .eq("is_active", true)
      .order("created_at", { ascending: false })
      .then(({ data }) => {
        if (!isCurrent) return;
        // Pick products on sale (original_price higher than the current price)
        const deals = (data || [])
          .filter((p) => p.original_price && p.original_price > p.price)
          .slice(0, 8);
        setHotDeals(deals);
        setIsLoading(false);
      });
    return () => {
      isCurrent = false;
    };
  }, []);

  // No empty shell: hide the whole section once we know there is nothing to show.
  if (!isLoading && hotDeals.length === 0) return null;

  return (
    <section className="bg-[#F5F5F5] py-20">
      <div className="container mx-auto px-4 md:px-6">
        <div className="flex flex-col items-center mb-12 text-center">
          <div className="flex items-center gap-3 mb-3">
            <h2 className="text-3xl md:text-4xl font-heading font-black text-[#111111] uppercase tracking-tight">
              Hot Deals
            </h2>
          </div>
          <Link to="/shop" className="group flex items-center gap-2 text-primary font-heading font-bold text-sm uppercase tracking-wider">
            View All Sale <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {isLoading
            ? [...Array(4)].map((_, i) => (
                <div key={i} className="bg-white p-4 h-auto flex flex-col items-center py-2 border border-gray-100 rounded-xl animate-pulse">
                  <div className="w-full aspect-square bg-[#eaeaea] rounded-xl mb-4" />
                  <div className="h-5 w-3/4 bg-[#eaeaea] rounded mb-2.5" />
                  <div className="h-4 w-1/2 bg-[#eaeaea] rounded" />
                </div>
              ))
            : hotDeals.map((product, index) => (
                <DbProductCard key={product.id} product={product} index={index} layout="left" />
              ))}
        </div>
      </div>
    </section>
  );
};

export default HotDealsGrid;
