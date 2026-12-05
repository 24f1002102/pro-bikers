import React, { useState } from "react";
import PageShell from "@/components/PageShell";
import { motion } from "framer-motion";
import { MapPin, Phone, Mail, Clock, ArrowUpRight } from "lucide-react";
import WhatsAppIcon from "@/components/icons/WhatsAppIcon";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { supabase, Enquiry } from "@/lib/supabase";
import { STORE } from "@/lib/storeInfo";

const Contact = () => {
  const [formData, setFormData] = useState<Enquiry>({
    name: "",
    email: "",
    subject: "",
    message: "",
  });
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!formData.name || !formData.email || !formData.message) {
      toast.error("Please fill all required fields (Name, Email, Message).");
      return;
    }

    setIsSubmitting(true);

    try {
      // Saving the enquiry is the whole client-side job. The confirmation email to the customer and the
      // copy to the store are queued by the database itself (notify_enquiry trigger -> notification
      // outbox, supabase/sql/phase-05/004_notification_events_v2.sql) and sent server-side.
      const { error: supabaseError } = await supabase
        .from('enquiries')
        .insert([{
          name: formData.name,
          email: formData.email,
          subject: formData.subject,
          message: formData.message
        }]);

      if (supabaseError) throw supabaseError;

      toast.success("Message sent successfully! We'll be in touch soon.");
      setFormData({ name: "", email: "", subject: "", message: "" });
    } catch (error) {
      console.error("Submission Error:", error);
      toast.error("Failed to send message. Please try again later.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    `${STORE.name}, ${STORE.addressLine}, ${STORE.city} ${STORE.postalCode}`,
  )}`;
  const quick = [
    { icon: WhatsAppIcon, title: "WhatsApp", text: "Fastest reply", href: STORE.whatsappUrl("Hi Pro-Bikers, I have a question."), external: true },
    { icon: Phone, title: "Call us", text: STORE.phoneDisplay, href: STORE.telUrl() },
    { icon: Mail, title: "Email", text: STORE.email, href: `mailto:${STORE.email}` },
    { icon: MapPin, title: "Directions", text: "Open in Google Maps", href: mapsUrl, external: true },
  ];
  const field =
    "w-full rounded-xl border border-input bg-white px-4 py-3 font-body text-sm text-[#111111] placeholder:text-gray-400 transition-colors duration-200 focus:border-[#0b0f14] focus:outline-none focus:ring-2 focus:ring-[#0b0f14]/10";
  const label = "mb-1.5 block text-[12px] font-semibold uppercase tracking-wider text-[#374151]";

  return (
    <PageShell>
      {/* Hero band, same language as the Services / Sale / Servicing heroes */}
      <section className="bg-[#0b0f14] text-white">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          className="container mx-auto px-5 py-16 md:px-8 md:py-20"
        >
          <p className="text-[12px] font-semibold uppercase tracking-[0.22em] text-primary">Get in touch</p>
          <h1 className="mt-3 uppercase leading-[0.98] text-[clamp(2.25rem,6vw,4rem)]">
            Contact <span className="whitespace-nowrap text-primary">Pro-Bikers</span>
          </h1>
          <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-white/70">
            Visit our store or reach out — we're here to help you find your perfect ride.
          </p>
        </motion.div>
      </section>

      <section className="container mx-auto px-5 py-12 md:px-8 md:py-16">
        {/* Quick actions */}
        <ul className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-5">
          {quick.map(({ icon: Icon, title, text, href, external }) => (
            <li key={title}>
              <a
                href={href}
                {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                className="group flex h-full flex-col rounded-2xl border border-border bg-white p-4 transition-all hover:-translate-y-0.5 hover:border-[#0b0f14] hover:shadow-[0_18px_40px_-24px_rgba(15,23,42,0.35)] md:p-5"
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0b0f14] text-white">
                  <Icon className="h-[18px] w-[18px]" />
                </span>
                <span className="mt-4 font-heading text-[15px] font-bold uppercase tracking-wide text-[#0b0f14]">{title}</span>
                <span className="mt-0.5 break-words text-[13px] text-muted-foreground">{text}</span>
              </a>
            </li>
          ))}
        </ul>

        <div className="mt-10 grid gap-6 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:gap-8">
          {/* Store card */}
          <div className="rounded-3xl bg-[#0b0f14] p-7 text-white md:p-9">
            <h2 className="uppercase leading-none text-[clamp(1.5rem,3vw,2rem)]">Visit the store</h2>
            <div className="mt-7 space-y-6">
              <div className="flex items-start gap-4">
                <MapPin className="mt-0.5 h-5 w-5 flex-shrink-0 text-primary" />
                <div>
                  <h3 className="text-[13px] font-bold uppercase tracking-wider text-white">Address</h3>
                  <p className="mt-1 text-[14px] leading-relaxed text-white/70">
                    {`${STORE.addressLine}, ${STORE.city}, ${STORE.region}, ${STORE.country}`}
                  </p>
                  <a
                    href={mapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 inline-flex items-center gap-1 text-[12px] font-semibold uppercase tracking-wider text-primary hover:underline"
                  >
                    Get directions <ArrowUpRight className="h-3.5 w-3.5" />
                  </a>
                </div>
              </div>
              <div className="flex items-start gap-4">
                <Clock className="mt-0.5 h-5 w-5 flex-shrink-0 text-primary" />
                <div>
                  <h3 className="text-[13px] font-bold uppercase tracking-wider text-white">Store hours</h3>
                  <p className="mt-1 text-[14px] text-white/70">Mon - Sat: 9:00 AM – 8:00 PM</p>
                  <p className="text-[14px] text-white/70">Sun: 10:00 AM – 6:00 PM</p>
                </div>
              </div>
              <div className="flex items-start gap-4">
                <Phone className="mt-0.5 h-5 w-5 flex-shrink-0 text-primary" />
                <div>
                  <h3 className="text-[13px] font-bold uppercase tracking-wider text-white">Phone</h3>
                  <a href={STORE.telUrl()} className="mt-1 block text-[14px] text-white/70 hover:text-white">
                    {STORE.phoneDisplay}
                  </a>
                </div>
              </div>
            </div>
          </div>

          {/* Form card */}
          <form
            className="rounded-3xl border border-border bg-white p-6 shadow-[0_24px_60px_-36px_rgba(15,23,42,0.35)] md:p-9"
            onSubmit={handleSubmit}
          >
            <h2 className="uppercase leading-none text-[#0b0f14] text-[clamp(1.5rem,3vw,2rem)]">Send a message</h2>
            <p className="mt-2 text-[14px] text-muted-foreground">We usually reply within a working day.</p>
            <div className="mt-7 space-y-5">
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                <div>
                  <label htmlFor="contact-name" className={label}>Your name *</label>
                  <input id="contact-name" type="text" name="name" value={formData.name} onChange={handleChange} placeholder="e.g. Arjun Kumar" className={field} required />
                </div>
                <div>
                  <label htmlFor="contact-email" className={label}>Email address *</label>
                  <input id="contact-email" type="email" name="email" value={formData.email} onChange={handleChange} placeholder="you@example.com" className={field} required />
                </div>
              </div>
              <div>
                <label htmlFor="contact-subject" className={label}>Subject</label>
                <input id="contact-subject" type="text" name="subject" value={formData.subject} onChange={handleChange} placeholder="Bike fit, servicing, a product question…" className={field} />
              </div>
              <div>
                <label htmlFor="contact-message" className={label}>Message *</label>
                <textarea id="contact-message" name="message" value={formData.message} onChange={handleChange} placeholder="How can we help?" rows={5} className={`${field} resize-none`} required />
              </div>
              <Button type="submit" size="lg" disabled={isSubmitting} className="w-full sm:w-auto">
                {isSubmitting ? "Sending..." : "Send Message"}
              </Button>
            </div>
          </form>
        </div>
      </section>
    </PageShell>
  );
};

export default Contact;
