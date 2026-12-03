import { Link, useLocation } from "react-router-dom";
import { useEffect } from "react";
import { ArrowRight, Wrench, ShoppingBag, Home } from "lucide-react";
import PageShell from "@/components/PageShell";

const DESTINATIONS = [
  { label: "Shop bikes", body: "Road, gravel, MTB and city bikes in stock.", href: "/shop", Icon: ShoppingBag },
  { label: "Book a service", body: "Workshop packages from a safety check up.", href: "/servicing", Icon: Wrench },
  { label: "Back to home", body: "Start again from the Pro-Bikers home page.", href: "/", Icon: Home },
];

const NotFound = () => {
  const location = useLocation();

  useEffect(() => {
    console.error("404 Error: User attempted to access non-existent route:", location.pathname);
  }, [location.pathname]);

  return (
    <PageShell>
      <section className="relative overflow-hidden bg-[#0b0f14] text-white">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -right-6 top-1/2 -translate-y-1/2 select-none font-display text-[clamp(10rem,30vw,26rem)] leading-none text-white/[0.04]"
        >
          404
        </span>
        <div className="container relative mx-auto px-5 py-24 md:px-8 md:py-32">
          <p className="text-[12px] font-semibold uppercase tracking-[0.22em] text-primary">Error 404 · Page not found</p>
          <h1 className="mt-4 max-w-2xl uppercase leading-[0.98] text-[clamp(2.25rem,6vw,4.5rem)]">
            Looks like you took a <span className="text-primary">wrong turn.</span>
          </h1>
          <p className="mt-5 max-w-xl text-[15px] leading-relaxed text-white/70">
            The page <code className="rounded bg-white/10 px-1.5 py-0.5 text-[13px] text-white/90">{location.pathname}</code> doesn't exist or
            has moved. Here are a few good places to pick the ride back up.
          </p>
        </div>
      </section>

      <section className="container mx-auto px-5 py-14 md:px-8 md:py-20">
        <ul className="grid gap-5 md:grid-cols-3">
          {DESTINATIONS.map(({ label, body, href, Icon }) => (
            <li key={href}>
              <Link
                to={href}
                className="group flex h-full flex-col rounded-2xl border border-border bg-white p-6 transition-all hover:-translate-y-0.5 hover:border-[#0b0f14] hover:shadow-[0_18px_40px_-24px_rgba(15,23,42,0.35)]"
              >
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#0b0f14] text-white">
                  <Icon className="h-5 w-5" />
                </span>
                <span className="mt-5 font-heading text-[17px] font-bold uppercase tracking-wide text-[#0b0f14]">{label}</span>
                <span className="mt-1.5 text-[14px] text-muted-foreground">{body}</span>
                <span className="mt-5 inline-flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wider text-primary">
                  Go <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </PageShell>
  );
};

export default NotFound;
