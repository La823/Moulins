"use client";

// The Products area's sections, in a row at the top of each page's navy band:
// the catalogue itself, then the lists every product is filed under —
// inventory codes & warehouse zones, licence types, HSN codes & GST, and
// which partner sees which product. One place
// instead of four sidebar links; the sidebar only says "Products".

import Link from "next/link";
import { Barcode, Eye, Package, Receipt, ShieldCheck } from "lucide-react";

export const PRODUCT_SECTIONS = [
  { href: "/panel/products", label: "Catalogue", icon: Package },
  { href: "/panel/products/codes", label: "Inventory codes & zones", icon: Barcode },
  { href: "/panel/products/licences", label: "Licence types", icon: ShieldCheck },
  { href: "/panel/products/hsn", label: "HSN & GST", icon: Receipt },
  { href: "/panel/products/visibility", label: "Visibility", icon: Eye },
];

export default function ProductsSections({ here }) {
  return (
    <nav aria-label="Products sections" className="flex flex-wrap items-center gap-1">
      {PRODUCT_SECTIONS.map(({ href, label, icon: Icon }) => {
        const on = href === here;
        return (
          <Link key={href} href={href} aria-current={on ? "page" : undefined}
            className={`h-8 inline-flex items-center gap-1.5 px-3 rounded-full text-[13px] font-medium transition-colors ${
              on ? "bg-white/15 text-white ring-1 ring-inset ring-gold-400/60" : "text-white/60 hover:text-white hover:bg-white/10"
            }`}>
            <Icon className={`size-3.5 ${on ? "text-gold-300" : ""}`} />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
