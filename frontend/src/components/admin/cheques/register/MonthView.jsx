"use client";

// One supplier, month by month (the "How much we owe" tab of the supplier panel).
//
// MonthPlan — pick a month and see what to pay by its end:
//   still owed on bills that fell due before it (and from before 1 April)
// + bills falling due in it (bill date + the credit period)
// − debit notes made here, not in Marg yet
// − our cheques Marg doesn't have yet (handed over, post-dated, in the queue)
// = to pay by the month's end; then what falls due in each month after.
// Every rupee owed is on one bill (Marg's payments clear the oldest first),
// so the bills before + in + after the month add up to Marg's balance.
//
// MonthTable — the year from Marg's ledger, one row per month: bills, debit
// notes, payments, the balance at the month's end, our cheques of that month
// Marg doesn't have yet, and whether the month adds up to Marg's balance.

import { Fragment, useEffect, useState } from "react";
import { CircleAlert, CircleCheck } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { Money } from "@/components/admin/cheques/ui";
import { fmtDate, inr } from "@/lib/format";

const ymOf = (d) => (d || "").slice(0, 7);
const ymLabel = (ym) => new Date(`${ym}-01T00:00:00`).toLocaleDateString("en-IN", { month: "long", year: "numeric" });
const ymShort = (ym) => new Date(`${ym}-01T00:00:00`).toLocaleDateString("en-IN", { month: "short", year: "2-digit" });
const nextYm = (ym) => {
  const [y, m] = ym.split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
};
const lastDay = (ym) => {
  const [y, m] = ym.split("-").map(Number);
  return new Date(y, m, 0).toLocaleDateString("en-CA");
};
const WHY = { queued: "in the print queue", not_in_marg: "handed over, not in Marg yet", dated_later: "post-dated" };

