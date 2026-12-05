import { Link } from "react-router-dom";
import { useEffect, useRef } from "react";
import { BrandBackdrop, BrandRider } from "@/components/home/brand-story/BrandRider";
import { useBrandScrollStory } from "@/components/home/brand-story/useBrandScrollStory";
import { imageLoadingProps } from "@/lib/image";
import { ScrollTrigger } from "@/lib/motion";

import argon18Logo from "@/assets/brands/logo images/argon-logo.jpg";
import cannondaleLogo from "@/assets/brands/logo images/Cannondale_logo.svg.png";
import scottLogo from "@/assets/brands/logo images/Scott_Sports_logo.svg.png";
import specializedLogo from "@/assets/brands/logo images/specialized-logoquake_54a369.png";
import trekLogo from "@/assets/brands/logo images/Trek_Bicycle_Corporation_logo.svg.png";
import cerveloLogo from "@/assets/brands/logo images/cervelo.jpg";
import polygonLogo from "@/assets/brands/logo images/polygon.jpg";
import surlyLogo from "@/assets/brands/logo images/surly.jpg";
import pinarelloLogo from "@/assets/brands/logo images/pinarello.jpg";
import lookLogo from "@/assets/brands/logo images/look.jpg";
import meridaLogo from "@/assets/brands/logo images/merida.jpg";
import colnagoLogo from "@/assets/brands/logo images/colnago.png";
import bergamontLogo from "@/assets/brands/logo images/bergamont.jpg";
import corratecLogo from "@/assets/brands/logo images/corratec.png";

type Bucket = "A" | "B" | "C";

const bucketStyles: Record<Bucket, string> = {
  A: "max-h-[68%] max-w-[88%]",
  B: "max-h-[50%] max-w-[76%]",
  C: "max-h-[68%] max-w-[88%]",
};

const brands: { name: string; slug: string; logo: string; bucket: Bucket }[] = [
  { name: "Trek", slug: "trek", logo: trekLogo, bucket: "B" },
  { name: "Scott", slug: "scott", logo: scottLogo, bucket: "B" },
  { name: "Cannondale", slug: "cannondale", logo: cannondaleLogo, bucket: "A" },
  { name: "Pinarello", slug: "pinarello", logo: pinarelloLogo, bucket: "A" },
  { name: "Cervelo", slug: "cervelo", logo: cerveloLogo, bucket: "A" },
  { name: "Colnago", slug: "colnago", logo: colnagoLogo, bucket: "A" },
  { name: "Look", slug: "look", logo: lookLogo, bucket: "A" },
  { name: "Specialized", slug: "specialized", logo: specializedLogo, bucket: "A" },
  { name: "Merida", slug: "merida", logo: meridaLogo, bucket: "A" },
  { name: "Bergamont", slug: "bergamont", logo: bergamontLogo, bucket: "A" },
  { name: "Polygon", slug: "polygon", logo: polygonLogo, bucket: "A" },
  { name: "Argon 18", slug: "argon-18", logo: argon18Logo, bucket: "A" },
  { name: "Surly", slug: "surly", logo: surlyLogo, bucket: "A" },
  { name: "Corratec", slug: "corratec", logo: corratecLogo, bucket: "A" },
];

const HEADING = "Top Brands We Carry";

const FeaturedBrands = () => {
  const sectionRef = useRef<HTMLElement>(null);
  useBrandScrollStory(sectionRef);

  useEffect(() => {
    const onLoad = () => {
      ScrollTrigger.sort();
      ScrollTrigger.refresh();
    };
    window.addEventListener("load", onLoad);
    return () => window.removeEventListener("load", onLoad);
  }, []);

  return (
    <section
      id="brands"
      ref={sectionRef}
      className="scroll-mt-24 bg-white py-20 border-y border-slate-200 relative overflow-hidden isolate"
    >
      {/* Scroll story (decorative): dark backdrop + pedaling rider; cleanly isolated inside #brands */}
      <BrandBackdrop />
      <BrandRider />
      <div className="container mx-auto px-4 md:px-6 relative z-[1]">
        <h2
          data-brand="heading"
          aria-label={HEADING}
          className="text-3xl md:text-4xl font-display font-black text-[#111111] uppercase tracking-tight mb-12 text-center"
        >
          {HEADING.split(" ").map((word, w) => (
            <span key={w} aria-hidden="true">
              {w > 0 && " "}
              <span className="inline-block whitespace-nowrap">
                {[...word].map((ch, c) => (
                  <span key={c} data-brand-char className="inline-block">
                    {ch}
                  </span>
                ))}
              </span>
            </span>
          ))}
        </h2>

        <div className="grid grid-cols-2 md:grid-cols-5 gap-4 mb-12">
          {brands.map((brand) => (
            <div
              key={brand.name}
              data-brand-logo
              className="relative flex items-center justify-center aspect-[4/3] group"
            >
              <Link to={`/brand/${brand.slug}`} className="absolute inset-0">
                <div className="flex items-center justify-center w-full h-full p-5">
                  <div className="flex items-center justify-center w-full h-full">
                    <img
                      src={brand.logo}
                      alt={brand.name}
                      className={`object-contain transition-transform duration-300 ease-out
                        group-hover:scale-105
                        ${bucketStyles[brand.bucket]} w-full h-full`}
                      draggable={false}
                      {...imageLoadingProps()}
                    />
                  </div>
                </div>
                <span className="absolute bottom-2 left-0 right-0 text-center text-[10px] uppercase tracking-widest text-muted-foreground font-heading font-semibold
                  md:opacity-0 md:group-hover:opacity-100 md:transition-opacity md:duration-300 md:ease-out">
                  {brand.name}
                </span>
              </Link>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};

export default FeaturedBrands;
