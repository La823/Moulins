"use client";

// The year month by month: bills (and debit notes) dated that month, how
// much of them our payments cover, and what went out that month by cheque
// date — cheques and transfers — beside what Marg's Day Book shows paid to
// suppliers. A month opens its bills in the bill list. Post-dated cheques
// show in the months they are dated.

import { useEffect, useState } from "react";
import { BookOpen, CalendarRange, Receipt, Scale, TrendingUp } from "lucide-react";
import { apiFetch } from "@/lib/api";
import Loader from "@/components/Loader";
import { Empty, InfoTip, Money, StatCard, cardCls, inputCls, thCls } from "@/components/admin/cheques/ui";
import { fmtDate, inrShort } from "@/lib/format";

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
  // months with nothing, after this one, are left out
  const months = data.months.filter((m) => m.month <= now || m.bills || m.cheques_total || m.transfers);
  const sum = (k) => months.reduce((t, m) => t + (m[k] || 0), 0);
  const out = (m) => m.cheques_total + m.transfers;
  const withMarg = months.filter((m) => m.marg_paid != null);
  const oursToEnd = withMarg.reduce((t, m) => t + out(m), 0);
  const margToEnd = withMarg.reduce((t, m) => t + m.marg_paid, 0);
  const elapsed = months.filter((m) => m.month <= now);
  const avgOut = elapsed.length ? elapsed.reduce((t, m) => t + out(m), 0) / elapsed.length : 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <FYSelect value={fy} current={data.current_fy} onChange={setFy} />
        {data.daybook_end && (
          <span className="inline-flex items-center gap-1.5 text-[13px] text-gray-500">
            <BookOpen className="size-4 text-gray-400" />
            Marg&apos;s figures up to {fmtDate(data.daybook_end)} (the last Day Book upload)
            <InfoTip>Marg&apos;s payments come from the Day Book exported from Marg. Upload a fresh export to compare later months.</InfoTip>
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard icon={Receipt} tone="gray" label="Bills this year" value={inrShort(sum("bills_total"))} sub={`${sum("bills")} bills · ${inrShort(sum("unpaid"))} still unpaid`} />
        <StatCard icon={TrendingUp} tone="indigo" label="Paid out this year" value={inrShort(sum("cheques_total") + sum("transfers"))} sub={`${sum("cheques")} cheques · ${inrShort(avgOut)} a month on average`} />
        <StatCard icon={BookOpen} tone="sky" label="Marg shows paid" value={withMarg.length ? inrShort(margToEnd) : "—"} sub={data.daybook_end ? `to ${fmtDate(data.daybook_end)}` : "no Day Book upload"} />
        <StatCard icon={Scale} tone={Math.abs(oursToEnd - margToEnd) < 1 ? "gray" : "amber"} label="Register vs Marg" value={withMarg.length ? inrShort(oursToEnd - margToEnd) : "—"}
          sub={!withMarg.length ? "" : Math.abs(oursToEnd - margToEnd) < 1 ? "they match" : oursToEnd < margToEnd ? "less in the register than in Marg" : "more in the register than in Marg"} />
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
                  <th className={`${thCls} text-right`}>Debit notes</th>
                  <th className={`${thCls} text-right`}>
                    <span className="inline-flex items-center gap-1">Paid of them <InfoTip align="right">Of the bills dated that month, how much the payments in the register cover (whenever they were paid).</InfoTip></span>
                  </th>
                  <th className={`${thCls} text-right`}>Unpaid</th>
                  <th className={`${thCls} text-right border-l border-gray-100`}>
                    <span className="inline-flex items-center gap-1">Paid out <InfoTip align="right">Cheques and transfers dated that month, made or later (not cancelled, not still queued). Post-dated cheques count in the month they are dated.</InfoTip></span>
                  </th>
                  <th className={`${thCls} text-right`}>Marg paid</th>
                  <th className={`${thCls} text-right`}>Difference</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {months.map((m) => {
                  const diff = m.marg_paid == null ? null : out(m) - m.marg_paid;
                  const cur = m.month === now, future = m.month > now;
                  return (
                    <tr key={m.month} onClick={() => onMonth(m.month + "-01", lastDay(m.month))} title="Open this month's bills"
                      className={`cursor-pointer ${cur ? "bg-navy-50/60 hover:bg-navy-50" : "hover:bg-gray-50/70"}`}>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className={`font-medium ${future ? "text-sky-700" : "text-gray-900"}`}>{monthName(m.month)}</span>
                        {cur && <span className="ml-2 text-[11px] font-semibold uppercase tracking-wide text-navy-700">This month</span>}
                        {future && <span className="ml-2 text-[11px] font-medium text-sky-700">post-dated</span>}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <Money v={m.bills_total} className="text-gray-900" />
                        <div className="text-[12px] text-gray-500 tabular-nums">{m.bills} bill{m.bills === 1 ? "" : "s"}</div>
                      </td>
                      <td className="px-4 py-3 text-right">{m.notes > 0.5 ? <Money v={m.notes} neg className="text-emerald-700" /> : <span className="text-gray-300">—</span>}</td>
                      <td className="px-4 py-3 text-right">{m.paid > 0.5 ? <Money v={m.paid} className="text-gray-700" /> : <span className="text-gray-300">—</span>}</td>
                      <td className="px-4 py-3 text-right">{m.unpaid > 0.5 ? <Money v={m.unpaid} className="text-amber-700 font-medium" /> : <span className="text-gray-300">—</span>}</td>
                      <td className="px-4 py-3 text-right whitespace-nowrap border-l border-gray-100">
                        <Money v={out(m)} strong className="text-gray-900" />
                        <div className="text-[12px] text-gray-500 tabular-nums">
                          {m.cheques} cheque{m.cheques === 1 ? "" : "s"}{m.transfers > 0.5 ? ` + ${inrShort(m.transfers)} transfers` : ""}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right">{m.marg_paid == null ? <span className="text-[12px] text-gray-400">not uploaded</span> : <Money v={m.marg_paid} className="text-gray-700" />}</td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        {diff == null ? <span className="text-gray-300">—</span>
                          : Math.abs(diff) < 1 ? <span className="text-emerald-700 text-[13px] font-medium">matches</span>
                          : <Money v={diff} className={`font-medium ${diff < 0 ? "text-red-600" : "text-amber-700"}`} />}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="border-t-2 border-gray-200 bg-gray-50/80 font-semibold">
                <tr>
                  <td className="px-4 py-3 text-gray-900">FY {data.fy}</td>
                  <td className="px-4 py-3 text-right"><Money v={sum("bills_total")} className="text-gray-900" /></td>
                  <td className="px-4 py-3 text-right"><Money v={sum("notes")} neg className="text-emerald-700" /></td>
                  <td className="px-4 py-3 text-right"><Money v={sum("paid")} className="text-gray-900" /></td>
                  <td className="px-4 py-3 text-right"><Money v={sum("unpaid")} className="text-amber-700" /></td>
                  <td className="px-4 py-3 text-right border-l border-gray-100"><Money v={sum("cheques_total") + sum("transfers")} className="text-gray-900" /></td>
                  <td className="px-4 py-3 text-right">{withMarg.length ? <Money v={margToEnd} className="text-gray-900" /> : "—"}</td>
                  <td className="px-4 py-3 text-right">{withMarg.length ? <Money v={oursToEnd - margToEnd} className={Math.abs(oursToEnd - margToEnd) < 1 ? "text-emerald-700" : "text-red-600"} /> : "—"}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        <p className="px-4 py-3 border-t border-gray-100 text-[12px] text-gray-500">
          Difference = paid out in the register − Marg paid. A minus means Marg has payments the register doesn&apos;t (see each supplier under Suppliers › Accounts).
        </p>
      </div>
    </div>
  );
}
