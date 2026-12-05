import PageShell from "@/components/PageShell";
import ProductQueryForm from "@/components/ProductQueryForm";
import ReviewSection from "@/components/ReviewSection";
import { Button } from "@/components/ui/button";
import { useCart } from "@/contexts/CartContext";
import { products } from "@/data/products";
import { ProductCard } from "@/components/ProductCard";
import TrimmedProductImage from "@/components/TrimmedProductImage";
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
} from "lucide-react";
import { useState, useMemo, useEffect } from "react";
import WhatsAppIcon from "@/components/icons/WhatsAppIcon";
import { Navigate, useNavigate, useParams, Link } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import { toast } from "sonner";
import { STORE } from "@/lib/storeInfo";

const ApparelAccessoryPage = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const { addItem } = useCart();

  const product = products.find((p) => p.id === parseInt(id || "0"));
  const images: string[] = product?.images?.length ? product.images : product?.image ? [product.image] : [""];
  
  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedSize, setSelectedSize] = useState("");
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

  // Set default size and scroll to top once product is loaded
  useEffect(() => {
    if (product) {
      const sizes = (product.size || "Standard").split(" / ");
      setSelectedSize(sizes[0]);
      window.scrollTo({ top: 0, behavior: "instant" });
    }
  }, [product, id]);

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
    if (!product) return;
    // This legacy static catalogue (src/data/products.ts) carries no database UUID, so it can never be
    // ordered through the server-validated checkout. In practice this route is unreachable (the list is
    // always empty, see the Navigate above), but the guard is kept explicit rather than silently adding an
    // item with a fabricated id.
    toast.error("This item isn't available for online checkout yet. Please enquire via WhatsApp.");
  };

  const handleBuyNow = () => {
    handleAddToCart();
  };

  const similarProducts = useMemo(() => {
    if (!product) return [];
    return products
      .filter((p) => p.category === product.category && p.id !== product.id)
      .slice(0, 4);
  }, [product]);

  const features = useMemo(() => {
    if (!product) return [];
    return product.features || [
      "Premium quality materials for enhanced durability.",
      "Optimized design for professional and amateur use.",
      "Tested under rigorous conditions for reliable performance.",
      "Backed by manufacturer warranty."
    ];
  }, [product]);

  const specifications = useMemo(() => {
    if (!product) return [];
    const list: { label: string; value: string }[] = [];
    if (product.specifications) {
      Object.entries(product.specifications).forEach(([k, v]) => {
        list.push({ label: k, value: v as string });
      });
    }
    return list;
  }, [product]);

  if (!product) return <Navigate to="/shop" />;

  const categoryLabel = product.category.replace(/-/g, ' ');
  const stockStatus = product.stockStatus || "In Stock";
  const discount = product.originalPrice
    ? Math.round(((product.originalPrice - product.price) / product.originalPrice) * 100)
    : 0;

  return (
    <PageShell>
      <div className="product-detail-page">
        <div className="product-detail-container">

          {/* ── Main Two-Column Layout ── */}
          <div className="product-layout">
            
            {/* LEFT: Media Stage */}
            <div className={`product-media ${images.length <= 1 ? "no-thumbnails" : ""}`}>
              {/* Main Image Stage */}
              <div 
                onClick={openLightbox}
                className="product-image-stage relative overflow-hidden bg-[#fafafa] cursor-pointer"
              >
                {product.tag && (
                  <span className="absolute top-5 left-5 z-10 bg-[#111111] text-white text-[10px] font-heading font-black uppercase tracking-[0.15em] px-3.5 py-1.5 rounded-full">
                    {product.tag}
                  </span>
                )}
                {discount > 0 && (
                  <span className="absolute top-5 right-5 z-10 bg-primary text-white text-[11px] font-heading font-black px-3 py-1 rounded-md">
                    -{discount}%
                  </span>
                )}
                <AnimatePresence mode="wait">
                  {images[currentIndex] ? (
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
                        alt={product.name}
                        className="product-main-image"
                        style={{ mixBlendMode: 'multiply' }}
                      />
                    </motion.div>
                  ) : (
                    <motion.div
                      key={currentIndex}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.2 }}
                      className="w-full h-[500px] flex flex-col items-center justify-center text-[#ccc]"
                    >
                      <span className="text-[14px] font-heading font-black uppercase tracking-widest text-[#999] opacity-50 mb-2">Product Image</span>
                      <span className="text-[14px] font-heading font-black uppercase tracking-widest text-[#999] opacity-50">Not Available</span>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>

            {/* RIGHT: Product Info & Buy Box */}
            <div className="product-info">
              {/* 1. Brand / category badge */}
              <div className="product-brand-row">
                <span className="product-category">{categoryLabel}</span>
              </div>

              {/* 2. Product title */}
              <h1 className="product-title font-display uppercase">{product.name}</h1>
              
              {/* 3. Price + stock badge */}
              <div className="product-price-row">
                <span className="product-price">₹{product.price.toLocaleString("en-IN")}</span>
                {product.originalPrice && (
                  <span className="text-xl text-[#999] line-through font-medium">
                    ₹{product.originalPrice.toLocaleString("en-IN")}
                  </span>
                )}
                <span className="stock-badge">
                  {stockStatus}
                </span>
              </div>

              {/* PURCHASE PANEL */}
              <div className="purchase-panel">
                <div className="product-options">
                  <div className="option-group">
                    <span className="option-label block tracking-[0.25em]">S I Z E</span>
                    <div className="size-selector">
                      {(product.size || "Standard").split(" / ").map((s) => (
                        <button
                          key={s}
                          onClick={() => setSelectedSize(s)}
                          className={`size-button ${selectedSize === s ? "active" : ""}`}
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  </div>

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
                        onClick={() => setQuantity(prev => prev + 1)}
                        className="text-[#666] hover:bg-slate-50 transition-colors"
                      >
                        <Plus className="w-4 h-4 mx-auto" />
                      </button>
                    </div>
                  </div>

                  <div className="product-actions">
                    <button
                      className="add-to-cart-button transition-all cursor-pointer flex items-center justify-center hover:opacity-90"
                      onClick={handleAddToCart}
                    >
                      <ShoppingBag className="w-4.5 h-4.5 mr-2" />
                      Add to Cart
                    </button>
                    <button
                      className="buy-now-button transition-all cursor-pointer flex items-center justify-center hover:opacity-90"
                      onClick={handleBuyNow}
                    >
                      <CreditCard className="w-4.5 h-4.5 mr-2" />
                      Buy Now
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
                    { icon: <Truck className="w-4 h-4 text-primary" />, text: "Fast Delivery" },
                    { icon: <ShieldCheck className="w-4 h-4 text-primary" />, text: "Genuine Product" },
                    { icon: <CheckCircle2 className="w-4 h-4 text-primary" />, text: "Quality Checked" },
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
                {product.description}
              </p>

              {/* 5. FEATURES */}
              {features.length > 0 && (
                <div className="product-section features-section">
                  <h3 className="product-section-title">Features</h3>
                  <ul className="product-bullet-list">
                    {features.map((feature, i) => (
                      <li key={i}>{feature}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* 6. SPECIFICATIONS */}
              {specifications.length > 0 && (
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
              )}

            </div>
          </div>
        </div>
      </div>

      {/* ── Product Insights Section ── */}
      <section className="bg-[#111111] py-16 md:py-20 text-white overflow-hidden relative">
        <div className="absolute top-0 right-0 w-80 h-80 bg-primary/15 blur-[100px] -z-0" />
        <div className="container mx-auto px-4 md:px-6 relative z-10">
          <div className="max-w-3xl mx-auto text-center">
            <h2 className="text-[clamp(1.375rem,7.5vw,1.875rem)] md:text-4xl font-heading font-black uppercase tracking-tight mb-6">
              Designed For <span className="text-primary">Performance</span>
            </h2>
            <p className="text-[15px] text-white/75 leading-relaxed mb-10">
              Every detail of the {product.name} is crafted to enhance your riding experience. With a perfect blend of high-quality materials and innovative engineering, this product meets the demands of modern cyclists. 
            </p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-8 text-left">
              <div className="bg-white/5 p-6 rounded-xl border border-white/10">
                <ShieldCheck className="w-8 h-8 text-primary mb-4" />
                <h3 className="font-heading font-bold text-lg uppercase tracking-wider mb-2">Durability</h3>
                <p className="text-sm text-white/60">Built to withstand the toughest conditions and ensure long-lasting reliability.</p>
              </div>
              <div className="bg-white/5 p-6 rounded-xl border border-white/10">
                <CheckCircle2 className="w-8 h-8 text-primary mb-4" />
                <h3 className="font-heading font-bold text-lg uppercase tracking-wider mb-2">Comfort</h3>
                <p className="text-sm text-white/60">Ergonomically designed to provide maximum comfort during extensive rides.</p>
              </div>
              <div className="bg-white/5 p-6 rounded-xl border border-white/10">
                <Users className="w-8 h-8 text-primary mb-4" />
                <h3 className="font-heading font-bold text-lg uppercase tracking-wider mb-2">Tested</h3>
                <p className="text-sm text-white/60">Rigorously tested by cycling professionals to guarantee top-tier performance.</p>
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

      {/* ── Reviews ── */}
      <section id="reviews-section" className="container mx-auto px-4 md:px-6 py-12 border-t border-border">
        <ReviewSection 
          productId={String(product.id)} 
          productName={product.name} 
          showForm={showReviewForm}
          onShowFormChange={setShowReviewForm}
        />
      </section>

      {/* ── Product Query Form ── */}
      <section className="container mx-auto px-4 md:px-6 py-12">
        <ProductQueryForm productId={product.id} productName={product.name} />
      </section>

      {/* ── Similar Products ── */}
      {similarProducts.length > 0 && (
        <section className="container mx-auto px-4 md:px-6 py-14 md:py-20">
          <div className="flex items-center justify-center mb-10 relative">
            <h2 className="text-2xl md:text-3xl font-heading font-black text-[#111111] uppercase tracking-tight text-center">
              Similar {product.type === "apparel" ? "Apparel" : "Accessories"}
            </h2>
            <Link
              to={`/${product.type === "apparel" ? "apparels" : "accessories"}?category=${product.category}`}
              className="absolute right-0 text-[12px] font-heading font-black text-primary uppercase tracking-widest flex items-center gap-1.5 hover:underline py-1 -my-1"
            >
              View All <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {similarProducts.map((p, i) => (
              <ProductCard key={p.id} product={p} index={i} onAddItem={addItem} />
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
              {product.image ? (
                <img src={product.image} alt={product.name} />
              ) : (
                <div className="w-[50px] h-[50px] bg-[#fafafa] flex items-center justify-center border border-[#eee] rounded-md mr-3">
                  <span className="text-[8px] text-[#ccc] font-bold uppercase">No Img</span>
                </div>
              )}
              <div>
                <span className="sticky-product-name block">{product.name}</span>
                <span className="sticky-product-brand block">{product.brand}</span>
              </div>
            </div>

            <div className="sticky-actions">
              {/* Size Selector in Sticky Bar */}
              <div className="flex items-center gap-2 mr-2 sticky-size">
                <span className="text-[11px] font-semibold uppercase text-[#666] tracking-wider hidden md:inline">Size:</span>
                <span className="bg-[#f0f4f8] text-[#0b0f14] text-xs font-semibold px-3 py-1.5 rounded-lg border border-[#e5eaf0]">
                  {selectedSize || (product.size ? product.size.split(" / ")[0] : "Standard")}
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
                  ₹{product.price.toLocaleString("en-IN")}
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

export default ApparelAccessoryPage;
