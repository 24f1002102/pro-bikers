import { DbProduct } from "@/lib/supabase";
import { useCart } from "@/contexts/CartContext";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { ShoppingBag, Check } from "lucide-react";

interface DbProductCardProps {
  product: DbProduct;
  index: number;
  layout?: "center" | "left";
}

const formatPrice = (price: number) =>
  "Rs. " + new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(price);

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

export const DbProductCard = ({ product, index }: DbProductCardProps) => {
  const navigate = useNavigate();
  const { addItem, setIsOpen } = useCart();
  const [imageError, setImageError] = useState(false);
  const [justAdded, setJustAdded] = useState(false);
  const image = getPrimaryProductImage(product);
  const isBike = product.type === "bike";
  const isOnSale = Boolean(product.original_price && product.original_price > product.price);
  const savingsAmount = isOnSale ? Math.round(product.original_price! - product.price) : 0;
  const savingsPct = isOnSale ? Math.round((savingsAmount / product.original_price!) * 100) : 0;
  const emiAmount = isBike ? Math.round(product.price / 8.496) : 0;
  const inStock = (product.stock_status || "").toLowerCase() !== "out of stock";
  const canQuickAdd = Boolean(product.id && inStock && !isBike);

  const handleQuickAdd = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!canQuickAdd || !product.id) {
      navigate(`/db-product/${product.id}`);
      return;
    }
    addItem({
      productId: product.id,
      name: product.name,
      brand: product.brand,
      image,
      color: product.color || "Standard",
      size: product.size || "One Size",
      price: product.price,
    });
    setJustAdded(true);
    setIsOpen(true);
    setTimeout(() => setJustAdded(false), 1600);
  };

  return (
    <div
      onClick={() => navigate(`/db-product/${product.id}`)}
      className="bike-product-card layout-left group relative flex h-full w-full cursor-pointer select-none flex-col justify-between bg-white"
    >
      {/* Clean Studio Product Canvas (#f4f6f8 per DESIGN.md — zero stacked multi-badge clutter) */}
      <div className="relative flex aspect-[4/3.6] w-full items-center justify-center overflow-hidden bg-[#f4f6f8] p-4">
        {isOnSale && savingsPct > 0 ? (
          <span className="absolute left-3 top-3 z-20 rounded-md bg-[#d30005] px-2.5 py-1 font-heading text-[10px] font-extrabold uppercase tracking-[0.12em] text-white">
            Save {savingsPct}%
          </span>
        ) : !inStock ? (
          <span className="absolute left-3 top-3 z-20 rounded-md bg-[#0b0f14]/85 px-2.5 py-1 font-heading text-[10px] font-extrabold uppercase tracking-[0.12em] text-white">
            {product.stock_status}
          </span>
        ) : product.stock_status === "Limited Stock" ? (
          <span className="absolute left-3 top-3 z-20 rounded-md border border-slate-200 bg-white px-2.5 py-1 font-heading text-[10px] font-extrabold uppercase tracking-[0.12em] text-[#0b0f14]">
            Limited Stock
          </span>
        ) : null}

        {image && !imageError ? (
          <img
            src={image}
            alt={product.name}
            className="relative z-10 h-full w-full object-contain transition-transform duration-300 group-hover:scale-105"
            loading={index < 4 ? "eager" : "lazy"}
            decoding="async"
            draggable={false}
            onError={() => setImageError(true)}
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center text-slate-300">
            <span className="font-heading text-[10px] font-black uppercase tracking-widest text-slate-400">
              Showroom Photo Soon
            </span>
          </div>
        )}
      </div>

      {/* Left-aligned Studio Card Details */}
      <div className="flex flex-1 flex-col justify-between p-5">
        <div>
          <p className="bike-card-variant">
            {product.brand} · {readableCategory(product.category)}
          </p>
          <h3 className="bike-card-title line-clamp-2">{product.name}</h3>
        </div>

        <div className="mt-3">
          <div className="bike-card-price">
            <span
              className={
                isOnSale
                  ? "text-base font-extrabold text-[#d30005]"
                  : "text-base font-extrabold text-[#0b0f14]"
              }
            >
              {formatPrice(product.price)}
            </span>
            {isOnSale && (
              <span className="original-price">{formatPrice(product.original_price!)}</span>
            )}
          </div>

          {isBike && emiAmount > 0 ? (
            <p className="mt-0.5 font-body text-xs text-slate-600">
              <strong className="font-semibold text-[#0b0f14]">EMI</strong> from Rs.{" "}
              {new Intl.NumberFormat("en-IN").format(emiAmount)}/mo
            </p>
          ) : isOnSale && savingsAmount > 0 ? (
            <p className="mt-0.5 font-body text-xs font-semibold text-[#d30005]">
              Instant Savings Rs. {new Intl.NumberFormat("en-IN").format(savingsAmount)}
            </p>
          ) : null}

          {/* Interactive card action row */}
          <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
            {canQuickAdd ? (
              <button
                type="button"
                onClick={handleQuickAdd}
                className="inline-flex items-center gap-1.5 font-heading text-[11px] font-extrabold uppercase tracking-[0.12em] text-[#0b0f14] transition-colors hover:text-primary"
              >
                {justAdded ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    <span className="text-emerald-700">Added to Cart</span>
                  </>
                ) : (
                  <>
                    <ShoppingBag className="h-3.5 w-3.5 text-[#00a6d6]" />
                    <span>+ Quick Add</span>
                  </>
                )}
              </button>
            ) : (
              <span className="inline-flex items-center gap-2 font-heading text-[11px] font-extrabold uppercase tracking-[0.12em] text-[#0b0f14] transition-colors group-hover:text-primary">
                <span className="h-3 w-1 rounded-full bg-[#00a6d6]" aria-hidden="true" />
                <span>{isBike ? "View Build & Fit" : "View Details"}</span>
              </span>
            )}

            <span className="font-heading text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
              {inStock ? "Ready" : "Check Store"}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
