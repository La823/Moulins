"use client";

// A manufacturer's account in Marg's live ledger, for the manufacturers list
// (admins only): what we owe now, the year's bills and payments, and the
// latest entries with the balance after each. Backend: GET
// /admin/cheques/ledger?manufacturer=<id> (internal/cheques/ledger.go).

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, BookOpen, FileMinus, Receipt, Scale, Wallet } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { LedgerSource, Money } from "@/components/admin/cheques/ui";
import { fmtDate } from "@/lib/format";

const KINDS = {
  purchase: { label: "Bill", icon: Receipt, cls: "text-gray-700" },
  payment: { label: "Payment", icon: Wallet, cls: "text-emerald-700" },
  debit_note: { label: "Debit note", icon: FileMinus, cls: "text-emerald-700" },
  credit_note: { label: "Credit note", icon: FileMinus, cls: "text-amber-700" },
};

// "We owe ₹x" / "Advance ₹x", for a list row
export function OwedChip({ owed }) {
  if (owed == null) return null;
  const adv = owed < -0.5;
  return (
    <span title="What Marg's ledger says we owe them now"
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[12px] font-medium tabular-nums ring-1 ring-inset ${adv ? "bg-emerald-50 text-emerald-700 ring-emerald-200" : Math.abs(owed) < 0.5 ? "bg-gray-50 text-gray-500 ring-gray-200" : "bg-white text-gray-800 ring-gray-200"}`}>
      {adv ? "Advance" : Math.abs(owed) < 0.5 ? "Settled" : "We owe"} {Math.abs(owed) >= 0.5 && <Money v={Math.abs(owed)} />}
    </span>
  );
}

// manufacturerId, or accountKey ("m:<id>" / "p:<party code>") for any supplier;
// hideLink leaves out the way to the cheque check; flat drops the top rule.
export default function MargLedgerPanel({ manufacturerId, accountKey, hideLink, flat }) {
  const [a, setA] = useState(null);
  const [failed, setFailed] = useState("");
  useEffect(() => {
    let off = false;
    apiFetch(accountKey ? `/admin/cheques/ledger?key=${encodeURIComponent(accountKey)}` : `/admin/cheques/ledger?manufacturer=${manufacturerId}`)
      .then((x) => !off && setA(x))
      .catch((e) => !off && setFailed(e.message || "Could not load the ledger"));
    return () => {
      off = true;
    };
  }, [manufacturerId, accountKey]);
  const wrap = flat ? "" : "mt-5 pt-4 border-t border-gray-100";

  const head = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mb-3">
      <BookOpen className="size-4 text-gray-400" />
      <span className="text-sm font-semibold text-gray-900">Marg ledger</span>
      {a && <LedgerSource ledger={a.ledger} />}
      {a?.party_codes?.length > 0 && <span className="text-[12px] text-gray-400 tabular-nums">Marg {a.party_codes.join(", ")}</span>}
    </div>
  );
  if (failed) return <div className={wrap}>{head}<p className="text-sm text-gray-500">{failed}</p></div>;
  if (!a)
    return (
      <div className={wrap}>
        {head}
        <div className="grid grid-cols-4 gap-3 animate-pulse">{[0, 1, 2, 3].map((i) => <div key={i} className="h-14 rounded-lg bg-gray-100" />)}</div>
      </div>
    );
  if (!a.party_codes.length)
    return <div className={wrap}>{head}<p className="text-sm text-gray-500">Not linked to a Marg party yet — link it under Cheques › Suppliers › Credit &amp; Marg links.</p></div>;

  const tiles = [
    ["Opening (1 Apr)", a.opening, "we owed"],
    ["Bills this year", a.purchases, null],
    ["Paid this year", a.payments, null],
    ["We owe now", a.owed, a.owed != null && a.owed < -0.5 ? "advance" : null],
  ];
  return (
    <div className={wrap}>
      {head}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
        {tiles.map(([label, v, sub], i) => (
          <div key={label} className={`rounded-lg border px-3 py-2 ${i === 3 ? "border-gray-300 bg-gray-50" : "border-gray-200"}`}>
            <div className="text-[11px] font-medium text-gray-500 uppercase tracking-wide">{label}</div>
            {v == null ? <div className="text-gray-300">—</div> : <Money v={Math.abs(v)} className={`block text-[15px] font-semibold ${i === 3 && v < -0.5 ? "text-emerald-700" : "text-gray-900"}`} />}
            {sub && v != null && Math.abs(v) >= 0.5 && <div className="text-[11px] text-gray-500">{v < 0 && i === 0 ? "advance" : sub}</div>}
          </div>
        ))}
      </div>
      {a.entries.length === 0 ? (
        <p className="text-sm text-gray-500">No entries this year.</p>
      ) : (
        <div className="rounded-lg border border-gray-200 overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-[11px] font-semibold uppercase tracking-wide text-gray-500">
              <tr>
                <th className="text-left px-3 py-2">Date</th>
                <th className="text-left px-3 py-2">Entry</th>
                <th className="text-right px-3 py-2">Amount</th>
                <th className="text-right px-3 py-2">We owe after</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {a.entries.map((e, i) => {
                const K = KINDS[e.kind] || { label: e.kind, icon: Scale, cls: "text-gray-600" };
                return (
                  <tr key={i}>
                    <td className="px-3 py-2 whitespace-nowrap text-gray-600 tabular-nums">{fmtDate(e.date)}</td>
                    <td className="px-3 py-2 max-w-md">
                      <span className={`inline-flex items-center gap-1.5 font-medium ${K.cls}`}>
                        <K.icon className="size-3.5" /> {K.label}
                        {e.cheque_no && <span className="text-gray-900 tabular-nums">#{e.cheque_no}</span>}
                      </span>
                      <div className="text-[12px] text-gray-500 truncate" title={e.narration}>{e.narration}</div>
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      <Money v={Math.abs(e.amount)} className={e.amount > 0 ? "text-emerald-700" : "text-gray-900"} />
                      <div className="text-[11px] text-gray-400">{e.amount > 0 ? "paid / taken off" : "added"}</div>
                    </td>
                    <td className="px-3 py-2 text-right whitespace-nowrap"><Money v={e.balance} className="text-gray-700" /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {a.lines > a.entries.length && (
            <div className="px-3 py-2 text-[12px] text-gray-500 border-t border-gray-100">Latest {a.entries.length} of {a.lines} entries this year.</div>
          )}
        </div>
      )}
      {!hideLink && (
        <Link href={`/panel/cheque-register?tab=suppliers&account=${encodeURIComponent(accountKey || "m:" + manufacturerId)}`}
          className="inline-flex items-center gap-1 mt-3 text-sm font-medium text-indigo-700 hover:text-indigo-900">
          Does it add up? See it under Cheques <ArrowRight className="size-4" />
        </Link>
      )}
    </div>
  );
}
