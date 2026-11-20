import { DbProduct } from "@/lib/supabase";
import { motion } from "framer-motion";
import { useState } from "react";
import { useNavigate } from "react-router-dom";

interface DbProductCardProps {
  product: DbProduct;
  index: number;
  layout?: "center" | "left";
}

const formatPrice = (price: number) =>
  "Rs. " + new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(price);

const getStockBadgeClass = (status?: string) => {
  switch (status) {
    case "In Stock":
    case "In stock":
      return "text-emerald-600 bg-emerald-50 border-emerald-100";
    case "Limited Stock":
    case "1 left":
    case "2 left":
    case "3 left":
      return "text-amber-600 bg-amber-50 border-amber-200 font-bold";
    case "Arriving Soon":
    case "Arriving soon":
    case "Available on Order":
    case "Available on order":
    case "Preorder":
      return "text-sky-600 bg-sky-50 border-sky-200";
    case "Out of Stock":
    case "Out of stock":
      return "text-red-600 bg-red-50 border-red-200";
    default:
      return "text-emerald-600 bg-emerald-50 border-emerald-100";
  }
};

const readableCategory = (cat: string) =>
  cat.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

/**
 * Safely extracts the primary image URL from product.images
 */
export const getPrimaryProductImage = (product: DbProduct): string => {
  if (!product) return "";
  const rawImages: unknown = product.images;

  if (Array.isArray(rawImages) && rawImages.length > 0) {
    const valid = rawImages.find((img) => typeof img === "string" && img.trim().length > 0);
    if (valid) return valid.trim();
  }

  if (typeof rawImages === "string" && rawImages.trim().length > 0) {
    const str = rawImages.trim();
    // Check if JSON array string
    if (str.startsWith("[") && str.endsWith("]")) {
      try {
        const parsed = JSON.parse(str);
        if (Array.isArray(parsed) && parsed.length > 0 && parsed[0]) {
          return String(parsed[0]).trim();
        }
      } catch {
        // Not JSON, continue
      }
    }
    // Check if Postgres array literal e.g. {"http..."}
    if (str.startsWith("{") && str.endsWith("}")) {
      const parts = str.slice(1, -1).split(",");
      if (parts.length > 0 && parts[0]) {
        return parts[0].replace(/^"|"$/g, "").trim();
      }
    }
    return str;
  }

  return "";
};

export const DbProductCard = ({ product, index, layout = "center" }: DbProductCardProps) => {
  const navigate = useNavigate();
  const [imageError, setImageError] = useState(false);
  const image = getPrimaryProductImage(product);
  const isBike = product.type === "bike";
  const isOnSale = product.original_price && product.original_price > product.price;
  const emiAmount = isBike ? Math.round(product.price / 8.496) : 0;

  const cardClass = isBike ? "bike-product-card" : "product-card";
  const infoClass = isBike ? "bike-card-info" : "product-card-info";
  const titleClass = isBike ? "bike-card-title" : "product-card-title";
  const titleRowClass = isBike ? "bike-card-title-row" : "product-card-title-row";
  const variantClass = isBike ? "bike-card-variant" : "product-card-variant";
  const priceClass = isBike ? "bike-card-price" : "product-card-price";
  const emiClass = isBike ? "bike-card-emi" : "product-card-emi";

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, delay: index * 0.05, ease: [0.4, 0, 0.2, 1] }}
      onClick={() => navigate(`/db-product/${product.id}`)}
      className={`${cardClass} group relative bg-white transition-all duration-300 cursor-pointer flex flex-col items-center select-none w-full h-full ${
        layout === "left" ? "layout-left" : ""
      } ${product.on_sale ? "ring-1 ring-primary/40" : ""}`}
    >
      {/* ── Top Badges (stacked vertically, no overlap) ── */}
      <div className="absolute top-2 left-2 right-2 z-20 pointer-events-none flex justify-between items-start gap-2">
        {/* Left column: SALE (first) → stock status (below) → tag (below) */}
        <div className="flex flex-col gap-1 items-start">
          {product.on_sale && (
            <span className="inline-block text-[9px] font-extrabold uppercase tracking-widest px-2.5 py-0.5 rounded bg-primary text-white shadow-sm">
              SALE
            </span>
          )}
          {layout === "left" && (
            <span
              className={`inline-block whitespace-nowrap text-[8px] font-sans font-extrabold uppercase tracking-widest px-2 py-0.5 rounded border ${getStockBadgeClass(
                product.stock_status
              )}`}
            >
              {product.stock_status || "In Stock"}
            </span>
          )}
          {product.tag && (
            <span className="inline-block whitespace-nowrap text-[8px] font-sans font-extrabold uppercase tracking-widest px-2 py-0.5 rounded border bg-primary/10 text-primary border-primary/20">
              {product.tag}
            </span>
          )}
        </div>

        {/* Right column: stock status (center layout only) */}
        {layout !== "left" && (
          <div className="flex flex-col items-end">
            <span
              className={`inline-block whitespace-nowrap text-[8px] font-sans font-extrabold uppercase tracking-widest px-2 py-0.5 rounded border ${getStockBadgeClass(
                product.stock_status
              )}`}
            >
              {product.stock_status || "In Stock"}
            </span>
          </div>
        )}
      </div>

      {/* Image */}
      <div className="relative w-full aspect-square flex items-center justify-center p-2 overflow-hidden bg-[#fafafa]">
        {image && !imageError ? (
          <img
            src={image}
            alt={product.name}
            className="w-full h-full object-contain relative z-10 transition-transform duration-300 group-hover:scale-105"
            loading="lazy"
            decoding="async"
            draggable={false}
            onError={() => setImageError(true)}
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center text-[#ccc]">
            <span className="text-[10px] font-heading font-black uppercase tracking-widest text-[#999] opacity-50">
              Image
            </span>
            <span className="text-[10px] font-heading font-black uppercase tracking-widest text-[#999] opacity-50">
              Not Available
            </span>
          </div>
        )}
      </div>

      {/* Info */}
      <div className={infoClass}>
        {layout === "left" ? (
          <div className={titleRowClass}>
            <h3 className={titleClass}>{product.name}</h3>
          </div>
        ) : (
          <h3 className={titleClass}>{product.name}</h3>
        )}

        <p className={variantClass}>
          {product.brand} · {readableCategory(product.category)}
        </p>

        <div className={priceClass}>
          {isOnSale ? (
            <>
              <span className="original-price">{formatPrice(product.original_price!)}</span>
              <span className="current-price">{formatPrice(product.price)}</span>
            </>
          ) : (
            <span className="current-price">{formatPrice(product.price)}</span>
          )}
        </div>

        {isBike && emiAmount > 0 && (
          <div className={emiClass}>
            <strong>EMI</strong>
            <span>from Rs. {new Intl.NumberFormat("en-IN").format(emiAmount)}/mo</span>
          </div>
        )}
      </div>
    </motion.div>
  );
};
