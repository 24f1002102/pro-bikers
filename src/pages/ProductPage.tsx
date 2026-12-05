import PageShell from "@/components/PageShell";
import ReviewSection from "@/components/ReviewSection";
import TrimmedProductImage from "@/components/TrimmedProductImage";
import { Button } from "@/components/ui/button";
import { useCart } from "@/contexts/CartContext";
import { useAuth } from "@/contexts/AuthContext";
import { bikes, Bike, bikeCategories } from "@/data/bikes";
import { BikeCard } from "@/components/BikeCard";
import { supabase, DbProduct } from "@/lib/supabase";
import { getAvailableStock, makeLineId, resolveVariantKey } from "@/lib/cart";
import { toast } from "sonner";
import {
  ShoppingBag,
  ArrowRight,
  ChevronRight,
  ChevronLeft,
  CheckCircle2,
  ShieldCheck,
  Truck,
  CreditCard,
  Users,
  Plus,
  Minus,
  X,
  Loader2,
} from "lucide-react";
import { useState, useMemo, useEffect } from "react";
import { Navigate, useNavigate, useParams, Link } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import { STORE } from "@/lib/storeInfo";
import WhatsAppIcon from "@/components/icons/WhatsAppIcon";

const ProductPage = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { items, addItem, setIsOpen } = useCart();
  const { user } = useAuth();

  const staticBike = useMemo(() => {
    const numId = parseInt(id || "0");
    return bikes.find((b) => b.id === numId || String(b.id) === id);
  }, [id]);

  const [dbBike, setDbBike] = useState<Bike | null>(null);
  // Start in the loading state when a DB fetch is coming, so the first render shows the spinner
  // instead of `<Navigate to="/shop">` (which used to fire before the fetch effect ran).
  const [loadingDb, setLoadingDb] = useState(!staticBike && !!id);
  // The real db_products UUID backing `dbBike`, kept separately because the Bike type's numeric `id` field
  // (used only for this file's internal bookkeeping below) is not a product identity.
  const [dbProductId, setDbProductId] = useState<string | null>(null);
  const [dbStockQuantity, setDbStockQuantity] = useState<number | null>(null);

  useEffect(() => {
    if (!staticBike && id) {
      const fetchDbBike = async () => {
        setLoadingDb(true);
        try {
          const { data, error } = await supabase
            .from("db_products")
            .select("*")
            .eq("id", id)
            .eq("is_active", true) // unpublished products are not shown to customers
            .maybeSingle();

          if (data && !error) {
            let bikeImages: string[] = [];
            if (Array.isArray(data.images)) {
              bikeImages = data.images.filter(Boolean);
            } else if (typeof data.images === "string" && data.images.trim()) {
              const str = data.images.trim();
              if (str.startsWith("[") && str.endsWith("]")) {
                try {
                  const parsed = JSON.parse(str);
                  if (Array.isArray(parsed)) bikeImages = parsed.filter(Boolean);
                } catch {
                  // ignore JSON parse error
                }
              } else if (str.startsWith("{") && str.endsWith("}")) {
                const parts = str
                  .slice(1, -1)
                  .split(",")
                  .map((p) => p.replace(/^"|"$/g, "").trim())
                  .filter(Boolean);
                if (parts.length > 0) bikeImages = parts;
              } else {
                bikeImages = [str];
              }
            }

            const converted: Bike = {
              // Not a real identity: this bike is addressed via `dbProductId` (the real UUID) below. The
              // numeric id only satisfies the Bike type for incidental bookkeeping (e.g. excluding this item
              // from the static similar-bikes list), which static bikes' positive ids never collide with.
              id: -1,
              name: data.name,
              brand: data.brand,
              price: data.price,
              originalPrice: data.original_price,
              category: data.category as Bike["category"],
              bikeType: data.category,
              wheelSize: data.specifications?.["Wheel Size"] || data.specifications?.["wheels"] || "700c",
              brakeType: data.specifications?.["Brakes"] || data.specifications?.["braking"] || "Disc Brakes",
              frameMaterial: data.specifications?.["Frame"] || data.specifications?.["frame"] || "Alloy",
              groupset: data.specifications?.["Groupset"] || data.specifications?.["drivetrain"] || "Shimano",
              gears: data.specifications?.["Gears"] || data.specifications?.["shifters"] || "16 Speed",
              color: data.color || "Standard",
              size: data.size || "M",
              image: bikeImages[0] || "",
              images: bikeImages,
              stockStatus: (data.stock_status || "In Stock") as Bike["stockStatus"],
              tag: data.tag,
              description: data.description,
              specifications: data.specifications,
              variant_stock: data.variant_stock,
              rating: 5,
              reviews: 3,
            };
            setDbBike(converted);
            setDbProductId(data.id || null);
            setDbStockQuantity(typeof data.stock_quantity === "number" ? data.stock_quantity : null);
          }
        } catch (e) {
          console.error(e);
        } finally {
          setLoadingDb(false);
        }
      };
      fetchDbBike();
    }
  }, [staticBike, id]);

  const bike = staticBike || dbBike;
  
  const images: string[] = useMemo(() => {
    if (!bike) return [];
    const raw = bike.images as unknown;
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
          // ignore parse error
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
    if (bike.image) return [bike.image];
    return [];
  }, [bike]);
  
  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedSize, setSelectedSize] = useState("");
  const [selectedColor, setSelectedColor] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [showStickyBar, setShowStickyBar] = useState(false);
  const [isLightboxOpen, setIsLightboxOpen] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState(0);
  const [showReviewForm, setShowReviewForm] = useState(false);

  const openLightbox = () => {
    setLightboxIndex(currentIndex);
    setIsLightboxOpen(true);
  };

  const handleWriteReviewClick = () => {
    setShowReviewForm(true);
    const reviewElement = document.getElementById("reviews-section");
    if (reviewElement) {
      reviewElement.scrollIntoView({ behavior: "smooth" });
    }
  };

  // Set default size, color and scroll to top once bike is loaded
  useEffect(() => {
    if (bike) {
      const sizes = (bike.size || "M").split(" / ");
      setSelectedSize(sizes[0]);
      const colors = (bike.color || "Standard").split(" / ");
      setSelectedColor(colors[0]);
      window.scrollTo({ top: 0, behavior: "instant" });
    }
  }, [bike, id]);

  const isSizeAvailable = (s: string) => {
    if (!bike || !bike.variant_stock || Object.keys(bike.variant_stock).length === 0) {
      return true;
    }
    const colors = (bike.color || "").split(" / ").filter(Boolean);
    if (colors.length === 0) {
      return (bike.variant_stock[s] ?? 0) > 0;
    }
    if (selectedColor) {
      return (bike.variant_stock[`${s} / ${selectedColor}`] ?? 0) > 0;
    }
    return colors.some(c => (bike.variant_stock?.[`${s} / ${c}`] ?? 0) > 0);
  };

  const isColorAvailable = (c: string) => {
    if (!bike || !bike.variant_stock || Object.keys(bike.variant_stock).length === 0) {
      return true;
    }
    const sizes = (bike.size || "").split(" / ").filter(Boolean);
    if (sizes.length === 0) {
      return (bike.variant_stock[c] ?? 0) > 0;
    }
    if (selectedSize) {
      return (bike.variant_stock[`${selectedSize} / ${c}`] ?? 0) > 0;
    }
    return sizes.some(s => (bike.variant_stock?.[`${s} / ${c}`] ?? 0) > 0);
  };

  const resolvedSizeForStock = bike
    ? selectedSize || (bike.size ? bike.size.split(" / ")[0] : "Standard")
    : null;
  const resolvedColorForStock = bike
    ? selectedColor || (bike.color ? bike.color.split(" / ")[0] : "Standard")
    : null;

  const availableStock = bike
    ? getAvailableStock(
        {
          is_active: true,
          stock_status: bike.stockStatus,
          stock_quantity: staticBike ? null : dbStockQuantity,
          variant_stock: bike.variant_stock,
        },
        resolveVariantKey(bike.variant_stock, resolvedSizeForStock, resolvedColorForStock)
      )
    : 0;

  const maxSelectableQuantity = availableStock === null ? 20 : Math.min(20, Math.max(0, availableStock));

  useEffect(() => {
    if (maxSelectableQuantity > 0 && quantity > maxSelectableQuantity) {
      setQuantity(maxSelectableQuantity);
    }
  }, [maxSelectableQuantity, quantity]);

  const isSelectedVariantInStock = () => {
    if (!bike) return false;
    return availableStock === null || availableStock > 0;
  };

  // Handle sticky purchase bar scroll trigger
  useEffect(() => {
    const handleScroll = () => {
      if (window.scrollY > 450) {
        setShowStickyBar(true);
      } else {
        setShowStickyBar(false);
      }
    };
    window.addEventListener("scroll", handleScroll);
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  const handleAddToCart = () => {
    if (!bike) return;
    if (staticBike || !dbProductId) {
      toast.error("This bike isn't available for online checkout yet. Please enquire via WhatsApp.");
      return;
    }
    const resolvedSize = selectedSize || (bike.size ? bike.size.split(" / ")[0] : "Standard");
    const resolvedColor = selectedColor || (bike.color ? bike.color.split(" / ")[0] : "Standard");
    const variantKey = resolveVariantKey(bike.variant_stock, resolvedSize, resolvedColor);

    if (availableStock !== null) {
      if (availableStock <= 0) {
        toast.error("This item is currently out of stock.");
        return;
      }
      const lineId = makeLineId(dbProductId, variantKey);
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
            productId: dbProductId,
            variantKey,
            name: bike.name,
            brand: bike.brand,
            image: bike.image || (images[0] || ""),
            color: resolvedColor,
            size: resolvedSize,
            price: bike.price,
          },
          remaining
        );
        toast.info(`Added remaining ${remaining} unit${remaining === 1 ? "" : "s"} (max ${availableStock} available).`);
        return;
      }
    }

    addItem(
      {
        productId: dbProductId,
        variantKey,
        name: bike.name,
        brand: bike.brand,
        image: bike.image || (images[0] || ""),
        color: resolvedColor,
        size: resolvedSize,
        price: bike.price,
      },
      quantity
    );
  };

  const handleBuyNow = () => {
    handleAddToCart();
  };

  const similarBikes = useMemo(() => {
    if (!bike) return [];
    return bikes
      .filter((b) => b.category === bike.category && b.id !== bike.id)
      .slice(0, 4);
  }, [bike]);

  const features = useMemo(() => {
    if (!bike) return [];
    if (bike.features && bike.features.length > 0) {
      return bike.features;
    }
    return [
      `Built with a lightweight and durable ${bike.frameMaterial} frame.`,
      `Smooth shifting powered by a ${bike.groupset} (${bike.gears}) groupset.`,
      `Highly reliable ${bike.brakeType} for absolute stopping control.`,
      `Fast-rolling ${bike.wheelSize} wheels optimized for traction and speed.`,
      `Professional high-standard assembly and fine-tuning completed by Pro-Bikers Chennai experts.`
    ];
  }, [bike]);

  const specifications = useMemo(() => {
    if (!bike) return [];
    const list: { label: string; value: string }[] = [];
    const addIfExist = (label: string, val: unknown) => {
      if (val !== null && val !== undefined) {
        if (typeof val === "object") {
          list.push({ label, value: JSON.stringify(val) });
        } else {
          list.push({ label, value: String(val) });
        }
      }
    };

    if (bike.specifications) {
      let specsObj = bike.specifications;
      if (typeof specsObj === "string") {
        try {
          specsObj = JSON.parse(specsObj);
        } catch {
          // ignore parse error
        }
      }
      if (typeof specsObj === "object" && specsObj !== null) {
        Object.entries(specsObj).forEach(([k, v]) => {
          addIfExist(k, v);
        });
      }
    } else {
      addIfExist("Intended Use", bike.bikeType);
      addIfExist("Wheel Size", bike.wheelSize);
      addIfExist("Braking System", bike.brakeType);
      addIfExist("Frame Material", bike.frameMaterial);
      addIfExist("Groupset", bike.groupset);
      addIfExist("Gears", bike.gears);
      addIfExist("Color", bike.color);
      addIfExist("Warranty", "Lifetime warranty on frame");
    }
    return list;
  }, [bike]);

  const components = useMemo(() => {
    if (!bike) return [];
    const list: { label: string; value: string }[] = [];
    const addIfExist = (label: string, val: unknown) => {
      if (val !== null && val !== undefined) {
        if (typeof val === "object") {
          list.push({ label, value: JSON.stringify(val) });
        } else {
          list.push({ label, value: String(val) });
        }
      }
    };

    if (bike.components) {
      let compsObj = bike.components;
      if (typeof compsObj === "string") {
        try {
          compsObj = JSON.parse(compsObj);
        } catch {
          // ignore parse error
        }
      }
      if (typeof compsObj === "object" && compsObj !== null) {
        Object.entries(compsObj).forEach(([k, v]) => {
          addIfExist(k, v);
        });
      }
    } else {
      addIfExist("Frame", `${bike.brand} custom ${(bike.frameMaterial || "alloy").toLowerCase()} frame`);
      addIfExist("Drivetrain", `${bike.groupset || "Shimano"} components`);
      addIfExist("Shifters", `${bike.gears || "16 Speed"} integrated gearing`);
      addIfExist("Brakes", bike.brakeType || "Disc Brakes");
      addIfExist("Wheels", `${bike.wheelSize || "700c"} double-wall alloy rims`);
    }
    return list;
  }, [bike]);

  if (loadingDb) {
    return (
      <PageShell>
        <div className="min-h-[60vh] flex items-center justify-center text-muted-foreground font-body">
          <Loader2 className="w-8 h-8 animate-spin text-primary mr-3" />
          Loading bike details...
        </div>
      </PageShell>
    );
  }

  if (!bike) return <Navigate to="/shop" />;

  const categoryLabel = (bike.category && bikeCategories.find((c) => c.key === bike.category)?.label) || bike.bikeType || "Bicycle";

  const stockStatus = bike.stockStatus || "In Stock";
  const discount = bike.originalPrice && bike.price && bike.originalPrice > bike.price
    ? Math.round(((bike.originalPrice - bike.price) / bike.originalPrice) * 100)
    : 0;

  return (
    <PageShell>
      <div className="product-detail-page">
        <div className="product-detail-container">

          {/* ── Main Two-Column Layout ── */}
          <div className="product-layout">
            
            {/* LEFT: Media Stage */}
             <div className={`product-media ${images.length <= 1 ? "no-thumbnails" : ""}`}>
              {/* Thumbnails */}
              {images.length > 1 && (
                <div className="product-thumbnails">
                  {images.map((img, idx) => (
                    <div
                      key={idx}
                      onClick={() => setCurrentIndex(idx)}
                      className={`product-thumbnail ${idx === currentIndex ? "active" : ""}`}
                    >
                      <img src={img} alt={`View ${idx + 1}`} />
                    </div>
                  ))}
                </div>
              )}

              {/* Main Image Stage */}
              <div 
                onClick={openLightbox}
                className="product-image-stage relative overflow-hidden bg-[#fafafa] cursor-pointer"
              >
                {bike.tag && (
                  <span className="absolute top-5 left-5 z-10 bg-[#111111] text-white text-[10px] font-heading font-black uppercase tracking-[0.15em] px-3.5 py-1.5 rounded-full">
                    {bike.tag}
                  </span>
                )}
                {discount > 0 && (
                  <span className="absolute top-5 right-5 z-10 bg-primary text-white text-[11px] font-heading font-black px-3 py-1 rounded-md">
                    -{discount}%
                  </span>
                )}
                {images.length > 0 && images[currentIndex] ? (
                  <AnimatePresence mode="wait">
                    <motion.div
                      key={currentIndex}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.2 }}
                      className="w-full h-full flex items-center justify-center"
                    >
                      <TrimmedProductImage
                        src={images[currentIndex]}
                        alt={bike.name || "Bike"}
                        className="product-main-image"
                        style={{ mixBlendMode: 'multiply' }}
                      />
                    </motion.div>
                  </AnimatePresence>
                ) : (
                  <div className="w-full h-[400px] flex items-center justify-center text-gray-400">
                    <span>No image available</span>
                  </div>
                )}
              </div>
            </div>

            {/* RIGHT: Product Info & Buy Box */}
            <div className="product-info">
              {/* 1. Brand / category badge */}
              <div className="product-brand-row">
                <span className="product-category">{categoryLabel}</span>
              </div>

              {/* 2. Product title */}
              <h1 className="product-title font-display uppercase">{bike.name}</h1>
              
              {/* 3. Price + stock badge */}
              <div className="product-price-row">
                <span className="product-price">₹{(bike.price || 0).toLocaleString("en-IN")}</span>
                {bike.originalPrice && bike.originalPrice > bike.price && (
                  <span className="text-xl text-[#999] line-through font-medium">
                    ₹{bike.originalPrice.toLocaleString("en-IN")}
                  </span>
                )}
                <span className="stock-badge">
                  {stockStatus}
                </span>
              </div>

              {/* PURCHASE PANEL */}
              <div className="purchase-panel">
                <div className="emi-options-block">
                  <div className="emi-options-title">EMI Options Available</div>
                  <div className="emi-options-text">
                    Final payment options shown at checkout.
                  </div>
                </div>

                <div className="product-options">
                  {((bike.size || "Standard").split(" / ").filter(Boolean)).length > 0 && (
                    <div className="option-group">
                      <span className="option-label block tracking-[0.25em]">S I Z E</span>
                      <div className="size-selector">
                        {(bike.size || "Standard").split(" / ").filter(Boolean).map((s) => {
                          const available = isSizeAvailable(s);
                          return (
                            <button
                              key={s}
                              onClick={() => setSelectedSize(s)}
                              className={`size-button ${selectedSize === s ? "active" : ""} ${
                                !available ? "opacity-40 line-through border-dashed" : ""
                              }`}
                            >
                              {s}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {((bike.color || "Standard").split(" / ").filter(Boolean)).length > 0 && (
                    <div className="option-group">
                      <span className="option-label block tracking-[0.25em]">C O L O R</span>
                      <div className="size-selector">
                        {(bike.color || "Standard").split(" / ").filter(Boolean).map((c) => {
                          const available = isColorAvailable(c);
                          return (
                            <button
                              key={c}
                              onClick={() => setSelectedColor(c)}
                              className={`size-button px-4 ${selectedColor === c ? "active" : ""} ${
                                !available ? "opacity-40 line-through border-dashed" : ""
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
                        onClick={() => setQuantity(prev => Math.max(1, prev - 1))}
                        className="text-[#666] hover:bg-slate-50 transition-colors"
                      >
                        <Minus className="w-4 h-4 mx-auto" />
                      </button>
                      <span className="text-[#0b0f14] flex items-center justify-center">
                        {quantity}
                      </span>
                      <button
                        onClick={() => setQuantity(prev => Math.min(Math.max(1, maxSelectableQuantity), prev + 1))}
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
                      <ShoppingBag className="w-4.5 h-4.5 mr-2" />
                      {!isSelectedVariantInStock() ? "Out of Stock" : "Add to Cart"}
                    </button>
                    <button
                      className="buy-now-button transition-all cursor-pointer flex items-center justify-center hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed"
                      onClick={handleBuyNow}
                      disabled={!isSelectedVariantInStock()}
                    >
                      <CreditCard className="w-4.5 h-4.5 mr-2" />
                      {!isSelectedVariantInStock() ? "Out of Stock" : "Buy Now"}
                    </button>
                  </div>
                  <button
                    className="enquire-now-button transition-all cursor-pointer flex items-center justify-center hover:bg-[#0b0f14] hover:text-white"
                    onClick={() => window.open(STORE.whatsappUrl(), "_blank")}
                  >
                    <WhatsAppIcon className="w-4 h-4 mr-2 text-[#25D366]" />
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

              {/* 4. Short description */}
              <p className="product-description">
                {bike.description || `The ${bike.name} is engineered to deliver peak performance. Combining a robust ${(bike.frameMaterial || "alloy").toLowerCase()} frame with a premium ${bike.groupset || "Shimano"} drivetrain, it provides an exceptionally responsive and comfortable ride on every journey.`}
              </p>

              {/* 5. FEATURES */}
              <div className="product-section features-section">
                <h3 className="product-section-title">Features</h3>
                <ul className="product-bullet-list">
                  {features.map((feature, i) => (
                    <li key={i}>{feature}</li>
                  ))}
                </ul>
              </div>

              {/* 6. SPECIFICATIONS */}
              <div className="product-section">
                <h3 className="product-section-title">Specifications</h3>
                <div className="product-spec-list">
                  {specifications.map((spec, i) => (
                    <div className="product-spec-row" key={i}>
                      <span className="product-spec-label">{spec.label}</span>
                      <span className="product-spec-value">{spec.value}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* 7. COMPONENTS */}
              {components.length > 0 && (
                <div className="product-section">
                  <h3 className="product-section-title">Components</h3>
                  <div className="product-spec-list">
                    {components.map((comp, i) => (
                      <div className="product-spec-row" key={i}>
                        <span className="product-spec-label">{comp.label}</span>
                        <span className="product-spec-value">{comp.value}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}


            </div>
          </div>
        </div>
      </div>

      {/* ── Rider Fit Section ── */}
      <section className="bg-[#111111] py-16 md:py-20 text-white overflow-hidden relative">
        <div className="absolute top-0 right-0 w-80 h-80 bg-primary/15 blur-[100px] -z-0" />
        <div className="container mx-auto px-4 md:px-6 relative z-10">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-14 items-center">
            <div>
              <h2 className="text-3xl md:text-4xl font-heading font-black uppercase tracking-tight mb-8">
                Is this bike right <br /> <span className="text-primary">for you?</span>
              </h2>
              <div className="space-y-5">
                {[
                  { label: "Best For", val: `Performance ${(bike.bikeType || "cycling").toLowerCase()} riding, fitness, and daily exploration.` },
                  { label: "Rider Type", val: "Enthusiasts seeking a balanced blend of speed, comfort, and reliability." },
                  { label: "Terrain", val: "Optimized for road, tarmac, and light gravel paths depending on tire choice." },
                ].map((item, i) => (
                  <div key={i} className="flex gap-4">
                    <div className="w-1 h-auto bg-primary rounded-full flex-shrink-0" />
                    <div>
                      <span className="block text-[11px] font-heading font-black text-primary uppercase tracking-widest mb-1">
                        {item.label}
                      </span>
                      <p className="text-[15px] text-white/75 leading-relaxed">{item.val}</p>
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-10 flex flex-col sm:flex-row gap-3">
                <Button className="bg-primary text-white hover:bg-primary/90 h-12 rounded-xl font-heading font-black uppercase text-xs tracking-wider px-7">
                  Talk to a sizing pro
                </Button>
                <Button
                  className="view-fit-guide-button h-12 rounded-xl font-heading font-black uppercase text-xs tracking-wider px-7 transition-colors"
                >
                  View Fit Guide
                </Button>
              </div>
            </div>

            <div className="bg-white/5 backdrop-blur-xl border border-white/10 p-8 rounded-2xl">
              <h3 className="text-base font-heading font-black uppercase tracking-widest mb-6 border-b border-white/10 pb-3">
                Quick Size Guide
              </h3>
              <div className="space-y-5">
                {[
                  { size: "M", range: "168 – 178 cm" },
                  { size: "L", range: "178 – 188 cm" },
                  { size: "XL", range: "188 – 198 cm" },
                ].map((row) => (
                  <div key={row.size} className="flex justify-between items-center">
                    <span className="text-xl font-black text-primary">{row.size}</span>
                    <span className="text-white/50 text-sm">Height: {row.range}</span>
                  </div>
                ))}
                <div className="pt-4 border-t border-white/10">
                  <p className="text-[11px] text-white/35 italic leading-relaxed">
                    *Recommendations vary based on inseam and reach. Contact Pro-Bikers for biometric fitment.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── Rider Feedback ── */}
      <section className="bg-[#f9fafb] py-16 border-y border-[#edf0f3]">
        <div className="container mx-auto px-4 md:px-6 text-center">
          <div className="max-w-xl mx-auto">
            <Users className="w-10 h-10 text-primary/30 mx-auto mb-4" />
            <h2 className="text-2xl font-heading font-black text-[#111111] uppercase tracking-tight mb-3">
              Rider Feedback
            </h2>
            <p className="text-[14px] text-[#666666] mb-6 leading-relaxed font-body">
              Be the first to share your experience with the{" "}
              <span className="text-[#111111] font-semibold">{bike.name}</span>.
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

      {/* ── Reviews ── */}
      <section id="reviews-section" className="container mx-auto px-4 md:px-6 py-12 border-t border-border">
        <ReviewSection
          productId={dbProductId ?? String(bike.id)}
          productName={bike.name}
          showForm={showReviewForm}
          onShowFormChange={setShowReviewForm}
        />
      </section>


      {/* ── Similar Products ── */}
      {similarBikes.length > 0 && (
        <section className="container mx-auto px-4 md:px-6 py-14 md:py-20">
          <div className="flex items-center justify-center mb-10 relative">
            <h2 className="text-2xl md:text-3xl font-heading font-black text-[#111111] uppercase tracking-tight text-center">
              Similar Bikes You'll Love
            </h2>
            <Link
              to="/shop"
              className="absolute right-0 text-[12px] font-heading font-black text-primary uppercase tracking-widest flex items-center gap-1.5 hover:underline py-1 -my-1"
            >
              View All <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {similarBikes.map((sb, i) => (
              <BikeCard key={sb.id} bike={sb} index={i} layout="left" onAddItem={addItem} />
            ))}
          </div>
        </section>
      )}

      {/* ── Sticky Bottom Cart Bar ── */}
      <AnimatePresence>
        {showStickyBar && (
          <motion.div
            initial={{ y: 80, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 80, opacity: 0 }}
            transition={{ duration: 0.3, ease: "easeOut" }}
            className="sticky-cart-bar"
          >
            <div className="sticky-product-info">
              <img src={bike.image || (images[0] || "")} alt={bike.name} />
              <div>
                <span className="sticky-product-name block">{bike.name}</span>
                <span className="sticky-product-brand block">{bike.brand}</span>
              </div>
            </div>

            <div className="sticky-actions">
              {/* Size Selector in Sticky Bar */}
              <div className="flex items-center gap-2 mr-2 sticky-size">
                <span className="text-[11px] font-semibold uppercase text-[#666] tracking-wider hidden md:inline">Size:</span>
                <span className="bg-[#f0f4f8] text-[#0b0f14] text-xs font-semibold px-3 py-1.5 rounded-lg border border-[#e5eaf0]">
                  {selectedSize || (bike.size ? bike.size.split(" / ")[0] : "Standard")}
                </span>
              </div>

              {/* Quantity Selector in Sticky Bar */}
              <div className="hidden md:flex items-center border border-[#e5eaf0] rounded-xl bg-white p-0.5 mr-2 sticky-quantity">
                <button
                  onClick={() => setQuantity(prev => Math.max(1, prev - 1))}
                  className="w-7 h-7 flex items-center justify-center text-[#666] hover:bg-slate-50 rounded-lg transition-colors"
                >
                  <Minus className="w-3" />
                </button>
                <span className="w-8 text-center font-semibold text-xs text-[#0b0f14]">
                  {quantity}
                </span>
                <button
                  onClick={() => setQuantity(prev => prev + 1)}
                  className="w-7 h-7 flex items-center justify-center text-[#666] hover:bg-slate-50 rounded-lg transition-colors"
                >
                  <Plus className="w-3" />
                </button>
              </div>

              <div className="flex items-center gap-3">
                <span className="text-sm font-semibold text-[#0b0f14] mr-1 sticky-price">
                  ₹{(bike.price || 0).toLocaleString("en-IN")}
                </span>
                <Button
                  onClick={handleAddToCart}
                  className="sticky-add-to-cart bg-[#0b0f14] text-white hover:bg-primary h-11 text-xs tracking-wider px-6 shadow-md"
                >
                  <ShoppingBag className="w-4 h-4 mr-1.5" />
                  Add to Cart
                </Button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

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
                alt={bike.name}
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
                  setCurrentIndex(newIdx);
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
                  setCurrentIndex(newIdx);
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

export default ProductPage;