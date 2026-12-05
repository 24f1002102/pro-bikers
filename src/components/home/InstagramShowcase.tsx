import { useRef } from "react";
import { BadgeCheck, Camera, Instagram, Play } from "lucide-react";
import gcnTechFeatureImg from "@/assets/instagram/gcn-tech-feature.jpg";
import trekMadoneHandoverImg from "@/assets/instagram/trek-madone-handover.jpg";
import duraAceCeramicspeedImg from "@/assets/instagram/dura-ace-ceramicspeed.jpg";
import lookEcrAeroImg from "@/assets/instagram/look-ecr-aero.jpg";
import { imageLoadingProps } from "@/lib/image";
import { revealOnScroll, useGsap } from "@/lib/motion";
import { STORE } from "@/lib/storeInfo";

interface IgPost {
  id: string;
  image: string;
  alt: string;
  kicker: string;
  title: string;
  tag: "Reel" | "Post";
  objectPosition: string;
  href: string;
}

const POSTS: IgPost[] = [
  {
    id: "gcn-feature",
    image: gcnTechFeatureImg,
    alt: "Founder Suresh Kumar holding the official Pro-Bikers jersey with GCN Tech",
    kicker: "GCN Tech Feature",
    title: "Pro-Bikers on Global Cycling Network",
    tag: "Reel",
    objectPosition: "object-top",
    href: "https://www.instagram.com/reel/DIGh2FsyXFm/",
  },
  {
    id: "madone-delivery",
    image: trekMadoneHandoverImg,
    alt: "Custom Trek Madone Project One handover beneath the Pro-Bikers sign in Perungudi",
    kicker: "Custom Delivery",
    title: "Trek Madone Project One Handover",
    tag: "Reel",
    objectPosition: "object-center",
    href: "https://www.instagram.com/probikers.omr/reel/DgNSkBduGoE/",
  },
  {
    id: "ceramicspeed-workshop",
    image: duraAceCeramicspeedImg,
    alt: "Shimano Dura-Ace rear derailleur upgraded with CeramicSpeed OSPW in the workshop",
    kicker: "Pro Workshop",
    title: "Dura-Ace Di2 & CeramicSpeed Build",
    tag: "Reel",
    objectPosition: "object-center",
    href: "https://www.instagram.com/reel/DgcxBttxtXt/",
  },
  {
    id: "look-ecr-rollout",
    image: lookEcrAeroImg,
    alt: "Cyclist rolling out on a LOOK 796 Monoblade aero TT bike on East Coast Road",
    kicker: "Community Ride",
    title: "LOOK 796 Monoblade Dawn Session",
    tag: "Post",
    objectPosition: "object-center",
    href: "https://www.instagram.com/p/DgRvgP5DUS9/",
  },
];

const InstagramShowcase = () => {
  const sectionRef = useRef<HTMLElement>(null);

  useGsap(
    sectionRef,
    ({ reduced }) => {
      revealOnScroll("[data-ig-head]", { trigger: "[data-ig-head]", reduced, y: 24 });
      revealOnScroll("[data-ig-card]", { trigger: "[data-ig-grid]", reduced, y: 36, stagger: 0.08 });
    },
    [],
  );

  return (
    <section
      ref={sectionRef}
      id="instagram"
      aria-labelledby="instagram-showcase-title"
      className="border-y border-slate-200 bg-[#f4f6f8] py-16 md:py-24"
    >
      <div className="container mx-auto px-4 md:px-6">
        <div
          data-ig-head
          className="mb-10 flex flex-col gap-6 lg:mb-12 lg:flex-row lg:items-end lg:justify-between"
        >
          <div className="max-w-2xl">
            <p className="mb-3 inline-flex flex-wrap items-center gap-2.5 font-heading text-xs font-extrabold uppercase tracking-[0.2em] text-primary">
              <span className="h-px w-8 bg-[#00a6d6]" aria-hidden="true" />
              <Instagram className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{STORE.social.instagramHandle}</span>
              <BadgeCheck className="h-4 w-4 text-[#00a6d6]" aria-label="Verified Instagram profile" />
              <span className="text-slate-600">· {STORE.social.instagramFollowers} Riders</span>
            </p>
            <h2
              id="instagram-showcase-title"
              className="font-display text-3xl font-black uppercase leading-[1.03] tracking-tight text-slate-950 sm:text-4xl md:text-5xl"
            >
              Showroom Builds <span className="text-primary">&amp; Rides.</span>
            </h2>
            <p className="mt-3 font-body text-sm leading-relaxed text-slate-600 sm:text-base">
              Custom bike handovers, precision servicing, fittings &amp; group rides —{" "}
              <span className="font-semibold text-slate-900">{STORE.social.instagramPosts}+ posts</span> shared from
              our Chennai showroom.
            </p>
          </div>

          <a
            href={STORE.social.instagram}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex shrink-0 items-center justify-center gap-2.5 self-start rounded-full bg-[#0b0f14] px-7 py-4 font-heading text-xs font-extrabold uppercase tracking-[0.16em] text-white transition-all duration-200 hover:bg-[#1a222d] active:scale-[0.98] lg:self-auto"
          >
            <Instagram className="h-4 w-4 text-[#00a6d6]" aria-hidden="true" />
            Follow {STORE.social.instagramHandle}
          </a>
        </div>

        <ul data-ig-grid className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {POSTS.map((item) => (
            <li key={item.id} data-ig-card>
              <a
                href={item.href}
                target="_blank"
                rel="noopener noreferrer"
                className="group flex h-full flex-col overflow-hidden rounded-xl border border-slate-200 bg-white transition-colors duration-200 hover:border-[#0b0f14]"
              >
                <div className="relative aspect-[4/5] overflow-hidden bg-slate-900">
                  <img
                    src={item.image}
                    alt={item.alt}
                    className={`h-full w-full object-cover ${item.objectPosition} transition-transform duration-500 ease-out group-hover:scale-[1.04] motion-reduce:transition-none motion-reduce:group-hover:transform-none`}
                    {...imageLoadingProps()}
                  />
                  <span className="absolute right-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-[#0b0f14]/85 px-2.5 py-1 font-heading text-[10px] font-bold uppercase tracking-[0.14em] text-white backdrop-blur-sm">
                    {item.tag === "Reel" ? (
                      <Play className="h-3 w-3 fill-[#00a6d6] text-[#00a6d6]" aria-hidden="true" />
                    ) : (
                      <Camera className="h-3 w-3 text-[#00a6d6]" aria-hidden="true" />
                    )}
                    {item.tag}
                  </span>
                </div>

                <div className="flex flex-1 flex-col p-5">
                  <span className="font-heading text-[10px] font-extrabold uppercase tracking-[0.18em] text-primary">
                    {item.kicker}
                  </span>
                  <h3 className="mt-1.5 font-heading text-sm font-extrabold leading-snug text-slate-950 transition-colors group-hover:text-primary">
                    {item.title}
                  </h3>
                  <span className="mt-auto pt-3 border-t border-slate-100 font-heading text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500">
                    View on Instagram
                  </span>
                </div>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
};

export default InstagramShowcase;