export function MonthPlan({ o, now, creditDays, creditDefault }) {
  const thisYm = ymOf(now);
  const bills = o.open_bills.filter((b) => b.owed > 0.5);
  const lastYm = bills.reduce((m, b) => (b.due_on && ymOf(b.due_on) > m ? ymOf(b.due_on) : m), thisYm);
  const months = [];
  for (let ym = thisYm; ym <= lastYm; ym = nextYm(ym)) months.push(ym);
  const [pick, setPick] = useState(thisYm);
  const ym = months.includes(pick) ? pick : thisYm;
  const start = `${ym}-01`;
  const end = lastDay(ym);

  const before = bills.filter((b) => !b.due_on || b.due_on < start);
  const inMonth = bills.filter((b) => b.due_on && b.due_on >= start && b.due_on <= end);
  const after = bills.filter((b) => b.due_on && b.due_on > end);
  const sum = (l, f = (x) => x.owed) => l.reduce((t, x) => t + f(x), 0);
  const prev = sum(before) + o.older_owed;
  const due = sum(inMonth);
  const notes = o.app_notes;
  const cheques = sum(o.pending, (c) => c.amount);
  const gross = prev + due - notes - cheques;
  const toPay = Math.max(0, gross);
  // cheques and notes beyond what is due by the month's end come off the next months, oldest first
  let spare = Math.max(0, -gross);
  const laterByMonth = [];
  for (const b of after) {
    const m = ymOf(b.due_on);
    let row = laterByMonth[laterByMonth.length - 1];
    if (!row || row.m !== m) laterByMonth.push((row = { m, owed: 0, bills: [] }));
    row.owed += b.owed;
    row.bills.push(b);
  }
  for (const r of laterByMonth) {
    const take = Math.min(spare, r.owed);
    r.pay = r.owed - take;
    spare -= take;
  }
  const laterPay = laterByMonth.reduce((t, r) => t + r.pay, 0);
  const margBal = Math.max(0, o.marg_owed);
  const adds = Math.abs(prev + due + sum(after) - margBal) < 1;

  return (
    <section className="rounded-2xl bg-white border-2 border-navy-200 overflow-hidden">
      <div className="px-4 py-2.5 border-b border-gray-100 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-[14px] font-semibold text-gray-900">What to pay in {ymLabel(ym)}</h4>
          <p className="text-[12px] text-gray-500">Credit period {creditDays} days{creditDefault ? " (default)" : ""}: a bill is due {creditDays} days after its bill date.</p>
        </div>
        <label className="inline-flex items-center gap-2 text-[13px] text-gray-600">
          Month
          <select value={ym} onChange={(e) => setPick(e.target.value)}
            className="h-8 rounded-lg border border-gray-300 bg-white px-2 text-[13px] text-gray-900 focus:outline-none focus:ring-4 focus:ring-indigo-100 focus:border-indigo-500">
            {months.map((m) => <option key={m} value={m}>{ymLabel(m)}</option>)}
          </select>
        </label>
      </div>
      <table className="w-full text-[14px]">
        <tbody className="divide-y divide-gray-100">
          <Row sign="" label={`Still owed from before ${ymLabel(ym)}`} sub={before.length || o.older_owed > 0.5 ? "bills already due, not yet paid" : "nothing left over"} v={prev} tone={prev > 0.5 ? "text-red-600" : ""}>
            {o.older_owed > 0.5 && <BillLine label="From before 1 April" v={o.older_owed} />}
            {before.map((b) => <BillLine key={b.invoice_key} b={b} />)}
          </Row>
          <Row sign="+" label={`Falling due in ${ymLabel(ym)}`} sub={inMonth.length ? `${inMonth.length} bill${inMonth.length === 1 ? "" : "s"}` : "no bill falls due this month"} v={due}>
            {inMonth.map((b) => <BillLine key={b.invoice_key} b={b} />)}
          </Row>
          {notes > 0.5 && <Row sign="−" label="Debit notes made here, not in Marg yet" v={notes} tone="text-emerald-700" />}
          <Row sign="−" label="Cheques handed over or in the queue, not in Marg yet" sub={o.pending.length ? "" : "none — every cheque given is already in Marg"} v={cheques} tone="text-emerald-700">
            {o.pending.map((c) => (
              <div key={c.id} className="flex justify-between gap-3 text-[12px] text-gray-600">
                <span>{c.bank ? `${c.bank} ` : ""}#{c.cheque_no || "?"} · {c.date ? fmtDate(c.date) : "no date"} · {WHY[c.why] || c.why}</span>
                <span className="tabular-nums">{inr(c.amount)}</span>
              </div>
            ))}
          </Row>
          <tr className="bg-navy-50/70">
            <td className="px-4 py-3 font-semibold text-navy-900" colSpan={2}>
              = To pay by {fmtDate(end)}
              {gross < -0.5 && <div className="text-[12px] font-normal text-emerald-700">The cheques cover this month; the other {inr(-gross)} comes off the months after.</div>}
            </td>
            <td className="px-4 py-3 text-right"><Money v={toPay} strong className={`text-[17px] ${toPay > 0.5 ? "text-red-600" : "text-navy-900"}`} /></td>
          </tr>
          {laterByMonth.length > 0 && (
            <>
              <tr className="bg-gray-50">
                <td className="px-4 py-2 font-semibold text-gray-900" colSpan={2}>Then, falling due in the months after</td>
                <td className="px-4 py-2 text-right"><Money v={laterPay} strong className="text-gray-900" /></td>
              </tr>
              {laterByMonth.map((r) => (
                <Row key={r.m} sign="" label={ymLabel(r.m)} sub={`${r.bills.length} bill${r.bills.length === 1 ? "" : "s"}${r.pay < r.owed - 0.5 ? ` · ${inr(r.owed - r.pay)} already covered by cheques` : ""}`} v={r.pay} small>
                  {r.bills.map((b) => <BillLine key={b.invoice_key} b={b} />)}
                </Row>
              ))}
            </>
          )}
        </tbody>
      </table>
      <div className={`px-4 py-2 text-[12px] flex items-center gap-1.5 border-t border-gray-100 ${adds ? "text-emerald-700 bg-emerald-50/50" : "text-amber-800 bg-amber-50/60"}`}>
        {adds ? <CircleCheck className="size-3.5" /> : <CircleAlert className="size-3.5" />}
        Matches Marg: owed before {inr(prev)} + this month {inr(due)} + later {inr(sum(after))} = {inr(prev + due + sum(after))}
        {adds ? " = Marg's ledger balance." : ` — Marg's ledger balance is ${inr(margBal)}.`}
      </div>
    </section>
  );
}

