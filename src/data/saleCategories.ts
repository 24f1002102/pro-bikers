export interface SaleSubcategory {
  key: string;
  label: string;
  href: string;
  badge?: string;
  description: string;
}

export const saleSubcategories: SaleSubcategory[] = [
  {
    key: "all",
    label: "All Sale Deals",
    href: "/sales",
    description: "Browse all discounted bikes, components, gear, and exclusive showroom specials.",
  },
  {
    key: "demo-display",
    label: "Demo & Display",
    href: "/sales?category=demo-display",
    badge: "Showroom",
    description: "Showroom floor models & test ride bikes, professionally checked with full warranty.",
  },
  {
    key: "special-offers",
    label: "Special Offers",
    href: "/sales?category=special-offers",
    badge: "Hot Deals",
    description: "Limited-time promotional discounts, bundled packages, and flash savings.",
  },
  {
    key: "pre-loved",
    label: "Pre-Loved Bikes",
    href: "/sales?category=pre-loved",
    badge: "Certified",
    description: "Certified pre-owned bicycles, inspected and tuned by master mechanics.",
  },
  {
    key: "open-box",
    label: "Open Box",
    href: "/sales?category=open-box",
    badge: "Save More",
    description: "Customer returns or unsealed packaging in 100% brand-new working condition.",
  },
  {
    key: "new-take-offs",
    label: "New Take-Offs",
    href: "/sales?category=new-take-offs",
    badge: "OEM Surplus",
    description: "Unridden brand-new components & wheels removed from brand-new showroom builds.",
  },
  {
    key: "refurbished",
    label: "Refurbished",
    href: "/sales?category=refurbished",
    badge: "Restored",
    description: "Fully overhauled and refurbished bikes with new consumables and bearings.",
  },
  {
    key: "clearance",
    label: "Clearance",
    href: "/sales?category=clearance",
    badge: "Up to 40% Off",
    description: "End of season inventory clearance — final markdowns on last units in stock.",
  },
];
