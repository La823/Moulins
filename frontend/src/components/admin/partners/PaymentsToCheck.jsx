"use client";

// The Dashboard's "Payments to check" box: the latest payments partners sent
// from the app that nobody has verified yet, with a link to Partners ›
// Payments to check them. Shown to staff with payments_view.

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, CircleCheck, IndianRupee } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { ago, fmtWhen } from "@/lib/format";
import { rupees } from "./PaymentsList";

const nice = (s) => (!s || s !== s.toUpperCase() ? s : s.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase()));

export default function PaymentsToCheck() {
  const [d, setD] = useState(null);
  useEffect(() => {
    let off = false;
    apiFetch("/admin/payments?status=pending&limit=5")
      .then((x) => !off && setD(x))
      .catch(() => !off && setD({ payments: [], total: 0 }));
    return () => {
      off = true;
    };
  }, []);

  const rows = d?.payments || [];
  return (
    <section className="bg-white rounded-xl border border-gray-200 mb-8 overflow-hidden">
      <header className="px-5 py-3 border-b border-gray-100 flex items-center gap-2">
        <span className="size-8 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center"><IndianRupee className="size-4" /></span>
        <h3 className="text-[15px] font-semibold text-gray-900">Payments to check</h3>
        {d && d.total > 0 && <span className="min-w-5 h-5 px-1.5 rounded-full bg-amber-500 text-white text-[11px] font-bold flex items-center justify-center tabular-nums">{d.total}</span>}
        <Link href="/panel/users/payments" className="ml-auto inline-flex items-center gap-1 text-[13px] font-medium text-indigo-700 hover:underline">
          {d?.total > 0 ? "Check them" : "All payments"} <ArrowRight className="size-3.5" />
        </Link>
      </header>
      {!d ? (
        <div className="p-4 space-y-2 animate-pulse">{[0, 1].map((i) => <div key={i} className="h-9 rounded bg-gray-50" />)}</div>
      ) : rows.length === 0 ? (
        <p className="px-5 py-4 text-[14px] text-gray-600 inline-flex items-center gap-2"><CircleCheck className="size-4 text-emerald-600" /> Nothing to check. Every payment is verified.</p>
      ) : (
        <ul className="divide-y divide-gray-100">
          {rows.map((p) => (
            <li key={p.id}>
              <Link href="/panel/users/payments" className="flex items-center gap-3 px-5 py-2.5 hover:bg-gray-50">
                <span className="flex-1 min-w-0">
                  <span className="block text-[14px] font-medium text-gray-900 truncate">{nice(p.user_name) || "No name"}</span>
                  <span className="block text-[12px] text-gray-500" title={fmtWhen(p.created_at)}>sent {ago(p.created_at)}</span>
                </span>
                <span className="text-[15px] font-semibold tabular-nums text-gray-900">{rupees(p.amount)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
