import PageShell from "@/components/PageShell";
import {
  ServicePackages,
  type ServicePackage,
} from "@/components/services";
import { Button } from "@/components/ui/button";
import { Wrench, ShieldCheck, FileCheck, Award, CheckCircle2, X } from "lucide-react";
import { useState, useEffect } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import bikeServicingHero from "@/assets/bike-servicing-hero.jpg";
import { servicePackages } from "@/data/services";

const BikeServicing = () => {
  const navigate = useNavigate();
  const location = useLocation();

  const [bikeCategory, setBikeCategory] = useState<"hybrid-mtb" | "road">("hybrid-mtb");
  const [successModalData, setSuccessModalData] = useState<{
    customerName: string;
    packageName: string;
    date: string;
    slot: string;
    totalPrice: number;
  } | null>(location.state?.successModalData || null);

  useEffect(() => {
    if (location.state?.successModalData) {
      setSuccessModalData(location.state.successModalData);
      window.history.replaceState({}, document.title);
    }
  }, [location.state]);

  const handleCategoryChange = (category: "hybrid-mtb" | "road") => {
    setBikeCategory(category);
  };

  const filteredPackages = servicePackages.filter((pkg) => pkg.category === bikeCategory);

  const handlePackageSelect = (pkg: ServicePackage) => {
    navigate(`/servicing/schedule?package=${pkg.id}`);
  };

  return (
    <PageShell>
      <section className="relative h-[70vh] min-h-[500px] flex items-center overflow-hidden">
        {/* Background image & gradient overlay */}
        <div 
          className="absolute inset-0 bg-cover bg-center" 
          style={{ backgroundImage: `url(${bikeServicingHero})` }}
        />
        <div className="absolute inset-0 bg-gradient-to-r from-black/85 via-black/70 to-transparent" />
        
        <div className="relative z-10 container mx-auto px-5 md:px-8 flex flex-col justify-between h-full py-12">
          {/* Main content */}
          <div className="max-w-2xl mt-auto mb-auto">
            <p className="text-sky-400 text-xs font-black uppercase tracking-[0.3em] font-heading mb-3">
              PRO-BIKERS WORKSHOP
            </p>
            <h1 className="font-heading text-hero-xs sm:text-hero-sm md:text-hero font-extrabold text-white mb-6 uppercase leading-none">
              BIKE <span className="text-sky-500">SERVICING</span>
            </h1>
            <p className="text-gray-300 font-body text-sm md:text-base max-w-lg mb-8 leading-relaxed">
              Professional bicycle servicing, from essential safety checks to complete performance restoration.
            </p>
            <div>
              <Button 
                onClick={() => {
                  const el = document.getElementById("packages-section");
                  el?.scrollIntoView({ behavior: "smooth" });
                }}
                className="bg-sky-500 hover:bg-sky-600 text-white font-extrabold text-xs tracking-wider uppercase px-6 py-5 rounded-none flex items-center gap-2 cursor-pointer shadow-lg"
              >
                EXPLORE SERVICE PACKAGES
                <span className="text-sm font-black">&nbsp;&gt;</span>
              </Button>
            </div>
          </div>

          {/* Advantages row */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-6 pt-8 border-t border-white/10 w-full mt-auto">
            <div className="flex flex-col items-center md:items-start text-center md:text-left gap-2">
              <Wrench className="w-5 h-5 text-sky-400" />
              <span className="text-xs font-black text-white uppercase tracking-wider">Expert Mechanics</span>
            </div>
            <div className="flex flex-col items-center md:items-start text-center md:text-left gap-2">
              <ShieldCheck className="w-5 h-5 text-sky-400" />
              <span className="text-xs font-black text-white uppercase tracking-wider">Genuine Parts</span>
            </div>
            <div className="flex flex-col items-center md:items-start text-center md:text-left gap-2">
              <FileCheck className="w-5 h-5 text-sky-400" />
              <span className="text-xs font-black text-white uppercase tracking-wider">Approval Before Work</span>
            </div>
            <div className="flex flex-col items-center md:items-start text-center md:text-left gap-2">
              <Award className="w-5 h-5 text-sky-400" />
              <span className="text-xs font-black text-white uppercase tracking-wider">Quality Guaranteed</span>
            </div>
          </div>
        </div>
      </section>

      <section id="packages-section" className="container mx-auto px-5 md:px-8 py-16 space-y-16">
        {/* Available Services / Packages */}
        <div>
          {/* Main header block */}
          <div className="flex flex-col md:flex-row md:items-end justify-between border-b border-gray-100 pb-6 mb-8 gap-4">
            <div>
              <p className="text-sky-500 text-[10px] font-black uppercase tracking-[0.2em] mb-1">
                CHOOSE THE CARE YOUR BIKE NEEDS
              </p>
              <h2 className="font-heading text-3xl font-extrabold text-[#111111] uppercase tracking-tight">
                Our Service Packages
              </h2>
            </div>
            
            <div className="flex items-center gap-2 text-gray-500 text-xs font-semibold">
              <ShieldCheck className="w-5 h-5 text-sky-500" />
              <span>Same Pro-Bikers workshop standard.</span>
            </div>
          </div>

          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 mb-8">
            <div className="flex items-center gap-4">
              <div className="w-10 h-10 rounded-full bg-sky-500 flex items-center justify-center text-white font-bold shadow-sm">
                1
              </div>
              <h3 className="font-heading text-xl font-extrabold text-[#111111]">Select Category</h3>
            </div>

            {/* Bike Category Selector Tabs */}
            <div className="flex bg-[#f1f5f9] p-1.5 rounded-2xl w-fit border border-[#e2e8f0]">
              <button
                type="button"
                onClick={() => handleCategoryChange("hybrid-mtb")}
                className={`px-5 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all duration-200 cursor-pointer font-heading ${
                  bikeCategory === "hybrid-mtb"
                    ? "bg-[#111111] text-white shadow-md"
                    : "text-[#555555] hover:text-[#111111] hover:bg-gray-100"
                }`}
              >
                Hybrid / MTB Bikes
              </button>
              <button
                type="button"
                onClick={() => handleCategoryChange("road")}
                className={`px-5 py-2.5 rounded-xl text-xs font-black uppercase tracking-wider transition-all duration-200 cursor-pointer font-heading ${
                  bikeCategory === "road"
                    ? "bg-[#111111] text-white shadow-md"
                    : "text-[#555555] hover:text-[#111111] hover:bg-gray-100"
                }`}
              >
                Road Bikes
              </button>
            </div>
          </div>
          
          <ServicePackages
            packages={filteredPackages}
            onSelectPackage={handlePackageSelect}
          />
        </div>
      </section>

      {/* Service Request Success Modal */}
      {successModalData && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 sm:p-8 text-center shadow-2xl relative animate-in fade-in zoom-in-95 duration-200">
            <button
              onClick={() => setSuccessModalData(null)}
              className="absolute top-4 right-4 text-gray-400 hover:text-gray-600 rounded-full p-1 transition-colors cursor-pointer"
              aria-label="Close"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="w-16 h-16 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto mb-5 shadow-inner">
              <CheckCircle2 className="w-10 h-10" />
            </div>

            <h3 className="font-heading text-2xl font-extrabold text-gray-900 mb-2 uppercase tracking-tight">
              Service Request Placed!
            </h3>

            <p className="text-gray-600 text-sm font-body mb-6 leading-relaxed">
              Thank you, <span className="font-semibold text-gray-900">{successModalData.customerName}</span>! Your service request for <span className="font-semibold text-gray-900">{successModalData.packageName}</span> has been successfully submitted.
            </p>

            <div className="bg-gray-50 rounded-xl p-4 mb-6 border text-left space-y-2 text-xs">
              <div className="flex justify-between text-gray-600">
                <span>Appointment Date:</span>
                <span className="font-bold text-gray-900">{successModalData.date}</span>
              </div>
              <div className="flex justify-between text-gray-600">
                <span>Time Slot:</span>
                <span className="font-bold text-gray-900">{successModalData.slot}</span>
              </div>
              <div className="flex justify-between text-gray-600 pt-2 border-t border-gray-200">
                <span>Total Amount:</span>
                <span className="font-extrabold text-sky-600 text-sm">₹{successModalData.totalPrice}</span>
              </div>
            </div>

            <Button
              onClick={() => setSuccessModalData(null)}
              className="w-full bg-sky-500 hover:bg-sky-600 text-white font-extrabold text-xs uppercase tracking-wider py-3 rounded-xl shadow-md cursor-pointer"
            >
              Done & Close
            </Button>
          </div>
        </div>
      )}
    </PageShell>
  );
};

export default BikeServicing;
