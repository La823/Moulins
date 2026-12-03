// The permissions laid out for people: sections by the work they cover, each
// a list of areas with See / Change / Delete and any special action. Keys are
// the backend's (internal/models/permissionModel.go). A permission the
// backend adds that isn't placed here still shows, under "Other".

import {
  BadgeIndianRupee, BarChart3, Barcode, BookOpen, Boxes, BriefcaseBusiness, CalendarCheck, CalendarClock, CalendarOff, ClipboardList, Factory,
  FileSpreadsheet, FileText, GraduationCap, Handshake, Home, Inbox, Landmark, LayoutTemplate, ListChecks, Mail, Megaphone, MessagesSquare,
  Package, PackageCheck, Palette, Pill, Receipt, ReceiptText, Settings, ShieldCheck, ShoppingCart, Truck, UserRoundX, Users, UsersRound, Wallet,
  Warehouse,
} from "lucide-react";

// a row: { label, icon, about, view?, edit?, del?, extra?: [[key, label]] }
export const SECTIONS = [
  {
    key: "selling", label: "Selling", icon: ShoppingCart,
    areas: [
      { label: "Orders", icon: ClipboardList, about: "Partners' orders and placing orders for them", view: "orders_view", edit: "orders_edit" },
      { label: "Packing", icon: PackageCheck, about: "Pack orders sent to packing", extra: [["packing_edit", "Pack orders"]] },
      { label: "Quotations", icon: FileText, about: "Prices quoted to customers", view: "quotations_view", edit: "quotations_edit" },
      { label: "Partners", icon: Handshake, about: "Partner accounts, documents and settings", view: "partners_view", edit: "partners_edit", del: "partners_delete", extra: [["partners_credentials", "Phone & password"]] },
      { label: "Partner bills & reports", icon: FileSpreadsheet, about: "A partner's Marg bills, chart and timeline", view: "partner_bills_view" },
      { label: "Payments", icon: BadgeIndianRupee, about: "Payments partners send from the app", view: "payments_view", edit: "payments_edit" },
      { label: "Requests", icon: Inbox, about: "What partners ask for in the app", view: "requests_view", edit: "requests_edit" },
      { label: "Deletion requests", icon: UserRoundX, about: "Accounts people asked to delete", view: "deletion_requests_view", edit: "deletion_requests_edit" },
      { label: "Meetings", icon: MessagesSquare, about: "Meetings logged with partners and doctors", view: "meetings_view" },
      { label: "Assignments", icon: Users, about: "Which staff look after which partners", view: "assignments_view", edit: "assignments_edit", del: "assignments_delete" },
    ],
  },
  {
    key: "products", label: "Products & stock", icon: Package,
    areas: [
      { label: "Products", icon: Pill, about: "The catalogue, its content, codes and visibility", view: "products_view", edit: "products_edit", del: "products_delete" },
      { label: "Marg products & parties", icon: Barcode, about: "Marg's item master and ledger parties", view: "marg_master_view", edit: "marg_master_edit" },
      { label: "Marg stock", icon: Warehouse, about: "Stock and batches from Marg", view: "marg_stock_view" },
    ],
  },
  {
    key: "buying", label: "Buying", icon: Factory,
    areas: [
      { label: "Purchase orders", icon: ListChecks, about: "POs, the PO master list and product specs", view: "purchase_orders_view", edit: "purchase_orders_edit", del: "purchase_orders_delete" },
      { label: "Manufacturers", icon: Factory, about: "Who makes our products", view: "manufacturers_view", edit: "manufacturers_edit", del: "manufacturers_delete" },
      { label: "Demand & reorder", icon: Boxes, about: "What needs ordering (seeing it needs Analysis)", extra: [["marg_demand_edit", "Act on it"]] },
      { label: "Transports", icon: Truck, about: "The transporters orders ship with", edit: "transports_edit", del: "transports_delete" },
    ],
  },
  {
    key: "money", label: "Money", icon: Wallet,
    areas: [
      { label: "Cheques", icon: Landmark, about: "What we owe suppliers, writing and printing cheques", view: "cheques_view", edit: "cheques_edit" },
      { label: "Bank statements", icon: Receipt, about: "The daily HDFC statements", view: "bank_statements_view" },
      { label: "Marg accounts", icon: BookOpen, about: "Marg's ledger and last year's Day Book", view: "marg_accounts_view" },
      { label: "Partner ledgers", icon: FileText, about: "Ledger PDFs uploaded for partners", view: "ledger_view", edit: "ledger_edit" },
    ],
  },
  {
    key: "analysis", label: "Analysis", icon: BarChart3,
    areas: [
      { label: "Analysis", icon: BarChart3, about: "Sales, customers, ratings, suppliers and products", view: "marg_analysis_view" },
      { label: "Marg bills", icon: ReceiptText, about: "Every Marg bill", view: "marg_bills_view", extra: [["marg_bills_sync", "Sync now"]] },
      { label: "Freight bills", icon: Truck, about: "What transporters charge us", view: "freight_bills_view", extra: [["freight_bills_edit", "Add bills"]] },
    ],
  },
  {
    key: "team", label: "Team", icon: UsersRound,
    areas: [
      { label: "Employees", icon: BriefcaseBusiness, about: "Staff logins and their permissions", view: "employees_view", edit: "employees_edit", del: "employees_delete" },
      { label: "Admins", icon: ShieldCheck, about: "Who has full access", view: "admins_view" },
      { label: "Attendance", icon: CalendarCheck, about: "From the fingerprint scanner", view: "etime_view", extra: [["etime_edit", "Sync"]] },
      { label: "Leaves", icon: CalendarOff, about: "Leave and missed-punch requests", view: "leaves_view", extra: [["leaves_edit", "Approve"]] },
      { label: "Manual attendance", icon: CalendarClock, about: "Attendance marked by hand", view: "attendance_view", edit: "attendance_edit", del: "attendance_delete" },
    ],
  },
  {
    key: "marketing", label: "Marketing & app", icon: Megaphone,
    areas: [
      { label: "Notifications", icon: Megaphone, about: "Send notifications to the app", view: "notifications_view", edit: "notifications_edit" },
      { label: "Broadcast lists", icon: Users, about: "Who notifications go to", view: "broadcast_lists_view", edit: "broadcast_lists_edit", del: "broadcast_lists_delete" },
      { label: "Homepage", icon: Home, about: "The app's and website's home page", view: "homepage_view", edit: "homepage_edit", del: "homepage_delete" },
      { label: "Graphics design", icon: Palette, about: "Designs and creatives", view: "graphics_design_view", edit: "graphics_design_edit", del: "graphics_design_delete" },
      { label: "Email templates", icon: Mail, about: "Emails the app sends", view: "email_templates_view", edit: "email_templates_edit" },
      { label: "Careers", icon: LayoutTemplate, about: "Job posts and applications", view: "careers_view", edit: "careers_edit", del: "careers_delete" },
      { label: "Learning", icon: GraduationCap, about: "Training content for staff", view: "learning_view", edit: "learning_edit", del: "learning_delete" },
    ],
  },
  {
    key: "settings", label: "Settings", icon: Settings,
    areas: [{ label: "Settings", icon: Settings, about: "The panel's and app's settings", view: "settings_view", edit: "settings_edit" }],
  },
];

