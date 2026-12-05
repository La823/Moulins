"use client";

// The year month by month: bills (and debit notes) dated that month, how
// much of them our payments cover, and what went out that month by cheque
// date — cheques and transfers — beside what Marg's ledger shows paid to
// suppliers. A month opens its bills in the bill list. Post-dated cheques
// show in the months they are dated.

import { useEffect, useState } from "react";
import { BookOpen, CalendarRange, Receipt, Scale, TrendingUp } from "lucide-react";
import { apiFetch } from "@/lib/api";
import Loader from "@/components/Loader";
import { Empty, InfoTip, LedgerSource, Money, StatCard, cardCls, inputCls, thCls } from "@/components/admin/cheques/ui";
import { inrShort } from "@/lib/format";
import { useChequeRange } from "../range";

const monthName = (ym) => new Date(ym + "-01T00:00:00").toLocaleDateString("en-IN", { month: "long", year: "numeric" });
const thisMonth = () => new Date().toLocaleDateString("en-CA").slice(0, 7);
const lastDay = (ym) => {
  const d = new Date(ym + "-01T00:00:00");
  d.setMonth(d.getMonth() + 1, 0);
  return d.toLocaleDateString("en-CA");
};

// the financial years to choose from: from 2025-26 (when the company began) to now
export function fyOptions(current) {
  const out = [];
  const last = Number(current?.slice(0, 4)) || new Date().getFullYear();
  for (let y = last; y >= 2025; y--) out.push(`${y}-${String((y + 1) % 100).padStart(2, "0")}`);
  return out;
}

export function FYSelect({ value, current, onChange }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={`${inputCls} w-auto`}>
      {fyOptions(current).map((fy) => (
        <option key={fy} value={fy}>FY {fy}{fy === current ? " (this year)" : ""}</option>
      ))}
    </select>
  );
}

export default function MonthsTab({ say, refresh, onMonth }) {
  const [fy, setFy] = useState("");
  const [data, setData] = useState(null);
  const range = useChequeRange();

  useEffect(() => {
    let off = false;
    apiFetch(`/admin/cheques/months${fy ? `?fy=${fy}` : ""}`)
      .then((d) => {
        if (off) return;
        setData(d);
        if (!fy) setFy(d.fy);
      })
      .catch((e) => !off && say(e.message || "Could not load the months", true));
    return () => {
      off = true;
    };
  }, [fy, say, refresh]);

  if (!data) return <div className={`${cardCls} p-10`}><Loader /></div>;
  const now = thisMonth();
  // from Marg's figures only (the register's payments are left out for now);
  // months after this one with nothing are left out
  // and only the months the register's date range touches
  const months = data.months.filter((m) => (m.month <= now || m.bills) && (!range.from || m.month >= range.from.slice(0, 7)) && (!range.to || m.month <= range.to.slice(0, 7)));
  const sum = (k) => months.reduce((t, m) => t + (m[k] || 0), 0);
  const paid = (m) => m.marg_paid || 0;
  const net = (m) => m.bills_total - m.notes - paid(m); // what that month added to what we owe
  const elapsed = months.filter((m) => m.month <= now);
  const avgPaid = elapsed.length ? elapsed.reduce((t, m) => t + paid(m), 0) / elapsed.length : 0;
  const yearNet = months.reduce((t, m) => t + net(m), 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <FYSelect value={fy} current={data.current_fy} onChange={setFy} />
        <span className="inline-flex items-center gap-1.5">
          <LedgerSource ledger={data.ledger} end={data.daybook_end} />
          <InfoTip>Bills from Marg&apos;s purchase bills; payments to suppliers from Marg&apos;s ledger — live for this financial year (synced every 15 minutes), the Day Book uploads for earlier years.</InfoTip>
        </span>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard icon={Receipt} tone="gray" label="Bills this year" value={inrShort(sum("bills_total"))} sub={`${sum("bills")} bills · −${inrShort(sum("notes"))} debit notes`} />
        <StatCard icon={TrendingUp} tone="indigo" label="Paid this year" value={inrShort(months.reduce((t, m) => t + paid(m), 0))} sub="payments in Marg's ledger" />
        <StatCard icon={BookOpen} tone="sky" label="Paid a month" value={inrShort(avgPaid)} sub="on average" />
        <StatCard icon={Scale} tone={yearNet > 0 ? "amber" : "gray"} label="Added to what we owe" value={inrShort(yearNet)} sub={yearNet > 0 ? "billed more than paid this year" : "paid more than billed this year"} />
      </div>

      <div className={cardCls}>
        {months.length === 0 ? (
          <Empty icon={CalendarRange} title="Nothing this year yet" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-gray-50/80 border-b border-gray-100">
                <tr>
                  <th className={`${thCls} text-left`}>Month</th>
                  <th className={`${thCls} text-right`}>Bills</th>
                  <th className={`${thCls} text-right`}>− Debit notes</th>
                  <th className={`${thCls} text-right`}>− Paid</th>
                  <th className={`${thCls} text-right`}>
                    <span className="inline-flex items-center gap-1">= Added to what we owe <InfoTip align="right">Bills less debit notes less payments that month: + we owed more at the end of it, − we paid down.</InfoTip></span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {months.map((m) => {
                  const cur = m.month === now;
                  const n = net(m);
                  return (
                    <tr key={m.month} onClick={() => onMonth(m.month + "-01", lastDay(m.month))} title="Open this month's bills"
                      className={`cursor-pointer ${cur ? "bg-navy-50/60 hover:bg-navy-50" : "hover:bg-gray-50/70"}`}>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className="font-medium text-gray-900">{monthName(m.month)}</span>
                        {cur && <span className="ml-2 text-[11px] font-semibold uppercase tracking-wide text-navy-700">This month</span>}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <Money v={m.bills_total} className="text-gray-900" />
                        <div className="text-[12px] text-gray-500 tabular-nums">{m.bills} bill{m.bills === 1 ? "" : "s"}</div>
                      </td>
                      <td className="px-4 py-3 text-right">{m.notes > 0.5 ? <Money v={m.notes} className="text-emerald-700" /> : <span className="text-gray-300">—</span>}</td>
                      <td className="px-4 py-3 text-right">{m.marg_paid == null ? <span className="text-[12px] text-gray-400">not yet</span> : <Money v={m.marg_paid} className="text-gray-900" />}</td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <Money v={Math.abs(n)} className={`font-semibold ${n > 0.5 ? "text-amber-700" : "text-emerald-700"}`} />
                        <div className="text-[11px] text-gray-500">{n > 0.5 ? "owed more" : "paid down"}</div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="border-t-2 border-gray-200 bg-gray-50/80 font-semibold">
                <tr>
                  <td className="px-4 py-3 text-gray-900">FY {data.fy}</td>
                  <td className="px-4 py-3 text-right"><Money v={sum("bills_total")} className="text-gray-900" /></td>
                  <td className="px-4 py-3 text-right"><Money v={sum("notes")} className="text-emerald-700" /></td>
                  <td className="px-4 py-3 text-right"><Money v={months.reduce((t, m) => t + paid(m), 0)} className="text-gray-900" /></td>
                  <td className="px-4 py-3 text-right"><Money v={Math.abs(yearNet)} className={yearNet > 0.5 ? "text-amber-700" : "text-emerald-700"} /></td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
