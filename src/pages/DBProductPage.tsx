import { useEffect, useState, useMemo, useRef } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import PageShell from "@/components/PageShell";
import { supabase, DbProduct } from "@/lib/supabase";
import { bikes } from "@/data/bikes";
import { rankSimilarProducts } from "@/lib/similarProducts";
import { useCart } from "@/contexts/CartContext";
import { getAvailableStock, makeLineId, resolveVariantKey } from "@/lib/cart";
import ReviewSection from "@/components/ReviewSection";
import { DbProductCard, getPrimaryProductImage } from "@/components/DbProductCard";
import TrimmedProductImage from "@/components/TrimmedProductImage";
import ProductGallery from "@/components/product/ProductGallery";
import CycleModelViewer from "@/components/product/CycleModelViewer";
import { getBikeModelUrl } from "@/lib/bikeModels";
import ProductHighlights from "@/components/product/ProductHighlights";
import ProductSpecSheet from "@/components/product/ProductSpecSheet";
import BikeSizeFinder from "@/components/product/BikeSizeFinder";
import ProductFaq from "@/components/product/ProductFaq";
import StickyBuyBar from "@/components/product/StickyBuyBar";
import {
  ShoppingBag, ArrowLeft, Loader2, CreditCard,
  ShieldCheck, Truck, Wrench, Plus, Minus, ArrowRight,
  ChevronLeft, ChevronRight, X, Bell, Bike as BikeIcon, PenLine,
} from "lucide-react";
import WhatsAppIcon from "@/components/icons/WhatsAppIcon";
import { toast } from "sonner";
import { motion, AnimatePresence } from "framer-motion";
import { STORE } from "@/lib/storeInfo";
import { getProductBrand } from "@/lib/utils";
import {
  normalizeImages, normalizeSpecs, parseKeyFeatures, parseInTheBox, splitOptions, leadText,
  getProductProfile, buildSpecSections, pickHighlights, buildFaqs, bikeSizeRange, colourSwatch, pickComplementary,
} from "@/lib/productDetail";

