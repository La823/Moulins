"use client";

// The supplier panel's Cheques tab, with two small tabs of raw data:
// - Entered here: every cheque or transfer entered in this app for this
//   supplier, cancelled ones too (GET /admin/cheques/register?key=). The
//   Excel import's never show.
// - Marg payments: every payment Marg's ledger shows to this supplier this
//   financial year, as Marg has it (GET /admin/cheques/ledger?key=).

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { Money, StatusBadge } from "@/components/admin/cheques/ui";
import { fmtDate, inr } from "@/lib/format";

function useLoad(url, reload) {
  const [d, setD] = useState(null);
  const [failed, setFailed] = useState("");
  useEffect(() => {
    let off = false;
    apiFetch(url)
      .then((x) => !off && setD(x))
      .catch((e) => !off && setFailed(e.message || "Could not load"));
    return () => {
      off = true;
    };
  }, [url, reload]);
  return [d, failed];
}

const Skeleton = () => <div className="space-y-2 animate-pulse">{[0, 1, 2].map((i) => <div key={i} className="h-12 rounded-xl bg-white border border-stone-200" />)}</div>;

export function ChequesTab({ supplierKey, reload }) {
  const [view, setView] = useState("ours");
  return (
    <div>
      <div className="inline-flex p-0.5 mb-3 rounded-lg bg-gray-100 border border-gray-200/70">
        {[["ours", "Entered here"], ["marg", "Marg payments"]].map(([k, l]) => (
          <button key={k} type="button" onClick={() => setView(k)}
            className={`h-7 px-2.5 rounded-md text-[13px] font-medium ${view === k ? "bg-white text-gray-900 shadow-sm ring-1 ring-gray-200" : "text-gray-600"}`}>{l}</button>
        ))}
      </div>
      {view === "ours" ? <OursList supplierKey={supplierKey} reload={reload} /> : <MargPayments supplierKey={supplierKey} reload={reload} />}
    </div>
  );
}

function MargPayments({ supplierKey, reload }) {
  const [d, failed] = useLoad(`/admin/cheques/ledger?key=${encodeURIComponent(supplierKey)}`, reload);
  if (failed) return <p className="text-[14px] text-gray-600">{failed}</p>;
  if (!d) return <Skeleton />;
  if (!d.party_codes?.length) return <p className="text-[14px] text-gray-500 py-6 text-center">Not linked to a Marg party, so Marg has no payments for it.</p>;
  const pays = (d.months || []).flatMap((m) => m.entries || []).filter((e) => e.kind === "payment")
    .sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  const total = pays.reduce((t, e) => t + e.amount, 0);
  return (
    <div>
      <div className="flex items-center justify-between mb-2 text-[13px] text-gray-600">
        <span>{pays.length} payment{pays.length === 1 ? "" : "s"} in Marg this year{d.ledger?.end ? ` · up to ${fmtDate(d.ledger.end)}` : ""}</span>
        <span>Total <Money v={total} strong className="text-gray-900" /></span>
      </div>
      {pays.length === 0 ? (
        <p className="text-[14px] text-gray-500 py-6 text-center">No payments in Marg this year.</p>
      ) : (
        <div className="rounded-2xl bg-white border border-stone-200 divide-y divide-gray-100">
          {pays.map((e, i) => (
            <div key={i} className="px-3.5 py-2.5 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 text-[14px]">
                  <span className="font-medium text-gray-900">{e.cheque_no ? `Cheque ${e.cheque_no}` : "Payment"}</span>
                  <span className="text-[12px] text-gray-500">{fmtDate(e.date)}</span>
                </div>
                {e.narration && <p className="text-[12px] text-gray-500 truncate" title={e.narration}>{e.narration}</p>}
              </div>
              <Money v={e.amount} className="shrink-0 text-gray-900 font-medium" />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function OursList({ supplierKey, reload }) {
  const [d, failed] = useLoad(`/admin/cheques/register?key=${encodeURIComponent(supplierKey)}`, reload);
  if (failed) return <p className="text-[14px] text-gray-600">{failed}</p>;
  if (!d) return <Skeleton />;
  const list = [...(d.payments || [])].sort((a, b) => (b.payment_date || "").localeCompare(a.payment_date || "") || b.id - a.id);
  const live = list.filter((p) => p.status !== "cancelled");
  return (
    <div>
      <div className="flex items-center justify-between mb-2 text-[13px] text-gray-600">
        <span>{list.length} entered here{list.length > live.length ? ` · ${list.length - live.length} cancelled` : ""}</span>
        <span>Not cancelled <Money v={live.reduce((t, p) => t + p.amount, 0)} strong className="text-gray-900" /></span>
      </div>
      {list.length === 0 ? (
        <p className="text-[14px] text-gray-500 py-6 text-center">No cheques entered for this supplier yet.</p>
      ) : (
        <div className="rounded-2xl bg-white border border-stone-200 divide-y divide-gray-100">
          {list.map((p) => (
            <div key={p.id} className={`px-3.5 py-2.5 flex items-start justify-between gap-3 ${p.status === "cancelled" ? "opacity-60" : ""}`}>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px]">
                  <span className="font-medium text-gray-900 tabular-nums">
                    {p.method === "cheque" ? (p.cheque_no ? `${p.bank ? p.bank + " " : ""}#${p.cheque_no}` : "Cheque, no number yet") : p.method.toUpperCase()}
                  </span>
                  <span className="text-[12px] text-gray-500">{p.payment_date ? fmtDate(p.payment_date) : "no date"}</span>
                  <StatusBadge s={p.status} method={p.method} size="sm" />
                </div>
                {p.invoice_nos?.length > 0 && <p className="text-[12px] text-gray-500 truncate">For {p.invoice_nos.join(", ")}</p>}
                {p.last_remark && <p className="text-[12px] text-amber-800 truncate" title={p.last_remark}>“{p.last_remark}”</p>}
              </div>
              <div className="text-right shrink-0">
                <Money v={p.amount} className="text-gray-900 font-medium" />
                {p.allocated > 0.5 && p.allocated < p.amount - 0.5 && <div className="text-[11px] text-gray-500">{inr(p.allocated)} on bills</div>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
