import CartDrawer from "@/components/CartDrawer";
import CustomCursor from "@/components/CustomCursor";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/contexts/AuthContext";
import { CartProvider } from "@/contexts/CartContext";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Suspense, useEffect } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation, useParams } from "react-router-dom";
import { RouteErrorBoundary, RouteFallback } from "@/components/RouteFallback";
import { lazyWithRetry } from "@/lib/lazyWithRetry";
// The home page stays in the main bundle so the first visit paints without an
// extra request. Every other page is fetched when it is first visited.
import Index from "./pages/Index";

const About = lazyWithRetry(() => import("./pages/About"));
const AdminDashboard = lazyWithRetry(() => import("./pages/AdminDashboard"));
const AdminLogin = lazyWithRetry(() => import("./pages/AdminLogin"));
const Auth = lazyWithRetry(() => import("./pages/Auth"));
const CategoryListingPage = lazyWithRetry(() => import("./pages/CategoryListingPage"));
const BikeServicing = lazyWithRetry(() => import("./pages/BikeServicing"));
const ScheduleAppointment = lazyWithRetry(() => import("./pages/ScheduleAppointment"));
const BrandGallery = lazyWithRetry(() => import("./pages/BrandGallery"));
const Community = lazyWithRetry(() => import("./pages/Community"));
const Contact = lazyWithRetry(() => import("./pages/Contact"));
const NotFound = lazyWithRetry(() => import("./pages/NotFound"));
const ProductPage = lazyWithRetry(() => import("./pages/ProductPage"));
const Rental = lazyWithRetry(() => import("./pages/Rental"));
const Services = lazyWithRetry(() => import("./pages/Services"));
const Shop = lazyWithRetry(() => import("./pages/Shop"));
const UserDashboard = lazyWithRetry(() => import("./pages/UserDashboard"));
const DBProductPage = lazyWithRetry(() => import("./pages/DBProductPage"));
const SalesPage = lazyWithRetry(() => import("./pages/SalesPage"));

const queryClient = new QueryClient();

// The /product/{component,apparel,accessory}/:id routes predate the DB-backed catalogue and always
// rendered an empty ApparelAccessoryPage (the static src/data/products.ts list is now empty), which
// immediately redirected to /shop. Send them straight to the real DB product page instead.
const RedirectToDbProduct = () => {
  const { id } = useParams<{ id: string }>();
  return <Navigate to={`/db-product/${id}`} replace />;
};

const App = () => {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <AuthProvider>
          <CartProvider>
            <CustomCursor />
            <Toaster />
            <Sonner />
            <BrowserRouter
              future={{
                v7_startTransition: true,
                v7_relativeSplatPath: true,
              }}
            >
              <CartDrawer />
              <AppRoutes />
            </BrowserRouter>
          </CartProvider>
        </AuthProvider>
      </TooltipProvider>
    </QueryClientProvider>
  );
};

const AppRoutes = () => {
  const { pathname, search, hash, key } = useLocation();

  useEffect(() => {
    if (!hash) {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
      return;
    }
    const target = document.querySelector(hash);
    if (target) {
      const timer = setTimeout(() => target.scrollIntoView({ behavior: "smooth", block: "start" }), 80);
      return () => clearTimeout(timer);
    }
  }, [pathname, search, hash, key]);

  return (
    <RouteErrorBoundary resetKey={pathname}>
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          <Route path="/" element={<Index />} />
          <Route path="/shop" element={<Shop />} />
          <Route path="/shop/:category" element={<Shop />} />
          <Route path="/sales" element={<SalesPage />} />
          <Route path="/components" element={<CategoryListingPage type="component" title="Components" description="High-performance bike components, drivetrains, wheels, and upgrades." />} />
          <Route path="/apparels" element={<CategoryListingPage type="apparel" title="Apparels" description="Cycling apparel built for comfort, performance, and every ride." />} />
          <Route path="/accessories" element={<CategoryListingPage type="accessory" title="Accessories" description="Essential cycling accessories for safer, smoother, and smarter rides." />} />
          <Route path="/services" element={<Services />} />
          <Route path="/servicing" element={<BikeServicing />} />
          <Route path="/servicing/schedule" element={<ScheduleAppointment />} />
          <Route path="/servicing/schedule/:packageId" element={<ScheduleAppointment />} />
          <Route path="/rental" element={<Rental />} />
          <Route path="/community" element={<Community />} />
          <Route path="/about" element={<About />} />
          <Route path="/contact" element={<Contact />} />
          <Route path="/pre-owned" element={<Shop />} />
          <Route path="/admin" element={<AdminLogin />} />
          <Route path="/admin/dashboard" element={<AdminDashboard />} />
          <Route path="/auth" element={<Auth />} />
          <Route path="/dashboard" element={<UserDashboard />} />
          <Route path="*" element={<NotFound />} />
          <Route path="/product/:id" element={<ProductPage />} />
          <Route path="/product/component/:id" element={<RedirectToDbProduct />} />
          <Route path="/product/apparel/:id" element={<RedirectToDbProduct />} />
          <Route path="/product/accessory/:id" element={<RedirectToDbProduct />} />
          <Route path="/brand/:brandSlug" element={<BrandGallery />} />
          <Route path="/db-product/:id" element={<DBProductPage />} />
        </Routes>
      </Suspense>
    </RouteErrorBoundary>
  );
};

export default App;

