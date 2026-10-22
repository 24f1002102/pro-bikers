import { useState } from "react";
import { motion } from "framer-motion";
import { Check, Calendar, MessageCircle, Clock, ShieldCheck, Sparkles, Plus, Minus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { rentalOptions, type RentalOption } from "@/data/rentalBikes";

const WHATSAPP_PHONE = "919884057575";

export const RentalBikes = () => {
  const [selectedOption, setSelectedOption] = useState<RentalOption | null>(null);
  const [days, setDays] = useState(1);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [startDate, setStartDate] = useState("");
  const [notes, setNotes] = useState("");
  const [isDialogOpen, setIsDialogOpen] = useState(false);

  const handleOpenDialog = (option: RentalOption) => {
    setSelectedOption(option);
    setDays(1);
    setIsDialogOpen(true);
  };

  const handleDirectWhatsApp = (option: RentalOption) => {
    const message = `Hello Pro-Bikers! 👋\n\nI would like to enquire about renting the *${option.name}* at ₹${option.pricePerDay}/day.\n\nPlease let me know availability and booking details. Thank you!`;
    const url = `https://wa.me/${WHATSAPP_PHONE}?text=${encodeURIComponent(message)}`;
    window.open(url, "_blank");
  };

  const handleDialogWhatsAppSubmit = () => {
    if (!selectedOption) return;
    const total = selectedOption.pricePerDay * days;
    const message = `🚴 *Rental Booking Enquiry - Pro-Bikers*\n\n` +
      `• *Bike:* ${selectedOption.name}\n` +
      `• *Rate:* ₹${selectedOption.pricePerDay}/day\n` +
      `• *Duration:* ${days} day(s)\n` +
      (startDate ? `• *Start Date:* ${startDate}\n` : "") +
      `• *Estimated Total:* ₹${total}\n\n` +
      `*Customer Details:*\n` +
      (name ? `• *Name:* ${name}\n` : "") +
      (phone ? `• *Phone:* ${phone}\n` : "") +
      (notes ? `• *Notes:* ${notes}\n` : "") +
      `\n_Enquired via Pro-Bikers Website_`;

    const url = `https://wa.me/${WHATSAPP_PHONE}?text=${encodeURIComponent(message)}`;
    window.open(url, "_blank");
    setIsDialogOpen(false);
  };

  return (
    <div className="py-12 md:py-20 bg-white">
      <div className="container mx-auto px-4 sm:px-6 lg:px-8 max-w-6xl">
        {/* Section Header */}
        <div className="text-center max-w-2xl mx-auto mb-14 md:mb-16">
          <p className="text-[12px] md:text-[13px] font-heading font-extrabold uppercase tracking-[0.25em] text-primary mb-2">
            5. SERVICE & RENTAL
          </p>
          <h1 className="text-3xl sm:text-4xl md:text-5xl font-heading font-black text-[#111111] tracking-tight mb-4">
            Rental
          </h1>
          <p className="text-sm sm:text-base text-[#666666] font-body leading-relaxed">
            Premium, certified cycles available for daily, weekend, and travel rentals. Experience the joy of riding with top-condition gear.
          </p>
        </div>

        {/* 2 Rental Cards: Hybrid cycle - ₹400/day & Road bike - ₹600/day */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8 max-w-5xl mx-auto mb-16">
          {rentalOptions.map((option, index) => {
            return (
              <motion.div
                key={option.id}
                initial={{ opacity: 0, y: 24 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ duration: 0.4, delay: index * 0.1, ease: "easeOut" }}
                className="group relative bg-white border-2 border-[#E5E5E5] hover:border-primary rounded-3xl p-6 sm:p-8 flex flex-col justify-between transition-all duration-300 hover:shadow-[0_16px_36px_rgba(0,142,204,0.14)] hover:-translate-y-1.5"
              >
                {/* Top Card Header with Title and Price */}
                <div>
                  <div className="flex items-start justify-between gap-4 mb-2">
                    <h2 className="text-2xl sm:text-3xl font-heading font-black text-[#111111]">
                      {option.name}
                    </h2>

                    <div className="text-right shrink-0 bg-[#F5F5F5] px-3.5 py-1.5 rounded-xl border border-[#E5E5E5]/60">
                      <span className="text-xl sm:text-2xl font-heading font-black text-[#111111]">
                        ₹{option.pricePerDay}
                      </span>
                      <span className="text-[11px] font-heading font-semibold text-[#666666] uppercase tracking-wider ml-1">
                        / day
                      </span>
                    </div>
                  </div>

                  {/* Subtitle / Ideal For */}
                  <p className="text-xs sm:text-sm text-primary font-heading font-semibold uppercase tracking-wider mb-5">
                    {option.idealFor}
                  </p>

                  {/* Cycle Image Stage */}
                  <div className="relative w-full aspect-[16/10] bg-gradient-to-b from-slate-50 to-[#F5F5F5]/60 rounded-2xl p-6 flex items-center justify-center mb-6 overflow-hidden border border-slate-100">
                    <img
                      src={option.image}
                      alt={option.name}
                      className="max-h-full max-w-full object-contain group-hover:scale-105 transition-transform duration-500 ease-out drop-shadow-md"
                      loading="lazy"
                    />
                  </div>

                  {/* Description */}
                  <p className="text-xs sm:text-sm text-[#555555] font-body leading-relaxed mb-6">
                    {option.description}
                  </p>

                  {/* Feature Checklist */}
                  <div className="space-y-2.5 mb-8">
                    <p className="text-[11px] font-heading font-bold uppercase tracking-wider text-[#888888]">
                      Included Features & Highlights:
                    </p>
                    {option.features.map((feature, i) => (
                      <div key={i} className="flex items-center gap-2.5 text-xs sm:text-[13px] text-[#222222]">
                        <div className="w-4 h-4 rounded-full bg-[#F2F2F2] text-primary flex items-center justify-center shrink-0">
                          <Check className="w-2.5 h-2.5 stroke-[3]" />
                        </div>
                        <span className="font-body">{feature}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Actions: Direct WhatsApp Enquiry & Custom Day Booking */}
                <div className="space-y-2.5 pt-4 border-t border-slate-100">
                  <Button
                    onClick={() => handleDirectWhatsApp(option)}
                    className="w-full bg-[#25D366] hover:bg-[#20ba5a] text-white font-heading font-bold text-xs sm:text-sm uppercase tracking-wider py-6 rounded-xl shadow-[0_4px_14px_rgba(37,211,102,0.3)] transition-all duration-200 flex items-center justify-center gap-2"
                  >
                    <MessageCircle className="w-5 h-5 fill-current" />
                    Enquire Now (WhatsApp)
                  </Button>

                  <Button
                    variant="outline"
                    onClick={() => handleOpenDialog(option)}
                    className="w-full border-slate-200 hover:border-primary hover:text-primary font-heading font-semibold text-xs uppercase tracking-wider py-5 rounded-xl transition-all duration-200"
                  >
                    <Calendar className="w-4 h-4 mr-1.5" />
                    Calculate Total & Book
                  </Button>
                </div>
              </motion.div>
            );
          })}
        </div>

        {/* Rental Assurance Pill Bar */}
        <div className="bg-[#F8FAFC] border border-[#E5E5E5]/80 rounded-2xl p-6 md:p-8 max-w-4xl mx-auto">
          <h3 className="text-center font-heading font-bold text-sm uppercase tracking-widest text-[#111111] mb-6">
            Pro-Bikers Rental Guidelines
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 text-center">
            <div className="flex flex-col items-center">
              <div className="w-10 h-10 rounded-full bg-primary/10 text-primary flex items-center justify-center mb-2.5">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <p className="font-heading font-bold text-xs text-[#111111] uppercase tracking-wider mb-1">ID Verification</p>
              <p className="text-[11px] text-[#666666]">Valid Govt ID (Aadhaar / Passport) required at pickup.</p>
            </div>

            <div className="flex flex-col items-center">
              <div className="w-10 h-10 rounded-full bg-primary/10 text-primary flex items-center justify-center mb-2.5">
                <Clock className="w-5 h-5" />
              </div>
              <p className="font-heading font-bold text-xs text-[#111111] uppercase tracking-wider mb-1">Flexible Timings</p>
              <p className="text-[11px] text-[#666666]">Pickup and return during store working hours in Chennai.</p>
            </div>

            <div className="flex flex-col items-center">
              <div className="w-10 h-10 rounded-full bg-primary/10 text-primary flex items-center justify-center mb-2.5">
                <Sparkles className="w-5 h-5" />
              </div>
              <p className="font-heading font-bold text-xs text-[#111111] uppercase tracking-wider mb-1">Workshop Tuned</p>
              <p className="text-[11px] text-[#666666]">Every cycle is fully serviced, sanitized, and safety-checked.</p>
            </div>
          </div>
        </div>
      </div>

      {/* Booking / Calculation Dialog */}
      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 font-heading font-bold text-xl">
              <MessageCircle className="w-5 h-5 text-[#25D366] fill-current" />
              Rent {selectedOption?.name}
            </DialogTitle>
            <DialogDescription>
              Select your rental duration to calculate total cost and send your booking enquiry directly via WhatsApp.
            </DialogDescription>
          </DialogHeader>

          {selectedOption && (
            <div className="space-y-5 py-2">
              {/* Bike Summary Card */}
              <div className="bg-[#F5F5F5] rounded-xl p-4 flex items-center gap-4 border border-[#E5E5E5]">
                <div className="w-20 h-16 bg-white rounded-lg p-2 flex items-center justify-center shrink-0 border border-slate-100">
                  <img src={selectedOption.image} alt={selectedOption.name} className="max-h-full object-contain" />
                </div>
                <div>
                  <h4 className="font-heading font-bold text-[#111111] text-base">{selectedOption.name}</h4>
                  <p className="text-xs text-primary font-heading font-semibold">₹{selectedOption.pricePerDay} / day</p>
                </div>
              </div>

              {/* Number of Days Counter */}
              <div>
                <Label className="text-xs font-heading font-semibold uppercase tracking-wider text-[#555555] mb-2 block">
                  Rental Duration (Days)
                </Label>
                <div className="flex items-center gap-3">
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-10 w-10 rounded-lg border-slate-200"
                    onClick={() => setDays(prev => Math.max(1, prev - 1))}
                    disabled={days <= 1}
                  >
                    <Minus className="w-4 h-4" />
                  </Button>
                  <span className="w-16 text-center font-heading font-bold text-lg text-[#111111]">
                    {days} {days === 1 ? "Day" : "Days"}
                  </span>
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-10 w-10 rounded-lg border-slate-200"
                    onClick={() => setDays(prev => prev + 1)}
                  >
                    <Plus className="w-4 h-4" />
                  </Button>
                </div>
              </div>

              {/* Start Date */}
              <div>
                <Label htmlFor="rental-date" className="text-xs font-heading font-semibold uppercase tracking-wider text-[#555555] mb-2 block">
                  Expected Start Date (Optional)
                </Label>
                <Input
                  id="rental-date"
                  type="date"
                  value={startDate}
                  onChange={e => setStartDate(e.target.value)}
                  className="rounded-lg"
                />
              </div>

              {/* Price Calculation Box */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2">
                <div className="flex justify-between text-xs text-[#666666]">
                  <span>Daily Rate:</span>
                  <span>₹{selectedOption.pricePerDay}</span>
                </div>
                <div className="flex justify-between text-xs text-[#666666]">
                  <span>Duration:</span>
                  <span>{days} {days === 1 ? "Day" : "Days"}</span>
                </div>
                <div className="border-t border-slate-200 pt-2 flex justify-between font-heading font-bold text-base text-[#111111]">
                  <span>Total Rental:</span>
                  <span className="text-primary text-lg">₹{selectedOption.pricePerDay * days}</span>
                </div>
              </div>

              {/* Customer Info */}
              <div className="space-y-3">
                <div>
                  <Label htmlFor="name" className="text-xs font-heading font-semibold uppercase tracking-wider text-[#555555] mb-1 block">
                    Your Name (Optional)
                  </Label>
                  <Input
                    id="name"
                    placeholder="Enter your name"
                    value={name}
                    onChange={e => setName(e.target.value)}
                    className="rounded-lg text-sm"
                  />
                </div>
                <div>
                  <Label htmlFor="phone" className="text-xs font-heading font-semibold uppercase tracking-wider text-[#555555] mb-1 block">
                    Phone Number (Optional)
                  </Label>
                  <Input
                    id="phone"
                    placeholder="Enter your phone number"
                    value={phone}
                    onChange={e => setPhone(e.target.value)}
                    className="rounded-lg text-sm"
                  />
                </div>
                <div>
                  <Label htmlFor="notes" className="text-xs font-heading font-semibold uppercase tracking-wider text-[#555555] mb-1 block">
                    Additional Notes / Rider Height
                  </Label>
                  <Textarea
                    id="notes"
                    placeholder="e.g. Rider height, helmet required, weekend trip..."
                    value={notes}
                    onChange={e => setNotes(e.target.value)}
                    className="rounded-lg text-sm"
                    rows={2}
                  />
                </div>
              </div>
            </div>
          )}

          <DialogFooter className="gap-2 sm:gap-0 pt-2">
            <Button
              variant="outline"
              onClick={() => setIsDialogOpen(false)}
              className="rounded-lg"
            >
              Cancel
            </Button>
            <Button
              onClick={handleDialogWhatsAppSubmit}
              className="bg-[#25D366] hover:bg-[#20ba5a] text-white font-heading font-bold uppercase tracking-wider text-xs rounded-lg gap-1.5"
            >
              <MessageCircle className="w-4 h-4 fill-current" />
              Send Enquiry via WhatsApp
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default RentalBikes;
