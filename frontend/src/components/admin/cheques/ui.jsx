"use client";

// The cheque pages' own parts on top of the shared kit (components/admin/ui/kit):
// where a payment is, the payment methods, the register's bank names.

import { Ban, Building2, CircleAlert, CircleCheck, CircleDashed, FileCheck2, HandCoins, Hourglass, Layers, Send } from "lucide-react";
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

// ---- where a bill stands ------------------------------------------------------------

// A bill by its payments: a cheque in the print queue (yellow), a cheque made
// or printed and given out, or a transfer sent but not confirmed (blue),
// paid (green), part paid or unpaid. remaining: what is left on the bill.
export const PAY_STATES = {
  unpaid: { label: "Unpaid", icon: CircleDashed, cls: "bg-gray-100 text-gray-600 ring-gray-200", row: "hover:bg-gray-50/60" },
  part: { label: "Part paid", icon: CircleAlert, cls: "bg-amber-50 text-amber-800 ring-amber-200", row: "hover:bg-gray-50/60" },
  queued: { label: "In print queue", icon: Layers, cls: "bg-yellow-100 text-yellow-800 ring-yellow-300", row: "bg-yellow-50 hover:bg-yellow-100/70" },
  given: { label: "Cheque given", icon: FileCheck2, cls: "bg-blue-100 text-blue-800 ring-blue-300", row: "bg-blue-50 hover:bg-blue-100/60" },
  initiated: { label: "Initiated", icon: Send, cls: "bg-blue-100 text-blue-800 ring-blue-300", row: "bg-blue-50 hover:bg-blue-100/60" },
  paid: { label: "Paid", icon: CircleCheck, cls: "bg-emerald-100 text-emerald-800 ring-emerald-300", row: "bg-emerald-50 hover:bg-emerald-100/60" },
};

export function billPayState(payments, remaining) {
  const live = (payments || []).filter((x) => x.status !== "cancelled");
  if (live.some((x) => x.status === "queued")) return "queued";
  const out = live.filter((x) => x.status !== "cleared");
  if (out.length) return out.some((x) => x.method === "cheque") ? "given" : "initiated";
  if (remaining > 0.5) return live.length ? "part" : "unpaid";
  return "paid";
}

export function PayStateBadge({ state }) {
  const S = PAY_STATES[state];
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full ring-1 ring-inset text-[12px] font-medium whitespace-nowrap ${S.cls}`}>
      <S.icon className="size-3.5" /> {S.label}
    </span>
  );
}

// Where Marg's side of a comparison comes from: its live ledger (synced
// every 15 minutes), or — when that isn't fresh — the last Day Book upload.
export function LedgerSource({ ledger, end, className = "" }) {
  if (ledger?.live)
    return (
      <span className={`inline-flex items-center gap-1.5 text-[13px] text-emerald-700 ${className}`} title="Marg's ledger, synced every 15 minutes">
        <span className="relative flex size-2"><span className="absolute inline-flex size-full rounded-full bg-emerald-400 opacity-60 animate-ping" /><span className="relative inline-flex size-2 rounded-full bg-emerald-500" /></span>
        Live from Marg{ledger.synced_at ? ` · synced ${new Date(ledger.synced_at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}` : ""}
      </span>
    );
  const to = end || ledger?.end;
  return (
    <span className={`inline-flex items-center gap-1.5 text-[13px] text-gray-500 ${className}`}>
      <span className="size-2 rounded-full bg-gray-300" />
      {to ? `Marg's figures to ${new Date(to + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}` : "No Marg ledger yet"}
    </span>
  );
}
