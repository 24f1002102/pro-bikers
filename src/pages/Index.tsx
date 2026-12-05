import Header from "@/components/Header";
import Footer from "@/components/Footer";
import WhatsAppButton from "@/components/WhatsAppButton";
import HomeHero from "@/components/home/HomeHero";
import RideJourney from "@/components/home/RideJourney";
import FeaturedGear from "@/components/home/FeaturedGear";
import LegacyShowcase from "@/components/home/LegacyShowcase";
import ShopByCategory from "@/components/home/ShopByCategory";
import FeaturedBrands from "@/components/home/FeaturedBrands";
import UpcomingRides from "@/components/home/UpcomingRides";
import StoreShowcaseSection from "@/components/home/StoreShowcaseSection";
import InstagramShowcase from "@/components/home/InstagramShowcase";
import WhyChoose from "@/components/home/WhyChoose";
import CustomerTestimonials from "@/components/home/CustomerTestimonials";
import BikeIntro from "@/components/intro/BikeIntro";

const Index = () => {
  return (
    <div className="min-h-screen overflow-x-clip bg-white">
      <Header />
      <BikeIntro />
      <main>
        {/* 1. Hero Authority + Primary CTA */}
        <HomeHero />

        {/* 2. Shop by Discipline (3x2 Studio Cutouts) & Direct Department Strip */}
        <ShopByCategory />

        {/* 3. Interactive Live Showroom Inventory Filter Grid */}
        <FeaturedGear />

        {/* 4. Native Sticky Heritage Journey (zero GSAP pin-overlap bugs) */}
        <RideJourney />

        {/* 5. Legacy, Founders, Real Buyers, Global Honors & Workshop Crew */}
        <LegacyShowcase />

        {/* 6. Authorised Global Bicycle Brands Wall */}
        <FeaturedBrands />

        {/* 7. Community Events & Group Rides */}
        <UpcomingRides />

        {/* 8. Value Architecture */}
        <WhyChoose />

        {/* 9. Flagship Storefront & Workshop Booking */}
        <StoreShowcaseSection />

        {/* 10. Verified @probikers.omr Instagram Feed */}
        <InstagramShowcase />

        {/* 11. Verified Rider Testimonials */}
        <CustomerTestimonials />
      </main>
      <Footer />
      <WhatsAppButton />
    </div>
  );
};

export default Index;
