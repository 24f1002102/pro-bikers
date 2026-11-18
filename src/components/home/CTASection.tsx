import { Button } from "@/components/ui/button";
import { MapPin } from "lucide-react";
import ScrollReveal from "@/components/ScrollReveal";
import { STORE } from "@/lib/storeInfo";

const WhatsAppIcon = ({ className }: { className?: string }) => (
  <svg 
    xmlns="http://www.w3.org/2000/svg" 
    viewBox="0 0 24 24" 
    fill="currentColor" 
    className={className}
  >
    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51a12.8 12.8 0 0 0-.57-.01c-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413Z"/>
  </svg>
);

const CTASection = () => {
  return (
    <section className="space-section bg-gradient-primary">
      <div className="container mx-auto px-5 md:px-8 text-center">
        <div className="max-w-2xl mx-auto">
          <ScrollReveal as="h2" drift={14} className="font-heading text-section-sm md:text-section text-primary-foreground mb-6">
            Ready to Ride?
          </ScrollReveal>
          <ScrollReveal as="p" delay={0.1} drift={10} className="text-primary-foreground/80 font-body text-body mb-10">
            Visit our store in Chennai or connect with us on WhatsApp for personalized recommendations.
          </ScrollReveal>
          <ScrollReveal delay={0.2} drift={10} className="flex flex-col sm:flex-row gap-4 justify-center">
            <a href={STORE.whatsappUrl()} target="_blank" rel="noopener noreferrer">
              <Button variant="secondary" size="lg" className="border-primary-foreground/30 text-primary-foreground hover:bg-primary-foreground/10">
                <WhatsAppIcon className="w-4 h-4" />
                WhatsApp Us
              </Button>
            </a>
            <a href="https://maps.google.com" target="_blank" rel="noopener noreferrer">
              <Button variant="secondary" size="lg" className="border-primary-foreground/30 text-primary-foreground hover:bg-primary-foreground/10">
                <MapPin className="w-4 h-4" />
                Visit Store
              </Button>
            </a>
          </ScrollReveal>
        </div>
      </div>
    </section>
  );
};

export default CTASection;
