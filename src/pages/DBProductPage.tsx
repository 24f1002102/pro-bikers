import { useEffect, useState, useMemo } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import PageShell from "@/components/PageShell";
import { supabase, DbProduct } from "@/lib/supabase";
import { bikes } from "@/data/bikes";
import { rankSimilarProducts } from "@/lib/similarProducts";
import { useCart } from "@/contexts/CartContext";
import { getAvailableStock, makeLineId, resolveVariantKey } from "@/lib/cart";
import ReviewSection from "@/components/ReviewSection";
import { DbProductCard } from "@/components/DbProductCard";
import TrimmedProductImage from "@/components/TrimmedProductImage";
import { Button } from "@/components/ui/button";
import {
  ShoppingBag, ArrowLeft, Loader2, CreditCard, MessageCircle,
  ShieldCheck, Truck, CheckCircle2, Users, Plus, Minus, ArrowRight,
  Check, ChevronLeft, ChevronRight, X,
} from "lucide-react";
import { toast } from "sonner";
import { motion, AnimatePresence } from "framer-motion";
import { STORE } from "@/lib/storeInfo";

const DBProductPage = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { items, addItem, setIsOpen } = useCart();
  const [product, setProduct] = useState<DbProduct | null>(null);
  const [loading, setLoading] = useState(true);
  const [currentImg, setCurrentImg] = useState(0);
  const [selectedSize, setSelectedSize] = useState("");
  const [selectedColor, setSelectedColor] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [isLightboxOpen, setIsLightboxOpen] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState(0);
  const [showReviewForm, setShowReviewForm] = useState(false);

  const openLightbox = () => {
    setLightboxIndex(currentImg);
    setIsLightboxOpen(true);
  };

  const handleWriteReviewClick = () => {
    setShowReviewForm(true);
    const reviewElement = document.getElementById("reviews-section");
    if (reviewElement) {
      reviewElement.scrollIntoView({ behavior: "smooth" });
    }
  };
  const [similarProducts, setSimilarProducts] = useState<DbProduct[]>([]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
    const fetchProduct = async () => {
      setLoading(true);
      const numId = parseInt(id || "");
      if (!isNaN(numId)) {
        const foundBike = bikes.find(b => b.id === numId);
        if (foundBike) {
          const converted: DbProduct = {
            id: String(foundBike.id),
            name: foundBike.name,
            brand: foundBike.brand,
            category: foundBike.category,
            type: "bike",
            price: foundBike.price,
            original_price: foundBike.originalPrice,
            description: foundBike.description || `${foundBike.brand} ${foundBike.name} high-performance bicycle.`,
            images: foundBike.images?.length ? foundBike.images : [foundBike.image],
            specifications: foundBike.specifications || {
              "Wheel Size": foundBike.wheelSize,
              "Frame": foundBike.frameMaterial,
              "Groupset": foundBike.groupset,
              "Gears": foundBike.gears,
              "Brakes": foundBike.brakeType
            },
            stock_quantity: 5,
            stock_status: foundBike.stockStatus || "In Stock",
            tag: foundBike.tag,
            size: foundBike.size,
            color: foundBike.color,
            is_active: true,
            on_sale: Boolean(foundBike.originalPrice && foundBike.originalPrice > foundBike.price)
          };
          setProduct(converted);
          if (converted.size) setSelectedSize(String(converted.size).split(" / ")[0]);
          if (converted.color) setSelectedColor(String(converted.color).split(" / ")[0]);
          setLoading(false);
          return;
        }
      }

      try {
        const { data, error } = await supabase
          .from("db_products")
          .select("*")
          .eq("id", id)
          .eq("is_active", true) // unpublished products are not shown to customers
          .maybeSingle();

        if (error || !data) {
          toast.error("Product not found");
          navigate("/shop");
        } else {
          setProduct(data);
          if (data.size) setSelectedSize(String(data.size).split(" / ")[0]);
          if (data.color) setSelectedColor(String(data.color).split(" / ")[0]);
          // P03/P04 fix (docs/testing/e2e-repair-p03.md): fetch every other active product of the same
          // type (not just the first four Supabase happens to return) and rank them with the pure
          // `rankSimilarProducts` helper, which prefers the same sub-category, then the same brand, then
          // keyword overlap, falling back to any same-type product only once closer matches run out.
          const { data: sim } = await supabase
            .from("db_products")
            .select("*")
            .eq("type", data.type)
            .eq("is_active", true)
            .neq("id", data.id);
          setSimilarProducts(rankSimilarProducts(data, sim || [], 4));
        }
      } catch (e) {
        console.error(e);
        toast.error("Failed to load product");
        navigate("/shop");
      } finally {
        setLoading(false);
      }
    };
    if (id) fetchProduct();
  }, [id, navigate]);

  const isSizeAvailable = (s: string) => {
    if (!product || !product.variant_stock || Object.keys(product.variant_stock).length === 0) {
      return true;
    }
    const colors = product.color ? String(product.color).split(" / ").filter(Boolean) : [];
    if (colors.length === 0) {
      return (product.variant_stock[s] ?? 0) > 0;
    }
    if (selectedColor) {
      return (product.variant_stock[`${s} / ${selectedColor}`] ?? 0) > 0;
    }
    return colors.some(c => (product.variant_stock?.[`${s} / ${c}`] ?? 0) > 0);
  };

  const isColorAvailable = (c: string) => {
    if (!product || !product.variant_stock || Object.keys(product.variant_stock).length === 0) {
      return true;
    }
    const sizes = product.size ? String(product.size).split(" / ").filter(Boolean) : [];
    if (sizes.length === 0) {
      return (product.variant_stock[c] ?? 0) > 0;
    }
    if (selectedSize) {
      return (product.variant_stock[`${selectedSize} / ${c}`] ?? 0) > 0;
    }
    return sizes.some(s => (product.variant_stock?.[`${s} / ${c}`] ?? 0) > 0);
  };

  const selectedVariantKey = product
    ? resolveVariantKey(product.variant_stock, selectedSize || null, selectedColor || null)
    : null;

  const availableStock = product
    ? getAvailableStock(
        {
          is_active: product.is_active,
          stock_status: product.stock_status,
          stock_quantity: product.stock_quantity,
          variant_stock: product.variant_stock,
        },
        selectedVariantKey
      )
    : 0;

  const maxSelectableQuantity = availableStock === null ? 20 : Math.min(20, Math.max(0, availableStock));

  useEffect(() => {
    if (maxSelectableQuantity > 0 && quantity > maxSelectableQuantity) {
      setQuantity(maxSelectableQuantity);
    }
  }, [maxSelectableQuantity, quantity]);

  const isSelectedVariantInStock = () => {
    if (!product) return false;
    return availableStock === null || availableStock > 0;
  };

  // Safely normalize images array
  const images: string[] = useMemo(() => {
    if (!product) return [];
    const raw = product.images as unknown;
    if (Array.isArray(raw)) {
      return raw.filter((img) => typeof img === "string" && img.trim().length > 0);
    }
    if (typeof raw === "string" && raw.trim().length > 0) {
      const str = raw.trim();
      if (str.startsWith("[") && str.endsWith("]")) {
        try {
          const parsed = JSON.parse(str);
          if (Array.isArray(parsed)) return parsed.filter(Boolean);
        } catch {
          // ignore
        }
      }
      if (str.startsWith("{") && str.endsWith("}")) {
        const parts = str
          .slice(1, -1)
          .split(",")
          .map((p) => p.replace(/^"|"$/g, "").trim())
          .filter(Boolean);
        if (parts.length > 0) return parts;
      }
      return [str];
    }
    return [];
  }, [product]);

  // Safely parse specifications if it is JSON or object
  const specsObj = useMemo(() => {
    if (!product || !product.specifications) return {};
    const specs = product.specifications;
    if (typeof specs === "object" && !Array.isArray(specs)) {
      return specs;
    }
    if (typeof specs === "string") {
      try {
        const parsed = JSON.parse(specs);
        if (typeof parsed === "object" && !Array.isArray(parsed)) {
          return parsed;
        }
      } catch {
        // Fallback to empty if specifications JSON is invalid
      }
    }
    return {};
  }, [product]);

  const allSpecs = useMemo(() => Object.entries(specsObj), [specsObj]);

  const keyFeatures = useMemo(() => {
    const keyFeaturesEntry = allSpecs.find(([k]) => k === "Key Features");
    if (!keyFeaturesEntry) return [];
    const val = keyFeaturesEntry[1];
    if (typeof val === "string") {
      return val.split("|").map((f) => f.trim()).filter(Boolean);
    }
    if (Array.isArray(val)) {
      return val.map((f) => String(f).trim()).filter(Boolean);
    }
    return [];
  }, [allSpecs]);

  const specs = useMemo(() => allSpecs.filter(([k]) => k !== "Key Features"), [allSpecs]);

  const handleAddToCart = () => {
    if (!product || !product.id) return;
    const variantKey = resolveVariantKey(product.variant_stock, selectedSize || null, selectedColor || null);
    if (availableStock !== null) {
      if (availableStock <= 0) {
        toast.error("This item is currently out of stock.");
        return;
      }
      const lineId = makeLineId(product.id, variantKey);
      const existingQty = items.find((i) => i.lineId === lineId)?.quantity ?? 0;
      const remaining = availableStock - existingQty;
      if (remaining <= 0) {
        toast.error(`Only ${availableStock} unit${availableStock === 1 ? "" : "s"} available — already in your cart.`);
        setIsOpen(true);
        return;
      }
      if (quantity > remaining) {
        addItem(
          {
            productId: product.id,
            variantKey,
            name: product.name,
            brand: product.brand,
            image: images[0] || "",
            color: selectedColor || "Default",
            size: selectedSize || product.size || "One Size",
            price: product.price,
          },
          remaining
        );
        toast.info(`Added remaining ${remaining} unit${remaining === 1 ? "" : "s"} (max ${availableStock} available).`);
        return;
      }
    }
    addItem(
      {
        productId: product.id,
        variantKey,
        name: product.name,
        brand: product.brand,
        image: images[0] || "",
        color: selectedColor || "Default",
        size: selectedSize || product.size || "One Size",
        price: product.price,
      },
      quantity
    );
    toast.success(`${product.name} added to cart`);
  };

  if (loading) {
    return (
      <PageShell>
        <div className="flex items-center justify-center min-h-[60vh] text-muted-foreground">
          <Loader2 className="w-8 h-8 animate-spin mr-3" /> Loading product...
        </div>
      </PageShell>
    );
  }

  if (!product) return null;

  const sizes = product.size ? String(product.size).split(" / ") : [];

  const renderSpecValue = (val: unknown) => {
    if (val === null || val === undefined) return "";
    if (typeof val === "object") {
      return JSON.stringify(val);
    }
    return String(val);
  };

  const discount = product.original_price && product.original_price > product.price
    ? Math.round(((product.original_price - product.price) / product.price) * 100)
    : null;
  const categoryLabel = product.category || product.type || "Product";
  const typeLabel = product.type === "bike" ? "Bikes" : product.type === "component" ? "Components" : product.type === "apparel" ? "Apparels" : "Accessories";
  const viewAllLink = product.type === "bike" ? "/shop" : product.type === "component" ? "/components" : product.type === "apparel" ? "/apparels" : "/accessories";

  return (
    <PageShell>
      {/* Back nav */}
      <div className="container mx-auto px-4 md:px-6 pt-5">
        <button
          onClick={() => navigate(-1)}
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors cursor-pointer py-1 -my-1"
        >
          <ArrowLeft className="w-4 h-4" /> Back
        </button>
      </div>

      <div className="product-detail-page">
        <div className="product-detail-container">
          <div className="product-layout">

            {/* LEFT: Image gallery */}
            <div className={`product-media ${images.length <= 1 ? "no-thumbnails" : ""}`}>
              {images.length > 1 && (
                <div className="product-thumbnails">
                  {images.map((img, idx) => (
                    <div
                      key={idx}
                      onClick={() => setCurrentImg(idx)}
                      className={`product-thumbnail ${idx === currentImg ? "active" : ""}`}
                    >
                      <img src={img} alt={`View ${idx + 1}`} className="w-full h-full object-contain" />
                    </div>
                  ))}
                </div>
              )}

              <div
                onClick={openLightbox}
                className="product-image-stage relative overflow-hidden bg-[#fafafa] cursor-pointer"
              >
                {product.tag && (
                  <span className="absolute top-5 left-5 z-10 bg-[#111111] text-white text-[10px] font-heading font-black uppercase tracking-[0.15em] px-3.5 py-1.5 rounded-full">
                    {product.tag}
                  </span>
                )}
                {discount && (
                  <span className="absolute top-5 right-5 z-10 bg-primary text-white text-[11px] font-heading font-black px-3 py-1 rounded-md">
                    -{discount}%
                  </span>
                )}
                {images.length > 0 && images[currentImg] ? (
                  <AnimatePresence mode="wait">
                    <motion.div
                      key={currentImg}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.2 }}
                      className="w-full h-full flex items-center justify-center"
                    >
                      <TrimmedProductImage
                        src={images[currentImg]}
                        alt={product.name || "Product"}
                        className="product-main-image"
                      />
                    </motion.div>
                  </AnimatePresence>
                ) : (
                  <div className="w-full h-[500px] flex flex-col items-center justify-center text-[#ccc]">
                    <span className="text-[14px] font-heading font-black uppercase tracking-widest text-[#999] opacity-50">
                      No Image Available
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* RIGHT: Product info */}
            <div className="product-info">
              <div className="product-brand-row">
                <span className="product-category capitalize">{categoryLabel}</span>
              </div>

              <h1 className="product-title font-display uppercase">{product.name}</h1>

              <div className="product-price-row">
                <span className="product-price">₹{product.price.toLocaleString("en-IN")}</span>
                {product.original_price && product.original_price > product.price && (
                  <span className="text-xl text-[#999] line-through font-medium">
                    ₹{product.original_price.toLocaleString("en-IN")}
                  </span>
                )}
                <span
                  className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-heading font-bold uppercase tracking-wider ${product.stock_status === "In Stock" || product.stock_status === "In stock"
                    ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                    : product.stock_status === "1 left" || product.stock_status === "2 left" || product.stock_status === "3 left" || product.stock_status === "Limited Stock"
                      ? "bg-amber-50 text-amber-700 border border-amber-200 font-extrabold animate-pulse"
                      : product.stock_status === "Arriving Soon" || product.stock_status === "Available on Order"
                        ? "bg-sky-50 text-sky-700 border border-sky-200"
                        : "bg-red-50 text-red-700 border border-red-200"
                    }`}
                >
                  {product.stock_status === "1 left"
                    ? "Only 1 left in stock"
                    : product.stock_status === "2 left"
                      ? "Only 2 left in stock"
                      : product.stock_status === "3 left"
                        ? "Only 3 left in stock"
                        : product.stock_status || "In Stock"}
                </span>
              </div>

              {/* Purchase panel */}
              <div className="purchase-panel">
                {product.type === "bike" && (
                  <div className="emi-options-block">
                    <div className="emi-options-title">EMI Options Available</div>
                    <div className="emi-options-text">Final payment options shown at checkout.</div>
                  </div>
                )}

                <div className="product-options">
                  {sizes.length > 0 && (
                    <div className="option-group">
                      <span className="option-label block tracking-[0.25em]">S I Z E</span>
                      <div className="size-selector">
                        {sizes.map((s) => {
                          const available = isSizeAvailable(s);
                          return (
                            <button
                              key={s}
                              onClick={() => setSelectedSize(s)}
                              className={`size-button ${selectedSize === s ? "active" : ""} ${!available ? "opacity-40 line-through border-dashed" : ""
                                }`}
                            >
                              {s}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {((product.color || "").split(" / ").filter(Boolean)).length > 0 && (
                    <div className="option-group">
                      <span className="option-label block tracking-[0.25em]">C O L O R</span>
                      <div className="size-selector">
                        {(product.color || "").split(" / ").filter(Boolean).map((c) => {
                          const available = isColorAvailable(c);
                          return (
                            <button
                              key={c}
                              onClick={() => setSelectedColor(c)}
                              className={`size-button px-4 ${selectedColor === c ? "active" : ""} ${!available ? "opacity-40 line-through border-dashed" : ""
                                }`}
                            >
                              {c}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="option-group">
                    <span className="option-label block">Quantity</span>
                    <div className="quantity-selector">
                      <button
                        onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                        className="text-[#666] hover:bg-slate-50 transition-colors"
                      >
                        <Minus className="w-4 h-4 mx-auto" />
                      </button>
                      <span className="text-[#0b0f14] flex items-center justify-center">{quantity}</span>
                      <button
                        onClick={() => setQuantity((q) => Math.min(Math.max(1, maxSelectableQuantity), q + 1))}
                        disabled={maxSelectableQuantity > 0 && quantity >= maxSelectableQuantity}
                        className="text-[#666] hover:bg-slate-50 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                        aria-label="Increase quantity"
                      >
                        <Plus className="w-4 h-4 mx-auto" />
                      </button>
                    </div>
                  </div>

                  <div className="product-actions">
                    <button
                      className="add-to-cart-button transition-all cursor-pointer flex items-center justify-center hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed"
                      onClick={handleAddToCart}
                      disabled={!isSelectedVariantInStock()}
                    >
                      <ShoppingBag className="w-4 h-4 mr-2" />
                      {!isSelectedVariantInStock()
                        ? "Out of Stock"
                        : product.stock_status === "Arriving Soon"
                          ? "Pre-Order Now"
                          : product.stock_status === "Available on Order"
                            ? "Order on Request"
                            : "Add to Cart"}
                    </button>
                    <button
                      className="buy-now-button transition-all cursor-pointer flex items-center justify-center hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed"
                      onClick={handleAddToCart}
                      disabled={!isSelectedVariantInStock()}
                    >
                      <CreditCard className="w-4 h-4 mr-2" />
                      {!isSelectedVariantInStock()
                        ? "Out of Stock"
                        : product.stock_status === "Arriving Soon" || product.stock_status === "Available on Order" ? "Reserve Now" : "Buy Now"}
                    </button>
                  </div>
                  <button
                    className="enquire-now-button transition-all cursor-pointer flex items-center justify-center hover:bg-[#0b0f14] hover:text-white"
                    onClick={() => window.open(STORE.whatsappUrl(), "_blank")}
                  >
                    <MessageCircle className="w-4 h-4 mr-2" />
                    Enquire Now
                  </button>
                </div>

                <div className="product-trust-grid">
                  {[
                    { icon: <CreditCard className="w-4 h-4 text-primary" />, text: "Easy EMI Options" },
                    { icon: <Truck className="w-4 h-4 text-primary" />, text: "Free Chennai Delivery" },
                    { icon: <ShieldCheck className="w-4 h-4 text-primary" />, text: "Genuine Warranty" },
                    { icon: <CheckCircle2 className="w-4 h-4 text-primary" />, text: "Expert Assembly" },
                  ].map((item, i) => (
                    <div key={i} className="product-trust-item">
                      {item.icon}
                      <span>{item.text}</span>
                    </div>
                  ))}
                </div>
              </div>

              {product.description && (
                <p className="product-description">{product.description}</p>
              )}

              {/* Key Features (Trek/Cannondale style) */}
              {keyFeatures.length > 0 && (
                <div className="product-section features-section">
                  <h3 className="product-section-title">Key Features</h3>
                  <ul className="product-bullet-list" style={{ listStyle: "none", paddingLeft: 0 }}>
                    {keyFeatures.map((feature, i) => (
                      <li key={i} className="flex items-start gap-2.5 mb-2.5">
                        <span className="mt-0.5 flex-shrink-0 w-5 h-5 rounded-full bg-primary/10 flex items-center justify-center">
                          <Check className="w-3 h-3 text-primary" />
                        </span>
                        <span className="text-[14px] text-[#374151] leading-snug">{feature}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Specifications */}
              {specs.length > 0 && (
                <div className="product-section">
                  <h3 className="product-section-title">Specifications</h3>
                  <div className="product-spec-list">
                    {specs.map(([key, val]) => (
                      <div className="product-spec-row" key={key}>
                        <span className="product-spec-label">{key}</span>
                        <span className="product-spec-value">{renderSpecValue(val)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Dark promo section */}
      <section className="bg-[#111111] py-16 md:py-20 text-white overflow-hidden relative">
        <div className="absolute top-0 right-0 w-80 h-80 bg-primary/15 blur-[100px] -z-0" />
        <div className="container mx-auto px-4 md:px-6 relative z-10">
          <div className="max-w-3xl mx-auto text-center">
            <h2 className="text-[clamp(1.375rem,7.5vw,1.875rem)] md:text-4xl font-heading font-black uppercase tracking-tight mb-6">
              Designed For <span className="text-primary">Performance</span>
            </h2>
            <p className="text-[15px] text-white/75 leading-relaxed mb-10">
              Every detail of the {product.name} is crafted to enhance your riding experience. With a perfect blend
              of high-quality materials and innovative engineering, this product meets the demands of modern cyclists.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-8 text-left">
              {[
                { icon: <ShieldCheck className="w-8 h-8 text-primary mb-4" />, title: "Durability", desc: "Built to withstand the toughest conditions and ensure long-lasting reliability." },
                { icon: <CheckCircle2 className="w-8 h-8 text-primary mb-4" />, title: "Comfort", desc: "Ergonomically designed to provide maximum comfort during extensive rides." },
                { icon: <Users className="w-8 h-8 text-primary mb-4" />, title: "Tested", desc: "Rigorously tested by cycling professionals to guarantee top-tier performance." },
              ].map((item, i) => (
                <div key={i} className="bg-white/5 p-6 rounded-xl border border-white/10">
                  {item.icon}
                  <h3 className="font-heading font-bold text-lg uppercase tracking-wider mb-2">{item.title}</h3>
                  <p className="text-sm text-white/60">{item.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Customer Feedback */}
      <section className="bg-[#f9fafb] py-16 border-y border-[#edf0f3]">
        <div className="container mx-auto px-4 md:px-6 text-center">
          <div className="max-w-xl mx-auto">
            <Users className="w-10 h-10 text-primary/30 mx-auto mb-4" />
            <h2 className="text-2xl font-heading font-black text-[#111111] uppercase tracking-tight mb-3">
              Customer Feedback
            </h2>
            <p className="text-[14px] text-[#666666] mb-6 leading-relaxed font-body">
              Be the first to share your experience with the{" "}
              <span className="text-[#111111] font-semibold">{product.name}</span>.
            </p>
            <Button
              onClick={handleWriteReviewClick}
              variant="outline"
              className="border-2 border-[#111111] text-[#111111] hover:bg-[#111111] hover:text-white rounded-xl font-heading font-black uppercase text-xs tracking-wider px-7 h-11"
            >
              Write a Review
            </Button>
          </div>
        </div>
      </section>

      {/* Reviews */}
      <section id="reviews-section" className="container mx-auto px-4 md:px-6 py-12">
        <ReviewSection
          productId={product.id!}
          productName={product.name}
          showForm={showReviewForm}
          onShowFormChange={setShowReviewForm}
        />
      </section>


      {/* Similar Products */}
      {similarProducts.length > 0 && (
        <section className="container mx-auto px-4 md:px-6 py-14 md:py-20">
          <div className="flex items-center justify-center mb-10 relative">
            <h2 className="text-2xl md:text-3xl font-heading font-black text-[#111111] uppercase tracking-tight text-center">
              Similar {typeLabel} You'll Love
            </h2>
            <Link
              to={viewAllLink}
              className="absolute right-0 text-[12px] font-heading font-black text-primary uppercase tracking-widest flex items-center gap-1.5 hover:underline py-1 -my-1"
            >
              View All <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {similarProducts.map((p, i) => (
              <DbProductCard key={p.id} product={p} index={i} />
            ))}
          </div>
        </section>
      )}

      {/* Fullscreen Lightbox Modal */}
      <AnimatePresence>
        {isLightboxOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[9999] bg-white flex flex-col items-center justify-center p-4 md:p-8"
          >
            {/* Main Stage */}
            <div className="relative w-full max-w-6xl h-[65vh] flex items-center justify-center">
              <TrimmedProductImage
                src={images[lightboxIndex]}
                alt={product.name}
                className="max-h-full max-w-full w-auto h-auto object-contain"
                style={{ mixBlendMode: 'multiply' }}
                zoomOnDoubleClick={true}
              />
            </div>

            {/* Bottom Controls */}
            <div className="flex items-center justify-center gap-4 mt-8">
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  const newIdx = (lightboxIndex - 1 + images.length) % images.length;
                  setLightboxIndex(newIdx);
                  setCurrentImg(newIdx);
                }}
                className="w-12 h-12 rounded-full border border-gray-200 bg-white flex items-center justify-center text-gray-700 hover:bg-gray-50 hover:border-gray-300 transition-all shadow-sm cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setIsLightboxOpen(false);
                }}
                className="w-12 h-12 rounded-full border border-gray-200 bg-white flex items-center justify-center text-gray-700 hover:bg-gray-50 hover:border-gray-300 transition-all shadow-sm cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  const newIdx = (lightboxIndex + 1) % images.length;
                  setLightboxIndex(newIdx);
                  setCurrentImg(newIdx);
                }}
                className="w-12 h-12 rounded-full border border-gray-200 bg-white flex items-center justify-center text-gray-700 hover:bg-gray-50 hover:border-gray-300 transition-all shadow-sm cursor-pointer"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </PageShell>
  );
};

export default DBProductPage;
