import PageShell from "@/components/PageShell";
import {
  BookingCalendar,
  PickupDeliveryOption,
  ServiceRequestForm,
  TimeSlotSelector,
  type ServicePackage,
  type ServiceRequestData,
} from "@/components/services";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { servicePackages } from "@/data/services";
import { supabase } from "@/lib/supabase";
import { uploadServiceFile } from "@/lib/upload";
import { parseRpcError } from "@/lib/cart";
import { STORE } from "@/lib/storeInfo";
import { playSuccessChime } from "@/lib/sound";
import {
  ArrowLeft,
  Award,
  Check,
  CheckCircle2,
  Clock,
  FileCheck,
  MessageSquare,
  ShieldCheck,
  Wrench,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { toast } from "sonner";

const ScheduleAppointment = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { packageId: paramPackageId } = useParams<{ packageId?: string }>();

  // Determine package from query param (?package=...) or route param (/servicing/schedule/:packageId)
  const packageIdFromUrl = searchParams.get("package") || paramPackageId;

  const initialPackage = useMemo(() => {
    if (packageIdFromUrl) {
      const found = servicePackages.find((p) => p.id === packageIdFromUrl);
      if (found) return found;
    }
    return servicePackages[0];
  }, [packageIdFromUrl]);

  const [selectedPackage, setSelectedPackage] = useState<ServicePackage>(initialPackage);
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<string | null>(null);
  const [priorityBooking, setPriorityBooking] = useState(false);
  const [pickupDelivery, setPickupDelivery] = useState(false);
  const [submittingService, setSubmittingService] = useState(false);
  const [successModalData, setSuccessModalData] = useState<{
    customerName: string;
    packageName: string;
    date: string;
    slot: string;
    totalPrice: number;
    reference: string;
    serverTotal: number | null;
  } | null>(null);
  // One idempotency key per booking attempt; reused on retry, replaced only after a successful submission.
  const [bookingKey, setBookingKey] = useState<string>(() => crypto.randomUUID());

  // Update selected package when query parameter changes
  useEffect(() => {
    if (packageIdFromUrl) {
      const found = servicePackages.find((p) => p.id === packageIdFromUrl);
      if (found) {
        setSelectedPackage(found);
      }
    }
  }, [packageIdFromUrl]);

  // Auto-redirect to /servicing after success modal is displayed
  useEffect(() => {
    if (successModalData) {
      const timer = setTimeout(() => {
        navigate("/servicing");
      }, 6000);
      return () => clearTimeout(timer);
    }
  }, [successModalData, navigate]);

  const totalPrice = selectedPackage?.price || 0;
  const pickupDeliveryPrice = pickupDelivery ? 299 : 0;
  const priorityPrice = priorityBooking ? 199 : 0;
  const grandTotal = totalPrice + pickupDeliveryPrice + priorityPrice;

  const handleDateSelect = (date: Date) => {
    setSelectedDate(date);
  };

  const handleSlotSelect = (slot: string) => {
    setSelectedSlot(slot);
  };

  const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

  const toLocalIsoDate = (date: Date): string => {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  };

  const handleServiceRequestSubmit = async (formData: ServiceRequestData) => {
    if (!selectedPackage || !selectedDate || !selectedSlot) {
      toast.error("Please select an appointment date and time slot first.");
      const el = document.getElementById("calendar-section");
      el?.scrollIntoView({ behavior: "smooth" });
      return;
    }

    const allFiles = formData.invoice ? [...formData.bikePhotos, formData.invoice] : formData.bikePhotos;
    const oversized = allFiles.find((f) => f.size > MAX_UPLOAD_BYTES);
    if (oversized) {
      toast.error(`"${oversized.name}" is larger than 10MB. Please choose a smaller file.`);
      return;
    }

    setSubmittingService(true);
    try {
      // 1. Upload photos and invoice to the private service-uploads bucket (storage paths, not public URLs).
      const uploadedPhotos: string[] = [];
      for (const file of formData.bikePhotos) {
        uploadedPhotos.push(await uploadServiceFile(file));
      }

      let invoicePath: string | null = null;
      if (formData.invoice) {
        invoicePath = await uploadServiceFile(formData.invoice);
      }

      // 2. Server validates the package, date/slot and capacity, and computes the price.
      const p_request = {
        customer_name: formData.customerName,
        customer_email: formData.customerEmail,
        customer_phone: formData.customerPhone,
        package_id: selectedPackage.id,
        date: toLocalIsoDate(selectedDate),
        slot_id: selectedSlot,
        priority_booking: priorityBooking,
        pickup_delivery: pickupDelivery,
        bike_brand: formData.bikeBrand || null,
        bike_model: formData.bikeModel || null,
        problem_description: formData.problemDescription,
        bike_photos: uploadedPhotos,
        invoice_path: invoicePath,
      };

      const { data, error } = await supabase.rpc("create_service_request", {
        p_request,
        p_idempotency_key: bookingKey,
      });
      if (error) throw error;

      const result = data as { id?: string; reference?: string; total_price?: number; created?: boolean } | null;

      setSuccessModalData({
        customerName: formData.customerName,
        packageName: selectedPackage.name,
        date: selectedDate.toLocaleDateString(),
        slot: selectedSlot,
        totalPrice: grandTotal,
        reference: result?.reference ?? "",
        serverTotal: typeof result?.total_price === "number" ? result.total_price : null,
      });
      setBookingKey(crypto.randomUUID());

      playSuccessChime();
      toast.success("Service request submitted successfully!");
    } catch (err: unknown) {
      console.error(err);
      const message = err instanceof Error ? err.message : undefined;
      toast.error(message ? parseRpcError(message) : "Failed to submit service request.");
    } finally {
      setSubmittingService(false);
    }
  };

  const handleBookViaWhatsApp = () => {
    const message = `
🚴 *Bike Servicing Booking Request*

*Package:* ${selectedPackage?.name}
*Price:* ₹${selectedPackage?.price}

*Appointment:*
- Date: ${selectedDate ? selectedDate.toLocaleDateString() : "To be decided"}
- Time Slot: ${selectedSlot || "To be decided"}
- Priority: ${priorityBooking ? "Yes (+₹199)" : "No"}

*Pickup & Delivery:* ${pickupDelivery ? "Yes (+₹299)" : "No"}

*Total:* ₹${grandTotal}

_Requested from Pro Riders Hub Website_
    `.trim();

    window.open(STORE.whatsappUrl(message), "_blank");
  };

  return (
    <PageShell>
      {/* Top Banner & Navigation Header */}
      <section className="bg-[#0b0f19] border-b border-white/10 text-white py-10">
        <div className="container mx-auto px-5 md:px-8">
          <div className="mb-4">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate("/servicing")}
              className="text-gray-400 hover:text-white hover:bg-white/10 -ml-2 gap-2 cursor-pointer font-heading uppercase text-xs tracking-wider"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to Service Selection
            </Button>
          </div>

          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
            <div>
              <p className="text-sky-400 text-xs font-black uppercase tracking-[0.3em] font-heading mb-2">
                PRO-BIKERS WORKSHOP
              </p>
              <h1 className="font-heading text-3xl sm:text-4xl md:text-5xl font-extrabold text-white uppercase tracking-tight">
                Schedule <span className="text-sky-500">Appointment</span>
              </h1>
              <p className="text-gray-400 font-body text-sm md:text-base max-w-xl mt-2 leading-relaxed">
                Choose your preferred date, convenient time slot, and tell us about your bike.
              </p>
            </div>

            {/* Quick trust badges */}
            <div className="flex flex-wrap gap-4 text-xs text-gray-300 font-semibold">
              <div className="flex items-center gap-1.5 bg-white/5 border border-white/10 px-3 py-1.5 rounded-full">
                <Wrench className="w-4 h-4 text-sky-400" />
                <span>Certified Mechanics</span>
              </div>
              <div className="flex items-center gap-1.5 bg-white/5 border border-white/10 px-3 py-1.5 rounded-full">
                <ShieldCheck className="w-4 h-4 text-sky-400" />
                <span>Genuine Parts</span>
              </div>
              <div className="flex items-center gap-1.5 bg-white/5 border border-white/10 px-3 py-1.5 rounded-full">
                <FileCheck className="w-4 h-4 text-sky-400" />
                <span>Prior Approval</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Main Content Area */}
      <div className="container mx-auto px-5 md:px-8 py-12 space-y-12">
        {/* Selected Package Banner Card */}
        <div className="bg-gradient-to-r from-[#0b0f19] to-[#151c2e] text-white rounded-2xl p-6 sm:p-8 border border-white/10 shadow-xl">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="space-y-2 max-w-2xl">
              <div className="flex items-center gap-3">
                <span className="bg-sky-500 text-white text-[10px] font-black uppercase tracking-widest px-2.5 py-0.5 rounded-full">
                  Selected Service Package
                </span>
                <span className="text-xs text-gray-400 font-medium uppercase tracking-wider">
                  {selectedPackage.category === "road" ? "Road Bike" : "Hybrid / MTB Bike"}
                </span>
              </div>
              <h2 className="font-heading text-2xl sm:text-3xl font-extrabold text-white uppercase tracking-tight">
                {selectedPackage.name}
              </h2>
              <p className="text-gray-300 text-sm font-body">
                {selectedPackage.description}
              </p>
              <div className="flex flex-wrap gap-2 pt-2">
                {selectedPackage.features.map((feature, idx) => (
                  <span
                    key={idx}
                    className="inline-flex items-center gap-1 text-[11px] bg-white/10 text-gray-200 px-2.5 py-1 rounded-md"
                  >
                    <Check className="w-3 h-3 text-sky-400" />
                    {feature}
                  </span>
                ))}
              </div>
            </div>

            <div className="flex lg:flex-col items-center lg:items-end justify-between gap-4 pt-4 lg:pt-0 border-t lg:border-t-0 border-white/10">
              <div className="text-left lg:text-right">
                <span className="text-[10px] text-gray-400 uppercase tracking-widest block font-bold">Package Price</span>
                <span className="font-heading text-3xl font-black text-sky-400">₹{selectedPackage.price}</span>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => navigate("/servicing")}
                className="bg-transparent border-white/30 text-white hover:bg-white hover:text-black font-extrabold text-xs uppercase tracking-wider cursor-pointer"
              >
                Change Package
              </Button>
            </div>
          </div>
        </div>

        {/* Step 1: Select Date & Time */}
        <section id="calendar-section" className="space-y-6">
          <div className="flex items-center gap-4">
            <div className="w-10 h-10 rounded-full bg-sky-500 flex items-center justify-center text-white font-bold shadow-sm font-heading">
              1
            </div>
            <div>
              <h2 className="font-heading text-2xl font-extrabold text-foreground uppercase tracking-tight">
                Schedule Your Appointment
              </h2>
              <p className="text-xs text-muted-foreground font-body">
                Pick an available appointment date and preferred time slot
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            <BookingCalendar
              selectedDate={selectedDate}
              onDateSelect={handleDateSelect}
              priorityBooking={priorityBooking}
              onPriorityChange={setPriorityBooking}
            />
            <TimeSlotSelector
              selectedSlot={selectedSlot}
              onSlotSelect={handleSlotSelect}
              dateIso={selectedDate ? toLocalIsoDate(selectedDate) : null}
            />
          </div>
        </section>

        {/* Step 2: Additional Options & Service Request Form */}
        <section className="space-y-6">
          <div className="flex items-center gap-4">
            <div className="w-10 h-10 rounded-full bg-sky-500 flex items-center justify-center text-white font-bold shadow-sm font-heading">
              2
            </div>
            <div>
              <h2 className="font-heading text-2xl font-extrabold text-foreground uppercase tracking-tight">
                Additional Options & Details
              </h2>
              <p className="text-xs text-muted-foreground font-body">
                Request pickup & delivery, and provide your bike's information
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            <PickupDeliveryOption
              enabled={pickupDelivery}
              onToggle={setPickupDelivery}
              price={299}
            />
            <ServiceRequestForm
              onSubmit={handleServiceRequestSubmit}
              loading={submittingService}
            />
          </div>
        </section>

        {/* Step 3: Booking Summary */}
        <section className="space-y-6">
          <div className="flex items-center gap-4">
            <div className="w-10 h-10 rounded-full bg-sky-500 flex items-center justify-center text-white font-bold shadow-sm font-heading">
              3
            </div>
            <div>
              <h2 className="font-heading text-2xl font-extrabold text-foreground uppercase tracking-tight">
                Booking Summary
              </h2>
              <p className="text-xs text-muted-foreground font-body">
                Review your appointment details and estimated total
              </p>
            </div>
          </div>

          <Card className="max-w-2xl mx-auto shadow-md">
            <CardContent className="p-6 sm:p-8">
              <h3 className="font-heading text-xl font-bold mb-6 text-foreground">
                Service Order Details
              </h3>

              <div className="space-y-3.5 mb-6 text-sm">
                <div className="flex justify-between items-center pb-2 border-b border-border">
                  <span className="text-muted-foreground">Service Package</span>
                  <span className="font-semibold text-foreground">{selectedPackage.name}</span>
                </div>
                <div className="flex justify-between items-center pb-2 border-b border-border">
                  <span className="text-muted-foreground">Base Price</span>
                  <span className="font-semibold text-foreground">₹{selectedPackage.price}</span>
                </div>
                <div className="flex justify-between items-center pb-2 border-b border-border">
                  <span className="text-muted-foreground">Appointment Date</span>
                  <span className={`font-semibold ${selectedDate ? "text-foreground" : "text-amber-500 italic"}`}>
                    {selectedDate ? selectedDate.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" }) : "Please select above"}
                  </span>
                </div>
                <div className="flex justify-between items-center pb-2 border-b border-border">
                  <span className="text-muted-foreground">Time Slot</span>
                  <span className={`font-semibold ${selectedSlot ? "text-foreground" : "text-amber-500 italic"}`}>
                    {selectedSlot ? selectedSlot.toUpperCase() : "Please select above"}
                  </span>
                </div>
                {priorityBooking && (
                  <div className="flex justify-between items-center pb-2 border-b border-border text-sky-600">
                    <span>Priority Booking Add-on</span>
                    <span className="font-semibold">+₹199</span>
                  </div>
                )}
                {pickupDelivery && (
                  <div className="flex justify-between items-center pb-2 border-b border-border text-sky-600">
                    <span>Pickup & Delivery Add-on</span>
                    <span className="font-semibold">+₹299</span>
                  </div>
                )}
                <div className="pt-2 flex justify-between items-center text-lg font-bold">
                  <span className="text-foreground">Total Estimate</span>
                  <span className="text-primary text-2xl font-black">₹{grandTotal}</span>
                </div>
                <p className="text-xs text-muted-foreground italic -mt-1">
                  This is an estimate. The final total is confirmed by our system when you submit your request.
                </p>
              </div>

              <div className="space-y-3">
                <Button onClick={handleBookViaWhatsApp} className="w-full bg-[#25D366] hover:bg-[#1ebd5a] text-white font-extrabold uppercase tracking-wider py-4 cursor-pointer" size="lg">
                  <MessageSquare className="w-5 h-5 mr-2" />
                  Book via WhatsApp
                </Button>
                <p className="text-xs text-center text-muted-foreground">
                  Or submit the form above to place your request directly on our website.
                </p>
              </div>
            </CardContent>
          </Card>
        </section>
      </div>

      {/* Submission Success Modal / Popup */}
      {successModalData && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 sm:p-8 text-center shadow-2xl relative animate-in fade-in zoom-in-95 duration-200">
            <button
              onClick={() => {
                setSuccessModalData(null);
                navigate("/servicing");
              }}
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
              {successModalData.reference && (
                <div className="flex justify-between text-gray-600">
                  <span>Reference:</span>
                  <span className="font-bold text-gray-900 font-mono">{successModalData.reference}</span>
                </div>
              )}
              <div className="flex justify-between text-gray-600">
                <span>Appointment Date:</span>
                <span className="font-bold text-gray-900">{successModalData.date}</span>
              </div>
              <div className="flex justify-between text-gray-600">
                <span>Time Slot:</span>
                <span className="font-bold text-gray-900">{successModalData.slot}</span>
              </div>
              <div className="flex justify-between text-gray-600 pt-2 border-t border-gray-200">
                <span>{successModalData.serverTotal !== null ? "Confirmed Total:" : "Estimated Total:"}</span>
                <span className="font-extrabold text-sky-600 text-sm">
                  ₹{successModalData.serverTotal !== null ? successModalData.serverTotal : successModalData.totalPrice}
                </span>
              </div>
            </div>

            <a
              href={STORE.whatsappUrl(
                `Hi Pro-Bikers, I just booked service for my bike (${successModalData.packageName} on ${successModalData.date}, Ref: ${successModalData.reference || "N/A"}). Please confirm booking:`
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full block mb-3"
            >
              <Button
                type="button"
                variant="outline"
                className="w-full border-emerald-600 text-emerald-700 hover:bg-emerald-50 font-bold text-xs uppercase tracking-wider py-3 rounded-xl flex items-center justify-center gap-2 cursor-pointer"
              >
                <svg className="w-4 h-4 fill-current text-[#25D366]" viewBox="0 0 24 24">
                  <path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946.003-6.556 5.338-11.891 11.893-11.891 3.181.001 6.167 1.24 8.413 3.488 2.245 2.248 3.481 5.236 3.48 8.414-.003 6.557-5.338 11.892-11.893 11.892-1.99-.001-3.951-.5-5.688-1.448l-6.305 1.654zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-5.462-4.415-9.89-9.881-9.892-5.452 0-9.887 4.434-9.889 9.884-.001 2.225.651 3.891 1.746 5.634l-.999 3.648 3.742-.981zm11.387-5.464c-.074-.124-.272-.198-.57-.347-.297-.149-1.758-.868-2.031-.967-.272-.099-.47-.149-.669.149-.198.297-.768.967-.941 1.165-.173.198-.347.223-.644.074-.297-.149-1.255-.462-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.521.151-.172.2-.296.3-.495.099-.198.05-.372-.025-.521-.075-.148-.669-1.611-.916-2.206-.242-.579-.487-.501-.669-.51l-.57-.01c-.198 0-.52.074-.792.372s-1.04 1.016-1.04 2.479 1.065 2.876 1.213 3.074c.149.198 2.095 3.2 5.076 4.487.709.306 1.263.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.695.248-1.29.173-1.414z" />
                </svg>
                Chat on WhatsApp about this Service
              </Button>
            </a>

            <Button
              onClick={() => {
                setSuccessModalData(null);
                navigate("/servicing");
              }}
              className="w-full bg-sky-500 hover:bg-sky-600 text-white font-extrabold text-xs uppercase tracking-wider py-3 rounded-xl shadow-md cursor-pointer"
            >
              Done & Return to Services
            </Button>
          </div>
        </div>
      )}
    </PageShell>
  );
};

export default ScheduleAppointment;

