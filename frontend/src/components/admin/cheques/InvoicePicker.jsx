"use client";

import { useRef, useState } from "react";
import { FileMinus, Receipt, Search, X } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { inputCls } from "@/components/admin/cheques/ui";

// Picking the Marg purchase invoices a payment pays, and how much of each —
// used by the cheque register and the cheque writer. A debit note can be
// picked too: it takes its amount off the cheque.

// Invoices handed from the register's "To be paid" list to the cheque writer.
export const PAY_KEY = "cheques.payInvoices";
// The cheque batch kept in this browser (cheques page), and the flag the
// register sets to open the Batch tab after adding to it.
export const BATCH_KEY = "cheques.batch";
export const OPEN_BATCH_KEY = "cheques.openBatch";

export const inr = (v) =>
  "₹" + (Number(v) || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const isNote = (inv) => inv.kind === "debit_note";

// What is left of an invoice (or note), leaving out `own` — the amount this
// payment already takes from it, when editing a payment.
export const outstanding = (inv, own = 0) =>
  Math.max(0, Math.abs(inv.total || 0) - (inv.used ?? inv.used_total ?? 0) + Math.abs(own));

// An invoice as a short label: the supplier's bill no., else Marg's.
export const invoiceLabel = (inv) =>
  inv.source === "app" || String(inv.invoice_key).startsWith("app:")
    ? "Debit note made here (not in Marg yet)"
    : `${isNote(inv) ? "Debit note " : ""}${inv.supplier_bill_no || inv.marg_no || inv.invoice_key}`;

export const fmtDate = (d) =>
  d ? new Date(d + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "";

// A link as the API takes it: a note's amount goes negative.
export const toLinks = (links) =>
  links.map((l) => ({ invoice_key: l.inv.invoice_key, amount: (isNote(l.inv) ? -1 : 1) * Math.abs(Number(l.amount) || 0) }));

// What the links come to: invoices less notes.
export const linksTotal = (links) =>
  links.reduce((s, l) => s + (isNote(l.inv) ? -1 : 1) * Math.abs(Number(l.amount) || 0), 0);


// links: [{ inv: <invoice from the API>, amount: "123.00", own: <amount saved before> }]
// manufacturerId: when set, the list shows that manufacturer's open invoices.
export default function InvoicePicker({ links, setLinks, total, manufacturerId }) {
  const [q, setQ] = useState("");
  const [list, setList] = useState([]);
  const [open, setOpen] = useState(false);
  const timer = useRef(null);
  const seq = useRef(0);

  const search = (text) => {
    clearTimeout(timer.current);
    const t = text.trim();
    if (!manufacturerId && t.length < 2) return setList([]);
    timer.current = setTimeout(async () => {
      const n = ++seq.current;
      try {
        const qs = new URLSearchParams({ search: t });
        if (manufacturerId) {
          qs.set("manufacturer", manufacturerId);
          if (!t) qs.set("open", "1");
        }
        const res = await apiFetch(`/admin/cheques/invoices?${qs}`);
        if (n === seq.current) setList(res.invoices || []);
      } catch {
        if (n === seq.current) setList([]);
      }
    }, t ? 250 : 0);
  };
  const add = (inv) => {
    if (links.some((l) => l.inv.invoice_key === inv.invoice_key)) return;
    setLinks([...links, { inv, amount: outstanding(inv).toFixed(2), own: 0 }]);
    setQ("");
    setList([]);
    setOpen(false);
  };
  const split = linksTotal(links);
  const left = (Number(total) || 0) - split;
  const shown = list.filter((inv) => !links.some((l) => l.inv.invoice_key === inv.invoice_key));

  return (
    <div>
      {links.length > 0 && (
        <div className="rounded-xl border border-gray-200 divide-y divide-gray-100 mb-2 overflow-hidden">
          {links.map((l, i) => {
            const note = isNote(l.inv);
            return (
              <div key={l.inv.invoice_key} className={`flex items-center gap-3 px-3 py-2.5 ${note ? "bg-emerald-50/40" : ""}`}>
                {note ? <FileMinus className="size-4 text-emerald-600 shrink-0" /> : <Receipt className="size-4 text-gray-300 shrink-0" />}
                <div className="flex-1 min-w-0">
                  <div className={`text-[14px] truncate ${note ? "text-emerald-700" : "text-gray-900"}`}>{invoiceLabel(l.inv)}</div>
                  <div className="text-[12px] text-gray-500 truncate tabular-nums">
                    {[l.inv.marg_no, fmtDate(l.inv.bill_date), l.inv.supplier].filter(Boolean).join(" · ")}
                    {l.inv.total != null ? ` · ${note ? "unused" : "unpaid"} ${inr(outstanding(l.inv, l.own))}` : " · no longer in Marg"}
                  </div>
                </div>
                <div className="relative">
                  <span className={`absolute left-2 top-1/2 -translate-y-1/2 text-[13px] ${note ? "text-emerald-600" : "text-gray-400"}`}>{note ? "−₹" : "₹"}</span>
                  <input
                    value={l.amount}
                    onChange={(e) => setLinks(links.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))}
                    inputMode="decimal"
                    className={`w-32 h-9 ${note ? "pl-7" : "pl-5"} pr-2 rounded-lg border border-gray-300 text-[14px] text-right tabular-nums focus:outline-none focus:ring-4 focus:ring-indigo-100 focus:border-indigo-500`}
                  />
                </div>
                <button type="button" onClick={() => setLinks(links.filter((_, j) => j !== i))} className="p-1.5 rounded-md text-gray-400 hover:text-red-600 hover:bg-red-50" title="Unlink" aria-label="Unlink">
                  <X className="size-4" />
                </button>
              </div>
            );
          })}
          <div className={`px-3 py-2 text-[12px] font-medium flex justify-between tabular-nums ${Math.abs(left) < 0.005 ? "bg-emerald-50 text-emerald-700" : left < 0 ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-800"}`}>
            <span>Bills less notes {inr(split)}</span>
            <span>{left < -0.004 ? `${inr(-left)} more than the payment` : left > 0.004 ? `${inr(left)} not split` : "✓ matches the payment"}</span>
          </div>
        </div>
      )}
      <div className="relative">
        <Search className="size-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          value={q}
          placeholder={manufacturerId ? "Link a bill — pick from the list or type a bill no." : "Link a bill — type bill no. or supplier"}
          autoComplete="off"
          className={`${inputCls} pl-9`}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
            search(e.target.value);
          }}
          onFocus={() => {
            setOpen(true);
            if (!q) search("");
          }}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
        />
        {open && shown.length > 0 && (
          <ul className="absolute z-30 left-0 right-0 mt-1 bg-white border border-gray-200 rounded-xl shadow-xl max-h-72 overflow-auto divide-y divide-gray-50">
            {shown.map((inv) => (
              <li
                key={inv.invoice_key}
                onMouseDown={(e) => {
                  e.preventDefault();
                  add(inv);
                }}
                className="px-3 py-2 cursor-pointer hover:bg-indigo-50/60"
              >
                <div className="flex items-baseline gap-2">
                  <span className={`text-[14px] ${isNote(inv) ? "text-emerald-700" : "text-gray-900"}`}>{invoiceLabel(inv)}</span>
                  <span className="ml-auto text-[13px] text-gray-600 tabular-nums">{inr(outstanding(inv))}</span>
                </div>
                <span className="block text-[12px] text-gray-500 tabular-nums">
                  {[inv.marg_no, fmtDate(inv.bill_date), inv.supplier].filter(Boolean).join(" · ")} · of {inr(inv.total)}
                  {inv.due_on ? ` · due ${fmtDate(inv.due_on)}` : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
