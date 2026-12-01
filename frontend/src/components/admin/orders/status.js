import { ArrowRightLeft, Ban, BadgeCheck, Hourglass, Package, PackageCheck, PackageOpen, Truck, Undo2 } from "lucide-react";

// An order's statuses as the admin pages show them: label, icon and colour,
// the usual way through (pending → … → delivered), and the next step from
// each. "transferred" is no longer offered; an old order still in it shows it.
export const ORDER_STATUS = {
  pending: { label: "Pending", icon: Hourglass, cls: "bg-amber-50 text-amber-800 ring-amber-200" },
  confirmed: { label: "Confirmed", icon: BadgeCheck, cls: "bg-blue-50 text-blue-700 ring-blue-200" },
  packing: { label: "Sent to packing", icon: PackageOpen, cls: "bg-orange-50 text-orange-700 ring-orange-200" },
  transferred: { label: "Transferred", icon: ArrowRightLeft, cls: "bg-slate-100 text-slate-600 ring-slate-200" },
  packed: { label: "Packed", icon: Package, cls: "bg-teal-50 text-teal-700 ring-teal-200" },
  shipped: { label: "Shipped", icon: Truck, cls: "bg-indigo-50 text-indigo-700 ring-indigo-200" },
  delivered: { label: "Delivered", icon: PackageCheck, cls: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  cancelled: { label: "Cancelled", icon: Ban, cls: "bg-gray-100 text-gray-500 ring-gray-200 line-through" },
  refunded: { label: "Refunded", icon: Undo2, cls: "bg-rose-50 text-rose-700 ring-rose-200" },
};
// the statuses staff can set, in order
export const ORDER_STATUSES = ["pending", "confirmed", "packing", "packed", "shipped", "delivered", "cancelled", "refunded"];
export const ORDER_FLOW = ["pending", "confirmed", "packing", "packed", "shipped", "delivered"];
export const NEXT_ORDER_STATUS = { pending: "confirmed", confirmed: "packing", packing: "packed", transferred: "packed", packed: "shipped", shipped: "delivered" };
// "Mark …" / "Send to packing" for the next-step button
export const stepLabel = (s) => (s === "packing" ? "Send to packing" : `Mark ${ORDER_STATUS[s].label.toLowerCase()}`);
