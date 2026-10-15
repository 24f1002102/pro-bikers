import Header from "@/components/Header";
import Footer from "@/components/Footer";
import WhatsAppButton from "@/components/WhatsAppButton";
import HomeHero from "@/components/home/HomeHero";
import RideJourney from "@/components/home/RideJourney";
import FeaturedGear from "@/components/home/FeaturedGear";
import ShopByCategory from "@/components/home/ShopByCategory";
import FeaturedBrands from "@/components/home/FeaturedBrands";
import UpcomingRides from "@/components/home/UpcomingRides";
import StoreShowcaseSection from "@/components/home/StoreShowcaseSection";
import WhyChoose from "@/components/home/WhyChoose";
import CustomerTestimonials from "@/components/home/CustomerTestimonials";
import ContactCardsSection from "@/components/home/ContactCardsSection";
import BikeIntro from "@/components/intro/BikeIntro";
import { motion } from "framer-motion";

const Index = () => {
  const revealProps = {
    initial: { opacity: 0, y: 20 },
    whileInView: { opacity: 1, y: 0 },
    viewport: { once: true, margin: "-100px" },
    transition: { duration: 0.5, ease: "easeOut" as const }
  };

  return (
    // overflow-x: clip (not hidden) so pinned ScrollTrigger sections keep working
    <div className="min-h-screen overflow-x-clip bg-white">
      <Header />
      <BikeIntro />
      <main>
        {/* 1. Cinematic hero */}
        <HomeHero />

        {/* 2. Pinned ride story (GSAP-driven, no Framer wrapper) */}
        <RideJourney />

        {/* 3. Featured gear from Supabase */}
        <FeaturedGear />

        {/* 4. Shop by Category */}
        <motion.div {...revealProps}>
          <ShopByCategory />
        </motion.div>

        {/* 5. Featured Brands */}
        {/* Scroll-scrubbed brand story; no Framer wrapper — its transform would break pinning */}
        <FeaturedBrands />

        {/* 6. Upcoming community rides */}
        <UpcomingRides />

        {/* 7. Store Showcase Section (scroll-scrubbed story; no Framer wrapper — its transform would break pinning) */}
        <StoreShowcaseSection />

        {/* 8. Why Choose Pro-Bikers */}
        <motion.div {...revealProps}>
          <WhyChoose />
        </motion.div>

        {/* 9. Customer Testimonials */}
        <motion.div {...revealProps}>
          <CustomerTestimonials />
        </motion.div>

        {/* 10. Contact Info Cards */}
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
