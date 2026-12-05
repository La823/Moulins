"use client";

// The one header over every Analysis page: the navy band with a tab per part —
// Overview · Day to day · Sales · Customers · Ratings · Suppliers · Products ·
// Bills — so moving between them is one click, never back to a menu. Tabs keep
// the page-wide settings (period, running month, GST) as you move. Bills shows
// for anyone with Marg bills access; the rest need Analysis access, and a
// bills-only user who lands elsewhere is taken to Bills.

import { useEffect } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { BarChart3, CalendarDays, Factory, FlaskConical, LayoutGrid, Pill, ReceiptText, Star, TrendingUp, Truck, Users } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import PageHeader from "@/components/admin/ui/PageHeader";
import { SETTING_KEYS } from "./common";

const BASE = "/panel/marg-analysis";
const TABS = [
  { k: "overview", label: "Overview", icon: LayoutGrid, path: "", also: ["/years"] },
  { k: "daily", label: "Day to day", icon: CalendarDays, path: "/daily" },
  { k: "sales", label: "Sales", icon: TrendingUp, path: "/net-sales", also: ["/freight"] },
  { k: "customers", label: "Customers", icon: Users, path: "/customers" },
  { k: "ratings", label: "Ratings", icon: Star, path: "/customer-ratings" },
  { k: "suppliers", label: "Suppliers", icon: Factory, path: "/suppliers" },
  { k: "products", label: "Products", icon: Pill, path: "/products" },
  // sales by product form and pack size (liquids first)
  { k: "forms", label: "Forms", icon: FlaskConical, path: "/forms" },
  { k: "bills", label: "Bills", icon: ReceiptText, path: "/bills", perm: "marg_bills_view" },
  // what transporters charge us (entered by the dispatch team in the MPPL Team app)
  { k: "freight-bills", label: "Freight bills", icon: Truck, path: "/freight-bills", perm: "freight_bills_view" },
];

const tabOf = (pathname) => {
  const rest = pathname.slice(BASE.length) || "";
  const hit = (p) => (p === "" ? rest === "" || rest === "/" : rest === p || rest.startsWith(p + "/"));
  return TABS.find((t) => hit(t.path) || (t.also || []).some(hit))?.k || "overview";
};

export default function AnalysisNav() {
  const pathname = usePathname() || BASE;
  const params = useSearchParams();
  const router = useRouter();
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const perms = user?.permissions || [];
  const can = (p) => isAdmin || perms.includes(p);
  const tabs = TABS.filter((t) => can(t.perm || "marg_analysis_view"));
  const active = tabOf(pathname);

  // no report access: go to the first tab this user may open (Bills, Freight bills)
  useEffect(() => {
    if (!user || can("marg_analysis_view") || tabs.some((t) => t.k === active)) return;
    if (tabs[0]) router.replace(`${BASE}${tabs[0].path}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, active]);

  // carry period / running month / GST between the report tabs
  const carry = new URLSearchParams();
  SETTING_KEYS.forEach((k) => params.get(k) != null && carry.set(k, params.get(k)));
  const q = carry.toString();

  return (
    <PageHeader
      icon={BarChart3}
      title="Analysis"
      subtitle="This financial year from Marg: sales, customers, suppliers, products and every bill."
      tabs={tabs.map((t) => ({ ...t, href: `${BASE}${t.path}${q && !["bills", "freight-bills", "ratings", "daily"].includes(t.k) ? `?${q}` : ""}` }))}
      active={active}
      onTab={() => {}}
    />
  );
}