const LOW_STOCK = new Set(["1 left", "2 left", "3 left", "Limited Stock"]);
const PREORDER = new Set(["Arriving Soon", "Available on Order"]);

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
  const [is3dModalOpen, setIs3dModalOpen] = useState(false);
  const [showReviewForm, setShowReviewForm] = useState(false);
  const [similarProducts, setSimilarProducts] = useState<DbProduct[]>([]);
  const [complementaryPool, setComplementaryPool] = useState<DbProduct[]>([]);
  const [showStickyBar, setShowStickyBar] = useState(false);
  const actionsRef = useRef<HTMLDivElement | null>(null);

  const openLightbox = () => {
    setLightboxIndex(currentImg);
    setIsLightboxOpen(true);
  };

  const handleWriteReviewClick = () => {
    setShowReviewForm(true);
    document.getElementById("reviews-section")?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
    setCurrentImg(0);
    setQuantity(1);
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
          setSelectedSize(data.size ? String(data.size).split(" / ")[0] : "");
          setSelectedColor(data.color ? String(data.color).split(" / ")[0] : "");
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

          // Cross-sell pool: accessories with real uploaded photos so "Complete the Ride" never renders empty boxes.
          if (data.type === "accessory") {
            setComplementaryPool((sim || []).filter((p) => Boolean(getPrimaryProductImage(p))));
          } else {
            const { data: acc } = await supabase
              .from("db_products")
              .select("*")
              .eq("type", "accessory")
              .eq("is_active", true);
            setComplementaryPool((acc || []).filter((p) => Boolean(getPrimaryProductImage(p))));
          }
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

  // Show the sticky buy bar only while the main buy buttons are scrolled out of view (above the viewport).
  useEffect(() => {
    const el = actionsRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([entry]) => {
      setShowStickyBar(!entry.isIntersecting && entry.boundingClientRect.top < 0);
    });
    io.observe(el);
    return () => io.disconnect();
    // `loading` too: the product is set while the page is still showing its spinner (similar products are
    // fetched before loading ends), so the buy buttons, and the ref, only exist after `loading` flips.
  }, [product, loading]);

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

  const inStock = Boolean(product) && (availableStock === null || availableStock > 0);

  useEffect(() => {
    setIs3dModalOpen(false);
  }, [id]);

  useEffect(() => {
    if (!is3dModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIs3dModalOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [is3dModalOpen]);

  const images = useMemo(() => normalizeImages(product?.images), [product]);
  const bikeModelUrl = useMemo(() => getBikeModelUrl(product), [product]);
  const allSpecs = useMemo(() => normalizeSpecs(product?.specifications), [product]);
  const keyFeatures = useMemo(() => parseKeyFeatures(allSpecs), [allSpecs]);
  const inTheBox = useMemo(() => parseInTheBox(allSpecs), [allSpecs]);
  const profile = useMemo(() => (product ? getProductProfile(product) : null), [product]);
  const specSections = useMemo(() => (profile ? buildSpecSections(allSpecs, profile) : []), [allSpecs, profile]);
  const highlights = useMemo(() => (profile ? pickHighlights(allSpecs, profile, keyFeatures) : []), [allSpecs, profile, keyFeatures]);
  const faqs = useMemo(() => (product && profile ? buildFaqs(product, profile, allSpecs) : []), [product, profile, allSpecs]);
  const complementary = useMemo(
    () => (profile ? pickComplementary(complementaryPool, profile.complementary, product?.id) : []),
    [complementaryPool, profile, product]
  );

  const handleAddToCart = () => {
    if (!product || !product.id) return;
    const variantKey = resolveVariantKey(product.variant_stock, selectedSize || null, selectedColor || null);
    const line = {
      productId: product.id,
      variantKey,
      name: product.name,
      brand: product.brand,
      image: images[0] || "",
      color: selectedColor || "Default",
      size: selectedSize || product.size || "One Size",
      price: product.price,
    };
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
        addItem(line, remaining);
        toast.info(`Added remaining ${remaining} unit${remaining === 1 ? "" : "s"} (max ${availableStock} available).`);
        return;
      }
    }
    addItem(line, quantity);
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

  if (!product || !profile) return null;

  const sizes = splitOptions(product.size);
  const colors = splitOptions(product.color);
  const brand = getProductBrand(product) || product.brand || "";
  const variantLabel = [selectedSize, selectedColor].filter(Boolean).join(" · ");
  const openWhatsApp = (text: string) => window.open(STORE.whatsappUrl(text), "_blank");
  const notifyText = `Hi Pro-Bikers, please let me know when the ${product.name}${variantLabel ? ` (${variantLabel})` : ""} is back in stock.`;

  const discount = product.original_price && product.original_price > product.price
    ? Math.round(((product.original_price - product.price) / product.original_price) * 100)
    : null;
  const categoryLabel = (product.category || product.type || "Product").replace(/[-_]/g, " ");
  const typeLabel = product.type === "bike" ? "Bikes" : product.type === "component" ? "Components" : product.type === "apparel" ? "Apparels" : "Accessories";
  const viewAllLink = product.type === "bike" ? "/shop" : product.type === "component" ? "/components" : product.type === "apparel" ? "/apparels" : "/accessories";
  const showBikeRanges = profile.showBikeSizeFinder && sizes.length > 0 && sizes.every((s) => bikeSizeRange(s));

  const stockText =
    product.stock_status === "1 left" ? "Only 1 left in stock"
      : product.stock_status === "2 left" ? "Only 2 left in stock"
        : product.stock_status === "3 left" ? "Only 3 left in stock"
          : product.stock_status || "In Stock";
  const stockTone = !inStock
    ? "bg-red-50 text-red-700 border-red-200"
    : LOW_STOCK.has(product.stock_status)
      ? "bg-amber-50 text-amber-700 border-amber-200"
      : PREORDER.has(product.stock_status)
        ? "bg-sky-50 text-sky-700 border-sky-200"
        : "bg-emerald-50 text-emerald-700 border-emerald-200";

  const addLabel = !inStock
    ? "Out of Stock"
    : product.stock_status === "Arriving Soon"
      ? "Pre-Order Now"
      : product.stock_status === "Available on Order"
        ? "Order on Request"
        : "Add to Cart";

  const trustItems = [
    { icon: <CreditCard className="w-4 h-4 text-primary" />, title: "Easy EMI", sub: "Options at checkout" },
    { icon: <Truck className="w-4 h-4 text-primary" />, title: "Free Chennai delivery", sub: "Within city limits" },
    { icon: <ShieldCheck className="w-4 h-4 text-primary" />, title: "Genuine warranty", sub: "Manufacturer backed" },
    { icon: <Wrench className="w-4 h-4 text-primary" />, title: "Expert assembly", sub: "Checked in our workshop" },
  ];

  return (
    <PageShell>
      <div className="bg-[#f6f8fa] text-[#0b0f14]">
        <div className="mx-auto w-full max-w-[1440px] px-[clamp(18px,3vw,48px)] pt-5">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <button
              onClick={() => navigate(-1)}
              className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors cursor-pointer py-1 -my-1"
            >
              <ArrowLeft className="w-4 h-4" /> Back
            </button>
            <nav aria-label="Breadcrumb" className="min-w-0 text-[12px] text-[#6b7280]">
              <ol className="flex flex-wrap items-center gap-1.5">
                <li><Link to={viewAllLink} className="underline-offset-2 hover:underline">{typeLabel}</Link></li>
                <li aria-hidden="true">/</li>
                <li className="capitalize">{categoryLabel}</li>
                <li aria-hidden="true" className="hidden sm:block">/</li>
                <li className="hidden sm:block max-w-[280px] truncate font-semibold text-[#0b0f14]" aria-current="page">{product.name}</li>
              </ol>
            </nav>
          </div>
        </div>

        <div className="mx-auto w-full max-w-[1440px] px-[clamp(18px,3vw,48px)] pt-5 pb-14 md:pb-20">
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:gap-12 xl:gap-16 items-start">
            {/* LEFT: gallery */}
            <div className="min-w-0 lg:sticky lg:top-[110px]">
              <ProductGallery
                images={images}
                current={Math.min(currentImg, Math.max(0, images.length - 1))}
                onSelect={setCurrentImg}
                onOpen={openLightbox}
                onOpen3d={() => setIs3dModalOpen(true)}
                productName={product.name}
                badge={product.tag || categoryLabel}
                discountPercent={discount}
                modelUrl={bikeModelUrl}
              />
            </div>

            {/* RIGHT: buy box */}
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#4b5563]">
                {[brand, categoryLabel].filter(Boolean).join(" · ")}
              </p>
              <h1 className="product-title font-display uppercase mt-2">{product.name}</h1>

              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                <span className="product-price">₹{product.price.toLocaleString("en-IN")}</span>
                {discount && (
                  <span className="text-lg text-[#9aa4b2] line-through">₹{product.original_price!.toLocaleString("en-IN")}</span>
                )}
                <span className={`inline-flex items-center rounded-full border px-3 py-1 text-[11px] font-heading font-bold uppercase tracking-wider ${stockTone}`}>
                  {inStock ? stockText : "Out of Stock"}
                </span>
              </div>
              {profile.showEmiNote && (
                <p className="mt-2 text-[12px] text-[#6b7280]">EMI options available · final payment options are shown at checkout.</p>
              )}

              {!inStock && (
                <div className="mt-5 rounded-2xl border border-[#f3c9a8] bg-[#fff6ef] p-4 sm:p-5">
                  <p className="text-[13px] text-[#9a3412]">
                    <span className="mr-2 inline-block h-2 w-2 rounded-full bg-[#ea580c] align-middle" />
                    <strong>{variantLabel ? `${variantLabel} is sold out` : "Currently sold out"}</strong>
                    <span className="text-[#9a3412]/80"> — we can tell you when it's back.</span>
                  </p>
                  <button
                    type="button"
                    onClick={() => openWhatsApp(notifyText)}
                    className="mt-3 inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#111111] px-5 text-[13px] font-semibold uppercase tracking-wider text-white transition-opacity hover:opacity-90 sm:w-auto"
                  >
                    <Bell className="h-4 w-4" /> Notify me on WhatsApp
                  </button>
                </div>
              )}

              <div className="product-options mt-6 space-y-5">
                {colors.length > 0 && (
                  <div>
                    <div className="mb-2.5 flex items-center justify-between gap-3">
                      <span className="option-label">Colour</span>
                      {selectedColor && <span className="text-[12px] text-[#6b7280]">{selectedColor}</span>}
                    </div>
                    <div className="flex flex-wrap gap-2.5">
                      {colors.map((c) => {
                        const available = isColorAvailable(c);
                        const swatch = colourSwatch(c);
                        const active = selectedColor === c;
                        return (
                          <button
                            key={c}
                            type="button"
                            onClick={() => setSelectedColor(c)}
                            aria-pressed={active}
                            className={`inline-flex min-h-[40px] items-center gap-2 rounded-full border bg-white py-1.5 pl-1.5 pr-4 text-[13px] transition-all ${
                              active ? "border-[#0b0f14] ring-1 ring-[#0b0f14]" : "border-[#d0d5dd] hover:border-[#9aa4b2]"
                            } ${!available ? "opacity-40 line-through border-dashed" : ""} ${!swatch ? "pl-4" : ""}`}
                          >
                            {swatch && (
                              <span aria-hidden="true" className="h-7 w-7 rounded-full ring-1 ring-black/10" style={{ background: swatch }} />
                            )}
                            {c}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {sizes.length > 0 && (
                  <div>
                    <div className="mb-2.5 flex items-center justify-between gap-3">
                      <span className="option-label">{profile.sizeLabel}</span>
                      {sizes.length === 1 && <span className="text-[12px] text-[#6b7280]">Only size</span>}
                    </div>
                    <div className={`grid gap-2.5 ${sizes.length <= 2 ? "grid-cols-2" : sizes.length === 3 ? "grid-cols-3" : "grid-cols-3 sm:grid-cols-4"}`}>
                      {sizes.map((s) => {
                        const available = isSizeAvailable(s);
                        const active = selectedSize === s;
                        const range = showBikeRanges ? bikeSizeRange(s) : null;
                        return (
                          <button
                            key={s}
                            type="button"
                            onClick={() => setSelectedSize(s)}
                            aria-pressed={active}
                            className={`flex min-h-[52px] flex-col items-center justify-center rounded-xl border px-2 py-2 text-center transition-all ${
                              active ? "border-[#0b0f14] bg-[#0b0f14] text-white" : "border-[#d0d5dd] bg-white text-[#0b0f14] hover:border-[#9aa4b2]"
                            } ${!available ? "opacity-40 line-through border-dashed" : ""}`}
                          >
                            <span className="text-[14px] font-semibold leading-tight break-words">{s}</span>
                            {range && (
                              <span className={`mt-0.5 text-[10px] ${active ? "text-white/70" : "text-[#6b7280]"}`}>
                                {range.min}–{range.max} cm
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {profile.showBikeSizeFinder && sizes.length > 1 && (
                  <BikeSizeFinder sizes={sizes} selectedSize={selectedSize} onRecommend={setSelectedSize} />
                )}

                <div className="flex items-center justify-between gap-4">
                  <span className="option-label">Quantity</span>
                  <div className="quantity-selector bg-white">
                    <button
                      onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                      className="text-[#666] hover:bg-slate-50 transition-colors"
                      aria-label="Decrease quantity"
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

                <div ref={actionsRef} className="product-actions !mt-6">
                  <button
                    className="add-to-cart-button transition-all cursor-pointer flex items-center justify-center hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed"
                    onClick={handleAddToCart}
                    disabled={!inStock}
                  >
                    <ShoppingBag className="w-4 h-4 mr-2" />
                    {addLabel}
                  </button>
                  <button
                    className="buy-now-button transition-all cursor-pointer flex items-center justify-center hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed"
                    onClick={handleAddToCart}
                    disabled={!inStock}
                  >
                    <CreditCard className="w-4 h-4 mr-2" />
                    {!inStock ? "Out of Stock" : PREORDER.has(product.stock_status) ? "Reserve Now" : "Buy Now"}
                  </button>
                </div>
                <div className={`grid gap-3 ${profile.kind === "bike" ? "sm:grid-cols-2" : ""}`}>
                  {profile.kind === "bike" && (
                    <button
                      type="button"
                      className="enquire-now-button !mt-0 transition-all cursor-pointer flex items-center justify-center"
                      onClick={() => openWhatsApp(`Hi Pro-Bikers, I'd like to book a test ride on the ${product.name}${selectedSize ? ` (size ${selectedSize})` : ""}.`)}
                    >
                      <BikeIcon className="w-4 h-4 mr-2" />
                      Book a test ride
                    </button>
                  )}
                  <button
                    className={`enquire-now-button transition-all cursor-pointer flex items-center justify-center hover:bg-[#0b0f14] hover:text-white !mt-0`}
                    onClick={() => window.open(STORE.whatsappUrl(), "_blank")}
                  >
                    <WhatsAppIcon className="w-4 h-4 mr-2 text-[#25D366]" />
                    Enquire Now
                  </button>
                </div>
              </div>

              <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 overflow-hidden rounded-2xl border border-[#e8edf2] bg-white">
                {trustItems.map((t, i) => (
                  <div
                    key={t.title}
                    className={`flex items-start gap-3 p-4 ${i > 0 ? "border-t border-[#eef2f6]" : ""} ${i === 1 ? "sm:border-t-0" : ""} ${i % 2 === 1 ? "sm:border-l" : ""}`}
                  >
                    <span className="mt-0.5">{t.icon}</span>
                    <span>
                      <span className="block text-[13px] font-semibold text-[#0b0f14]">{t.title}</span>
                      <span className="block text-[11px] text-[#6b7280]">{t.sub}</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      <ProductHighlights headline={profile.headline} lead={leadText(product.description)} highlights={highlights} />

      <ProductSpecSheet
        title={profile.specTitle}
        description={product.description}
        sections={specSections}
        keyFeatures={keyFeatures}
        inTheBox={inTheBox}
      />

      {complementary.length >= 2 && (
        <section className="mx-auto w-full max-w-[1440px] px-[clamp(18px,3vw,48px)] pb-14 md:pb-20">
          <div className="rounded-[28px] border border-[#e8edf2] bg-white p-5 sm:p-8">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-primary">Ride-ready extras</p>
            <h2 className="mt-2 uppercase leading-[0.95] tracking-tight text-[#0b0f14] text-[clamp(1.75rem,3.5vw,2.5rem)]">
              {profile.complementaryTitle}
            </h2>
            <p className="mt-2 max-w-xl text-[14px] text-[#4b5563]">
              Hand-picked from our store to go with your {profile.noun}.
            </p>
            <div className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {complementary.map((p, i) => (
                <DbProductCard key={p.id} product={p} index={i} />
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Similar products + service card */}
      <section className="mx-auto w-full max-w-[1440px] px-[clamp(18px,3vw,48px)] pb-14 md:pb-20">
        {similarProducts.length > 0 && (
          <div className="flex items-center justify-center mb-8 md:mb-10 relative min-h-[32px]">
            <h2 className="text-2xl md:text-3xl font-heading font-black text-[#111111] uppercase tracking-tight text-center pt-9 sm:pt-0 sm:px-28">
              Similar {typeLabel} You'll Love
            </h2>
            <Link
              to={viewAllLink}
              className="absolute right-0 top-0 sm:top-1/2 sm:-translate-y-1/2 sm:my-0 text-[12px] font-heading font-black text-primary uppercase tracking-widest flex items-center gap-1.5 hover:underline py-1 -my-1"
            >
              View All <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        )}
        {/* All ranked similar products (up to 4) in a full row; the ranking's 4th match used to be cut off. */}
        {similarProducts.length > 0 && (
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {similarProducts.map((p, i) => (
              <DbProductCard key={p.id} product={p} index={i} />
            ))}
          </div>
        )}
        {/* Service band beneath the row */}
        <aside
          className={`flex flex-col gap-6 rounded-[28px] bg-[#0b0f14] p-6 text-white sm:p-8 md:flex-row md:items-center md:justify-between md:gap-10 lg:px-10 ${
            similarProducts.length > 0 ? "mt-8 md:mt-10" : ""
          }`}
        >
          <div className="max-w-2xl">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-primary">{profile.service.eyebrow}</p>
            <h2 className="mt-3 uppercase leading-[0.98] tracking-tight text-[clamp(1.75rem,3vw,2.5rem)]">{profile.service.title}</h2>
            <p className="mt-3 text-[14px] leading-relaxed text-white/70">{profile.service.body}</p>
          </div>
          {profile.service.href ? (
            <Link
              to={profile.service.href}
              className="inline-flex h-12 flex-shrink-0 items-center justify-center rounded-xl bg-white px-6 text-[13px] font-heading font-black uppercase tracking-wider text-[#0b0f14] transition-opacity hover:opacity-90"
            >
              {profile.service.cta}
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => openWhatsApp(profile.service.whatsappText || "")}
              className="inline-flex h-12 flex-shrink-0 items-center justify-center gap-2 rounded-xl bg-white px-6 text-[13px] font-heading font-black uppercase tracking-wider text-[#0b0f14] transition-opacity hover:opacity-90"
            >
              <WhatsAppIcon className="h-4 w-4 text-[#25D366]" /> {profile.service.cta}
            </button>
          )}
        </aside>
      </section>

      {/* Reviews + FAQ */}
      <section className="border-t border-[#edf0f3] bg-[#f9fafb]">
        <div className="mx-auto grid w-full max-w-[1440px] grid-cols-1 gap-12 px-[clamp(18px,3vw,48px)] py-14 md:py-20 lg:grid-cols-2 lg:gap-16">
          <div id="reviews-section" className="min-w-0 scroll-mt-28">
            <ReviewSection
              productId={product.id!}
              productName={product.name}
              showForm={showReviewForm}
              onShowFormChange={setShowReviewForm}
            />
            {!showReviewForm && (
              <button
                type="button"
                onClick={handleWriteReviewClick}
                className="mt-5 inline-flex h-11 items-center gap-2 rounded-xl border-2 border-[#111111] px-6 text-[12px] font-heading font-black uppercase tracking-wider text-[#111111] transition-colors hover:bg-[#111111] hover:text-white"
              >
                <PenLine className="h-4 w-4" /> Write a review
              </button>
            )}
          </div>
          <ProductFaq items={faqs} />
        </div>
      </section>

      <StickyBuyBar
        visible={showStickyBar && !isLightboxOpen && !is3dModalOpen}
        name={product.name}
        price={product.price}
        summary={[selectedSize ? `Size: ${selectedSize}` : "", selectedColor].filter(Boolean).join(" · ")}
        ctaLabel={inStock ? (PREORDER.has(product.stock_status) ? "Reserve" : "Add to cart") : "Check Stock on WhatsApp"}
        onCta={inStock ? handleAddToCart : () => openWhatsApp(notifyText)}
      />

      {/* Fullscreen Lightbox Modal */}
      <AnimatePresence>
        {isLightboxOpen && images.length > 0 && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            role="dialog"
            aria-modal="true"
            aria-label={`${product.name} images`}
            className="fixed inset-0 z-[9999] bg-white flex flex-col items-center justify-center p-4 md:p-8"
          >
            <div className="relative w-full max-w-6xl h-[65vh] flex items-center justify-center">
              <TrimmedProductImage
                src={images[lightboxIndex]}
                alt={product.name}
                className="max-h-full max-w-full w-auto h-auto object-contain"
                style={{ mixBlendMode: 'multiply' }}
                zoomOnDoubleClick={true}
              />
            </div>

            <div className="flex items-center justify-center gap-4 mt-8">
              {images.length > 1 && (
                <button
                  aria-label="Previous image"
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
              )}
              <button
                aria-label="Close"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsLightboxOpen(false);
                }}
                className="w-12 h-12 rounded-full border border-gray-200 bg-white flex items-center justify-center text-gray-700 hover:bg-gray-50 hover:border-gray-300 transition-all shadow-sm cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
              {images.length > 1 && (
                <button
                  aria-label="Next image"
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
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Fullscreen 3D Model Modal */}
      <AnimatePresence>
        {is3dModalOpen && bikeModelUrl && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            role="dialog"
            aria-modal="true"
            aria-label={`${product.name} 3D view`}
            className="fixed inset-0 z-[9999] bg-white w-screen h-screen overflow-hidden"
          >
            <div className="relative w-full h-full">
              <CycleModelViewer
                modelUrl={bikeModelUrl}
                poster={images[currentImg] || images[0]}
                productName={product.name}
              />
            </div>

            <button
              type="button"
              aria-label="Close 3D view"
              onClick={(e) => {
                e.stopPropagation();
                setIs3dModalOpen(false);
              }}
              className="fixed bottom-6 left-1/2 -translate-x-1/2 z-10 w-12 h-12 rounded-full border border-gray-200 bg-white flex items-center justify-center text-gray-700 hover:bg-gray-50 hover:border-gray-300 transition-all shadow-sm cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </PageShell>
  );
};

export default DBProductPage;
