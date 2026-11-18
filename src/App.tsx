import CartDrawer from "@/components/CartDrawer";
import CustomCursor from "@/components/CustomCursor";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/contexts/AuthContext";
import { CartProvider } from "@/contexts/CartContext";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes, useParams } from "react-router-dom";
import About from "./pages/About";
import AdminDashboard from "./pages/AdminDashboard";
import AdminLogin from "./pages/AdminLogin";
import Auth from "./pages/Auth";
import CategoryListingPage from "./pages/CategoryListingPage";
import BikeServicing from "./pages/BikeServicing";
import ScheduleAppointment from "./pages/ScheduleAppointment";
import BrandGallery from "./pages/BrandGallery";
import Community from "./pages/Community";
import Contact from "./pages/Contact";
import Index from "./pages/Index";
import NotFound from "./pages/NotFound";
import ProductPage from "./pages/ProductPage";
import Rental from "./pages/Rental";
import Services from "./pages/Services";
import Shop from "./pages/Shop";
import UserDashboard from "./pages/UserDashboard";
import DBProductPage from "./pages/DBProductPage";
import SalesPage from "./pages/SalesPage";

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
            </BrowserRouter>
          </CartProvider>
        </AuthProvider>
      </TooltipProvider>
    </QueryClientProvider>
  );
};

export default App;

