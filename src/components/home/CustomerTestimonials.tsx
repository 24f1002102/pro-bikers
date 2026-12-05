import { Star } from "lucide-react";
import rameshImg from "@/assets/reviewer-ramesh.jpg";
import { STORIES } from "@/components/about/ride/content";
import { imageLoadingProps } from "@/lib/image";

const CustomerTestimonials = () => {
  const realTestimonials = [
    { ...STORIES[0], avatar: rameshImg, initials: "RC" },
    { ...STORIES[1], avatar: null, initials: "AN" },
    { ...STORIES[2], avatar: null, initials: "PS" },
  ];

  return (
    <section aria-labelledby="testimonials-title" className="bg-white py-16 md:py-24">
      <div className="container mx-auto px-4 md:px-6">
        <div className="mx-auto mb-12 max-w-4xl text-center md:mb-14">
          <p className="mb-3 inline-flex items-center gap-3 font-heading text-xs font-extrabold uppercase tracking-[0.2em] text-primary">
            <span className="h-px w-8 bg-[#00a6d6]" aria-hidden="true" />
            Verified Riders
            <span className="h-px w-8 bg-[#00a6d6]" aria-hidden="true" />
          </p>
          <h2
            id="testimonials-title"
            className="font-display text-3xl font-black uppercase leading-[1.03] tracking-tight text-slate-950 sm:text-4xl md:text-5xl"
          >
            What Chennai <span className="text-primary">Riders Say.</span>
          </h2>
        </div>

        <ul className="grid grid-cols-1 gap-6 md:grid-cols-3">
          {realTestimonials.map((t) => (
            <li key={t.id} className="h-full">
              <article className="flex h-full flex-col rounded-xl border border-slate-200 bg-white p-7 transition-colors duration-200 hover:border-[#0b0f14]">
                <div className="mb-4 flex items-center justify-between gap-2">
                  <div className="flex gap-1" aria-label={`${t.rating} out of 5 stars`}>
                    {Array.from({ length: t.rating }).map((_, idx) => (
                      <Star key={idx} className="h-4 w-4 fill-[#F5A623] text-[#F5A623]" aria-hidden="true" />
                    ))}
                  </div>
                  <span className="font-heading text-[10px] font-bold uppercase tracking-[0.14em] text-primary">
                    {t.bikes}
                  </span>
                </div>

                <blockquote className="mb-6 flex-1 font-body text-sm leading-relaxed text-slate-700">
                  “{t.comment}”
                </blockquote>

                <div className="flex items-center gap-3.5 border-t border-slate-100 pt-4">
                  {t.avatar ? (
                    <img
                      src={t.avatar}
                      alt={`${t.name} inside Pro-Bikers showroom`}
                      className="h-11 w-11 rounded-full object-cover object-top border border-[#00a6d6]/40"
                      {...imageLoadingProps()}
                    />
                  ) : (
                    <div
                      aria-hidden="true"
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-slate-950 font-heading text-xs font-extrabold text-white"
                    >
                      {t.initials}
                    </div>
                  )}
                  <div>
                    <h3 className="font-heading text-sm font-extrabold text-slate-950">
                      {t.name}
                    </h3>
                    <p className="font-body text-xs text-slate-500">{t.role}</p>
                  </div>
                </div>
              </article>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
};

export default CustomerTestimonials;
