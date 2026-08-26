import Header from "@/components/Header";
import Footer from "@/components/Footer";
import WhatsAppButton from "@/components/WhatsAppButton";
import HomeHero from "@/components/home/HomeHero";
import TrustBar from "@/components/home/TrustBar";
import HotDealsGrid from "@/components/home/HotDealsGrid";
import ShopByCategory from "@/components/home/ShopByCategory";
import FeaturedBrands from "@/components/home/FeaturedBrands";
import NewArrivalsGrid from "@/components/home/NewArrivalsGrid";
import StoreShowcaseSection from "@/components/home/StoreShowcaseSection";
import WhyChoose from "@/components/home/WhyChoose";
import CustomerTestimonials from "@/components/home/CustomerTestimonials";
import ContactCardsSection from "@/components/home/ContactCardsSection";
import { motion } from "framer-motion";

const Index = () => {
  const revealProps = {
    initial: { opacity: 0, y: 20 },
    whileInView: { opacity: 1, y: 0 },
    viewport: { once: true, margin: "-100px" },
    transition: { duration: 0.5, ease: "easeOut" as const }
  };

  return (
    <div className="min-h-screen bg-white">
      <Header />
      <main>
        {/* 1. Hero Section (Image 2: Content + Right Floating White Contact Cards) */}
        <HomeHero />

        {/* 2. Hot Deals Grid */}
        <motion.div {...revealProps}>
          <HotDealsGrid />
        </motion.div>

        {/* 3. Shop by Category */}
        <motion.div {...revealProps}>
          <ShopByCategory />
        </motion.div>
        
        {/* 4. Featured Brands */}
        <motion.div {...revealProps}>
          <FeaturedBrands />
        </motion.div>
        
        {/* 5. New Arrivals Grid */}
        <motion.div {...revealProps}>
          <NewArrivalsGrid />
        </motion.div>

        {/* 6. Store Showcase Section (Image 3: Visit Our Store + Storefront Photo + Info Pill Bar) */}
        <motion.div {...revealProps}>
          <StoreShowcaseSection />
        </motion.div>
        
        {/* 7. Why Choose Pro-Bikers */}
        <motion.div {...revealProps}>
          <WhyChoose />
        </motion.div>
        
        {/* 8. Customer Testimonials */}
        <motion.div {...revealProps}>
          <CustomerTestimonials />
        </motion.div>

        {/* 9. Contact Info Cards (Image 1: We're Here To Help - WhatsApp, Call, Email, Visit Cards) */}
        <motion.div {...revealProps}>
          <ContactCardsSection />
        </motion.div>
        
      </main>
      <Footer />
      <WhatsAppButton />
    </div>
  );
};

export default Index;
