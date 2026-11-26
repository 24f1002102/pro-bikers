import { Link, useParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { motion } from "framer-motion";
import PageShell from "@/components/PageShell";
import { supabase, DbProduct } from "@/lib/supabase";
import { useState, useEffect } from "react";
import { getProductBrand } from "@/lib/utils";
import { DbProductCard } from "@/components/DbProductCard";
import { Button } from "@/components/ui/button";
import { useReducedMotion } from "@/lib/motion";

// Maps URL slug → exact brand name in bikes data
const slugToBrand: Record<string, string> = {
  trek: "Trek",
  scott: "Scott",
  merida: "Merida",
  lapierre: "Lapierre",
  colnago: "Colnago",
  cannondale: "Cannondale",
  bmc: "BMC",
  cervelo: "Cervelo",
  specialized: "Specialized",
  willier: "Willier",
  wilier: "Wilier",
  polygon: "Polygon",
  surly: "Surly",
  avanti: "Avanti",
  pinarello: "Pinarello",
  bh: "BH",
  "argon-18": "Argon 18",
  marin: "Marin",
  look: "Look",
  giant: "Giant",
  bianchi: "Bianchi",
  guerciotti: "Guerciotti",
  cipollini: "Cipollini",
  bergamont: "Bergamont",
  bottachia: "Bottachia",
  java: "Java",
  gt: "GT",
  firefox: "Firefox",
  veloce: "Veloce",
  shnell: "Shnell",
  fantom: "Fantom",
  keysto: "Keysto",
  schwinn: "Schwinn",
  urban: "Urban",
  titanium: "Titanium",
  corratec: "Corratec",
};

const BrandGallery = () => {
  const { brandSlug } = useParams<{ brandSlug: string }>();
  const brandName = slugToBrand[brandSlug ?? ""] ?? brandSlug ?? "Brand";
  const [brandBikes, setBrandBikes] = useState<DbProduct[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  // A failed fetch must not masquerade as "this brand has no bikes": it gets its own state with a retry.
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const reduced = useReducedMotion();
  const fade = (y: number, delay = 0) =>
    reduced
      ? { initial: false as const }
      : { initial: { opacity: 0, y }, animate: { opacity: 1, y: 0 }, transition: { delay, duration: 0.4, ease: [0.4, 0, 0.2, 1] as [number, number, number, number] } };

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setLoadFailed(false);
    supabase
      .from("db_products")
      .select("*")
      .eq("is_active", true)
      .eq("type", "bike")
      .order("created_at", { ascending: false })
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error || !data) {
          setBrandBikes([]);
          setLoadFailed(true);
        } else {
          // Client-side filtering by parsed brand name
          setBrandBikes(data.filter((bike) => getProductBrand(bike) === brandName));
        }
        setIsLoading(false);
      });
    return () => { cancelled = true; };
  }, [brandName, attempt]);

  return (
    <PageShell>
      <section className="container mx-auto px-5 md:px-8 pt-6 pb-16">
        {/* Back button */}
        <Link
          to="/"
          className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-primary transition-colors duration-200 font-body mb-8 group"
        >
          <ArrowLeft className="w-4 h-4 group-hover:-translate-x-1 transition-transform duration-200" />
          Back to Home
        </Link>

        {/* Heading */}
        <motion.h1
          {...fade(16)}
          className="font-heading text-hero-sm md:text-section text-foreground mb-2"
        >
          {brandName}
        </motion.h1>
        <motion.p
          {...fade(12, 0.08)}
          className="text-muted-foreground font-body text-body mb-10"
        >
          {!isLoading && brandBikes.length > 0
            ? `${brandBikes.length} bike${brandBikes.length > 1 ? "s" : ""} available`
            : "Explore our curated selection"}
        </motion.p>

        {/* Gallery grid */}
        {isLoading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6">
            {[...Array(4)].map((_, i) => (
              <div key={i} className="animate-pulse bg-white border border-gray-200 rounded-lg overflow-hidden h-[350px]">
                <div className="aspect-[4/3] bg-gray-100" />
                <div className="p-5 space-y-3">
                  <div className="h-4 bg-gray-100 rounded w-1/4" />
                  <div className="h-5 bg-gray-100 rounded w-3/4" />
                  <div className="h-4 bg-gray-100 rounded w-1/2" />
                </div>
              </div>
            ))}
          </div>
        ) : brandBikes.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6">
            {brandBikes.map((bike, i) => (
              <DbProductCard
                key={bike.id}
                product={bike}
                index={i}
                layout="left"
              />
            ))}
          </div>
        ) : loadFailed ? (
          <div role="alert" className="flex flex-col items-center justify-center py-24 text-center">
            <h2 className="font-heading font-bold text-foreground text-xl mb-2">We couldn't load these bikes</h2>
            <p className="text-muted-foreground font-body text-sm max-w-sm">
              Something went wrong while loading the catalogue. Check your connection and try again.
            </p>
            <Button className="mt-6" onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </Button>
          </div>
        ) : (
          /* Honest empty state: the online catalogue has no active bikes of this brand right now. */
          <motion.div
            {...(reduced ? { initial: false as const } : { initial: { opacity: 0 }, animate: { opacity: 1 }, transition: { delay: 0.15, duration: 0.4 } })}
            className="flex flex-col items-center justify-center py-24 text-center"
          >
            <h2 className="font-heading font-bold text-foreground text-xl mb-2">
              No {brandName} bikes listed online right now
            </h2>
            <p className="text-muted-foreground font-body text-sm max-w-sm">
              Our online shop doesn't have any {brandName} bikes at the moment. Browse the bikes we do have, or contact
              the store to ask about {brandName} availability.
            </p>
            <div className="flex flex-wrap justify-center gap-4 mt-8">
              <Link
                to="/shop"
                className="text-sm font-body text-primary hover:underline transition-colors"
              >
                Browse All Bikes →
              </Link>
              <Link
                to="/contact"
                className="text-sm font-body text-muted-foreground hover:text-foreground transition-colors"
              >
                Contact Us
              </Link>
            </div>
          </motion.div>
        )}
      </section>
    </PageShell>
  );
};

export default BrandGallery;