// every key a row uses
export const keysOf = (a) => [a.view, a.edit, a.del, ...(a.extra || []).map(([k]) => k)].filter(Boolean);

// sections with a final "Other" for any permission not placed above
export function sectionsFor(all) {
  const placed = new Set(SECTIONS.flatMap((s) => s.areas.flatMap(keysOf)));
  const known = new Set(all.map((p) => p.key));
  const sections = SECTIONS.map((s) => ({ ...s, areas: s.areas.map((a) => ({ ...a, keys: keysOf(a).filter((k) => known.has(k)) })).filter((a) => a.keys.length) })).filter((s) => s.areas.length);
  const other = all.filter((p) => !placed.has(p.key));
  if (other.length)
    sections.push({
      key: "other", label: "Other", icon: Settings,
      areas: other.map((p) => ({ label: p.label, icon: Settings, about: p.desc, extra: [[p.key, "On"]], keys: [p.key] })),
    });
  return sections;
}

// one line per permission in plain words, for the role grid:
// "See orders", "Change orders", "Delete products", "Attendance: Sync"
export function actionsOf(area) {
  const thing = area.label.toLowerCase();
  const out = [];
  if (area.view) out.push({ key: area.view, kind: "see", text: `See ${thing}` });
  if (area.edit) out.push({ key: area.edit, kind: "change", text: `Change ${thing}` });
  if (area.del) out.push({ key: area.del, kind: "delete", text: `Delete ${thing}` });
  (area.extra || []).forEach(([k, l]) => out.push({ key: k, kind: "extra", text: `${area.label}: ${l.toLowerCase()}` }));
  return out.filter((x) => !area.keys || area.keys.includes(x.key));
}

// the keys a key needs on as well: anything in a row needs its See
export function needs(area, key) {
  return area.view && key !== area.view ? [area.view] : [];
}