// a line with its bills folded under it
function Row({ sign, label, sub, v, tone = "", small, children }) {
  const [open, setOpen] = useState(false);
  const has = Array.isArray(children) ? children.flat().some(Boolean) : !!children;
  return (
    <tr className="align-top">
      <td className="pl-4 pr-1 py-2 w-6 text-gray-400 font-semibold">{sign}</td>
      <td className="px-2 py-2">
        <button type="button" disabled={!has} onClick={() => setOpen(!open)} className={`text-left ${small ? "text-[13px] text-gray-700" : "text-gray-800"} ${has ? "hover:text-indigo-700" : ""}`}>
          {label}{has && <span className="text-[12px] text-indigo-600"> · {open ? "hide" : "show"}</span>}
        </button>
        {sub && <div className="text-[12px] text-gray-500">{sub}</div>}
        {open && has && <div className="mt-1.5 space-y-0.5 border-l-2 border-gray-100 pl-2.5">{children}</div>}
      </td>
      <td className="px-4 py-2 text-right whitespace-nowrap"><Money v={v} className={`${small ? "text-[13px]" : ""} ${tone || "text-gray-900"}`} /></td>
    </tr>
  );
}

function BillLine({ b, label, v }) {
  if (!b) return <div className="flex justify-between gap-3 text-[12px] text-gray-600"><span>{label}</span><span className="tabular-nums">{inr(v)}</span></div>;
  return (
    <div className="flex justify-between gap-3 text-[12px] text-gray-600">
      <span>{b.bill_no} · bill {fmtDate(b.bill_date)} → due {b.due_on ? fmtDate(b.due_on) : "—"}{b.owed < b.total - 0.5 ? ` · part paid (bill ${inr(b.total)})` : ""}</span>
      <span className="tabular-nums">{inr(b.owed)}</span>
    </div>
  );
}

