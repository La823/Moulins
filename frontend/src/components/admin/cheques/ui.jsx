"use client";

// The cheque pages' own parts on top of the shared kit (components/admin/ui/kit):
// where a payment is, the payment methods, the register's bank names.

import { Ban, Building2, CircleCheck, FileCheck2, HandCoins, Hourglass } from "lucide-react";
import { StatusBadge as KitStatusBadge } from "@/components/admin/ui/kit";

export * from "@/components/admin/ui/kit";

// Where a payment is: queued for printing → made → in the office → handed
// over → cleared (or cancelled). Each has its own colour and icon.
export const STATUS = {
  queued: { label: "Queued", icon: Hourglass, cls: "bg-slate-100 text-slate-700 ring-slate-300/60" },
  made: { label: "Made", icon: FileCheck2, cls: "bg-blue-50 text-blue-700 ring-blue-200" },
  in_office: { label: "In office", icon: Building2, cls: "bg-amber-50 text-amber-800 ring-amber-200" },
  handed_over: { label: "Handed over", icon: HandCoins, cls: "bg-violet-50 text-violet-700 ring-violet-200" },
  cleared: { label: "Cleared", icon: CircleCheck, cls: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  cancelled: { label: "Cancelled", icon: Ban, cls: "bg-gray-100 text-gray-500 ring-gray-200 line-through" },
};
export const STATUS_KEYS = Object.keys(STATUS);
// The usual next step from each status.
export const NEXT_STATUS = { made: "in_office", in_office: "handed_over", handed_over: "cleared" };
export const FLOW = ["made", "in_office", "handed_over", "cleared"];
// Banks as the register spells them (the cheque book counter matches on these).
export const REGISTER_BANKS = ["HDFC", "ICICI BANK", "Indian Bank"];
export const METHODS = { cheque: "Cheque", neft: "NEFT", rtgs: "RTGS", imps: "IMPS", upi: "UPI", cash: "Cash", other: "Other" };

// A payment not by cheque has no cheque steps: it is paid, or sent and not
// yet confirmed (stored as cleared / made).
export const NONCHEQUE_STATUS = {
  cleared: { label: "Paid", icon: CircleCheck, cls: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  made: { label: "Initiated", icon: Hourglass, cls: "bg-amber-50 text-amber-800 ring-amber-200" },
};

// A payment's status. method: a payment not by cheque (cash, NEFT, UPI…)
// that is done reads "Paid · Cash" rather than a cheque's "Cleared".
export function StatusBadge({ method, ...props }) {
  if (method && method !== "cheque" && NONCHEQUE_STATUS[props.s]) {
    const x = NONCHEQUE_STATUS[props.s];
    const map = { [props.s]: { ...x, label: `${x.label} · ${METHODS[method] || method}` } };
    return <KitStatusBadge map={map} {...props} />;
  }
  return <KitStatusBadge map={STATUS} {...props} />;
}