export function MonthTable({ supplierKey, o, now, reload }) {
  const [d, setD] = useState(null);
  useEffect(() => {
    let off = false;
    apiFetch(`/admin/cheques/ledger?key=${encodeURIComponent(supplierKey)}`)
      .then((x) => !off && setD(x))
      .catch(() => !off && setD({ months: [] }));
    return () => {
      off = true;
    };
  }, [supplierKey, reload]);
  if (!d) return <div className="h-40 rounded-2xl bg-white border border-stone-200 animate-pulse" />;
  const thisYm = ymOf(now);
  // our cheques Marg doesn't have yet, by the month of their date
  const ours = {};
  for (const c of o.pending) {
    const m = ymOf(c.date) || thisYm;
    (ours[m] ||= []).push(c);
  }
  const ms = d.months || [];
  const openingOf = (i) => (i === 0 ? d.opening ?? 0 : ms[i - 1].balance);
  const rows = ms.map((m, i) => {
    const prevBal = openingOf(i);
    const t = { purchase: 0, debit_note: 0, payment: 0, other: 0 };
    for (const e of m.entries || []) {
      if (e.kind === "purchase") t.purchase += -e.amount;
      else if (e.kind === "debit_note") t.debit_note += e.amount;
      else if (e.kind === "payment") t.payment += e.amount;
      else t.other += e.amount;
    }
    const expect = prevBal + t.purchase - t.debit_note - t.payment - t.other;
    const r = { ym: m.month, ...t, opening: prevBal, bal: m.balance, ok: Math.abs(expect - m.balance) < 1, ours: ours[m.month] || [] };
    return r;
  });
  const shown = rows.filter((r) => r.ym <= thisYm || r.ours.length);
  // cheques dated after the last month Marg shows
  const lastYm = shown.length ? shown[shown.length - 1].ym : thisYm;
  for (const [m, l] of Object.entries(ours)) {
    if (m > lastYm && !shown.some((r) => r.ym === m)) shown.push({ ym: m, purchase: 0, debit_note: 0, payment: 0, other: 0, opening: 0, bal: null, ok: true, ours: l, future: true });
  }
  shown.sort((a, b) => a.ym.localeCompare(b.ym));
  if (!d.party_codes?.length) return null;
  const th = "px-2 py-2 font-medium text-right whitespace-nowrap";
  return (
    <section className="rounded-2xl bg-white border border-stone-200 overflow-hidden">
      <div className="px-4 py-2.5 border-b border-gray-100">
        <h4 className="text-[14px] font-semibold text-gray-900">Month by month, from Marg&apos;s ledger</h4>
        <p className="text-[12px] text-gray-500">Each month: balance at the start + bills − debit notes − payments = balance at the end. Our cheques Marg doesn&apos;t have yet are shown by their cheque date.</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-[13px]">
          <thead className="bg-gray-50 text-[12px] text-gray-500">
            <tr>
              <th className="px-4 py-2 font-medium text-left">Month</th>
              <th className={th}>Opening</th>
              <th className={th}>+ Bills</th>
              <th className={th}>− Debit notes</th>
              <th className={th}>= Net bills</th>
              <th className={th}>− Paid in Marg</th>
              <th className={th}>= Ledger bal</th>
              <th className={th}>Our cheques, not in Marg</th>
              <th className="px-4 py-2 font-medium text-left">Match</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 tabular-nums">
            {shown.map((r) => {
              const oursT = r.ours.reduce((t, c) => t + c.amount, 0);
              return (
                <Fragment key={r.ym}>
                  <tr className={r.ym === thisYm ? "bg-indigo-50/40" : ""}>
                    <td className="px-4 py-2 font-medium text-gray-900 whitespace-nowrap">{ymShort(r.ym)}</td>
                    <td className="px-2 py-2 text-right text-gray-500">{r.future ? "" : inr(r.opening)}</td>
                    <td className="px-2 py-2 text-right text-gray-900">{r.purchase ? inr(r.purchase) : "—"}</td>
                    <td className="px-2 py-2 text-right text-emerald-700">{r.debit_note ? inr(r.debit_note) : "—"}</td>
                    <td className="px-2 py-2 text-right text-gray-900">{r.purchase || r.debit_note ? inr(r.purchase - r.debit_note) : "—"}</td>
                    <td className="px-2 py-2 text-right text-emerald-700">{r.payment ? inr(r.payment) : "—"}</td>
                    <td className="px-2 py-2 text-right font-semibold text-gray-900">{r.bal == null ? "" : inr(r.bal)}</td>
                    <td className="px-2 py-2 text-right text-indigo-700" title={r.ours.map((c) => `#${c.cheque_no || "?"} ${c.date || ""} ${WHY[c.why] || ""}`).join("\n")}>
                      {oursT ? <>{inr(oursT)} <span className="text-[11px] text-gray-500">({r.ours.map((c) => `#${c.cheque_no || "?"}`).join(", ")})</span></> : "—"}
                    </td>
                    <td className="px-4 py-2 whitespace-nowrap text-[12px]">
                      {!r.ok ? <span className="text-amber-700">doesn&apos;t add up</span>
                        : oursT ? <span className="text-amber-700">{inr(oursT)} not in Marg yet</span>
                        : r.future ? "" : <span className="text-emerald-700 inline-flex items-center gap-1"><CircleCheck className="size-3.5" /> matches</span>}
                    </td>
                  </tr>
                  {r.other ? (
                    <tr><td colSpan={9} className="px-4 pb-2 text-[11px] text-gray-500">Also {inr(Math.abs(r.other))} of other entries (journals) in {ymShort(r.ym)}.</td></tr>
                  ) : null}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
