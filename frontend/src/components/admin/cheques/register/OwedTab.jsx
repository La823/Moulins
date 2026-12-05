"use client";

// "How much we owe": one supplier's year worked out from Marg, line by line —
// opening + bills − debit notes − payments − other = what we owe (Marg's
// balance) — then what Marg doesn't know yet (our cheques it hasn't entered,
// debit notes made here), and what is left to pay: now, or on each bill's due
// date. Payments clear the oldest bills first, so what is owed sits on the
// newest ones; each can be paid from here with a cheque post-dated to its due
// date. Backend: GET /admin/cheques/owed?key= (internal/cheques/owed.go).

import { useEffect, useState } from "react";
import { CircleAlert, CircleCheck, Hourglass, Plus } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useChequeEdit } from "../access";
import { Btn, LedgerSource, Money } from "@/components/admin/cheques/ui";
import { fmtDate, inr, today } from "@/lib/format";

const WHY = { queued: "in the print queue", not_in_marg: "given, not in Marg yet", dated_later: "dated after today" };

export default function OwedTab({ supplierKey, say, after, reload }) {
  const canEdit = useChequeEdit();
  const [o, setO] = useState(null);
  const [failed, setFailed] = useState("");
  const [making, setMaking] = useState("");
  const now = today();

  useEffect(() => {
    let off = false;
    apiFetch(`/admin/cheques/owed?key=${encodeURIComponent(supplierKey)}`)
      .then((d) => !off && setO({ ...d, open_bills: d.open_bills || [], pending: d.pending || [] }))
      .catch((e) => !off && setFailed(e.message || "Could not work it out"));
    return () => {
      off = true;
    };
  }, [supplierKey, reload]);

  const pay = async (b) => {
    setMaking(b.invoice_key);
    try {
      const r = await apiFetch("/admin/cheques/bills/cheque", { method: "POST", body: JSON.stringify({ invoice_key: b.invoice_key, amount: b.to_pay }) });
      say(`Cheque ${r.cheque_no}${r.bank ? ` (${r.bank})` : ""} for ${inr(r.amount)}, dated ${r.date && r.date > now ? fmtDate(r.date) : "today"}, is in the print queue.`);
      after();
    } catch (e) {
      say(e.message || "Could not make the cheque", true);
    } finally {
      setMaking("");
    }
  };

  if (failed) return <p className="text-[14px] text-gray-600">{failed}</p>;
  if (!o) return <div className="space-y-2 animate-pulse">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="h-9 rounded-lg bg-white border border-stone-200" />)}</div>;
  if (o.marg_owed == null)
    return <p className="text-[14px] text-gray-600">Marg has no live balance for this supplier, so this can&apos;t be worked out. Check its Marg link under Suppliers › Credit &amp; Marg links.</p>;

  const advance = o.marg_owed < -0.5;
  const later = Math.max(0, o.to_pay - o.due_now);

  return (
    <div className="space-y-5">
      <MonthPlan o={o} now={now} />

      {/* the sum */}
      <section className="rounded-2xl bg-white border border-stone-200 overflow-hidden">
        <div className="px-4 py-2.5 border-b border-gray-100 flex items-center justify-between">
          <h4 className="text-[14px] font-semibold text-gray-900">What we owe, by Marg · FY {o.fy}</h4>
          <LedgerSource ledger={o.ledger} />
        </div>
        <table className="w-full text-[14px]">
          <tbody className="divide-y divide-gray-50">
            <Line label="Owed on 1 April" v={o.opening} />
            <Line sign="+" label={`Purchase bills · ${o.bills_n}`} v={o.bills} />
            <Line sign="−" label="Debit notes" v={o.notes} tone="text-emerald-700" />
            <Line sign="−" label={`Payments · ${o.paid_n}`} v={o.paid} tone="text-emerald-700" />
            {Math.abs(o.other) > 0.5 && <Line sign={o.other > 0 ? "−" : "+"} label="Other entries (journals…)" v={Math.abs(o.other)} />}
            <tr className="bg-navy-50/60">
              <td className="px-4 py-2.5 font-semibold text-navy-900" colSpan={2}>= {advance ? "We have paid in advance" : "We owe now"}</td>
              <td className="px-4 py-2.5 text-right"><Money v={Math.abs(o.marg_owed)} strong className="text-[16px] text-navy-900" /></td>
            </tr>
          </tbody>
        </table>
        <div className={`px-4 py-2 text-[12px] flex items-center gap-1.5 ${o.sums_up ? "text-emerald-700 bg-emerald-50/50" : "text-amber-800 bg-amber-50/60"}`}>
          {o.sums_up ? <CircleCheck className="size-3.5" /> : <CircleAlert className="size-3.5" />}
          {o.sums_up ? "Adds up to Marg's balance." : `Doesn't add up to Marg's balance by ${inr(Math.abs(o.sum_diff))} — an entry Marg has that isn't a bill, debit note or payment. Check it in the Marg ledger tab.`}
        </div>
      </section>

      {/* what Marg doesn't know yet */}
      {(o.pending.length > 0 || o.app_notes > 0.5) && (
        <section className="rounded-2xl bg-white border border-stone-200 overflow-hidden">
          <div className="px-4 py-2.5 border-b border-gray-100">
            <h4 className="text-[14px] font-semibold text-gray-900">Not in Marg yet — comes off what we pay</h4>
          </div>
          <div className="divide-y divide-gray-50 text-[14px]">
            {o.pending.map((c) => (
              <div key={c.id} className="px-4 py-2 flex items-center justify-between gap-3">
                <span className="text-gray-700">
                  <Hourglass className="size-3.5 inline mr-1.5 text-amber-600" />
                  Cheque {c.cheque_no ? `#${c.cheque_no}` : "(no number yet)"}{c.bank ? ` · ${c.bank}` : ""}{c.date ? ` · ${fmtDate(c.date)}` : ""}
                  <span className="text-[12px] text-gray-500"> — {WHY[c.why] || c.why}</span>
                </span>
                <Money v={c.amount} className="text-emerald-700" />
              </div>
            ))}
            {o.app_notes > 0.5 && (
              <div className="px-4 py-2 flex items-center justify-between gap-3">
                <span className="text-gray-700">Debit notes made here, not yet in Marg</span>
                <Money v={o.app_notes} className="text-emerald-700" />
              </div>
            )}
          </div>
        </section>
      )}

      {/* to pay */}
      <section className="rounded-2xl border-2 border-navy-200 bg-white overflow-hidden">
        <div className="grid grid-cols-2 divide-x divide-gray-100">
          <div className="px-4 py-3">
            <div className="text-[12px] font-medium text-gray-500">Pay now (due)</div>
            <Money v={o.due_now} strong className={`text-[20px] ${o.due_now > 0.5 ? "text-red-600" : "text-gray-900"}`} />
          </div>
          <div className="px-4 py-3">
            <div className="text-[12px] font-medium text-gray-500">Coming due</div>
            <Money v={later} strong className="text-[20px] text-gray-900" />
          </div>
        </div>
        {o.open_bills.length === 0 && o.older_owed < 0.5 ? (
          <p className="px-4 py-3 text-[14px] text-emerald-700 border-t border-gray-100">Nothing to pay — every bill is cleared{advance ? " and we have paid in advance" : ""}.</p>
        ) : (
          <table className="w-full text-[14px] border-t border-gray-100">
            <thead className="bg-gray-50 text-[12px] text-gray-500">
              <tr>
                <th className="text-left font-medium px-4 py-2">Bill</th>
                <th className="text-left font-medium px-2 py-2">Due</th>
                <th className="text-right font-medium px-2 py-2">Still owed</th>
                <th className="text-right font-medium px-4 py-2">To pay</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {o.older_owed > 0.5 && (
                <tr className="bg-red-50/40">
                  <td className="px-4 py-2" colSpan={2}>From before 1 April</td>
                  <td className="px-2 py-2 text-right"><Money v={o.older_owed} /></td>
                  <td className="px-4 py-2 text-right"><Money v={o.older_owed} strong /></td>
                </tr>
              )}
              {o.open_bills.map((b) => {
                const queued = b.payments.some((p) => p.status === "queued");
                return (
                  <tr key={b.invoice_key} className={b.due && b.to_pay > 0.5 ? "bg-red-50/40" : ""}>
                    <td className="px-4 py-2">
                      <div className="font-medium text-gray-900 tabular-nums">{b.bill_no}</div>
                      <div className="text-[12px] text-gray-500">{fmtDate(b.bill_date)} · bill {inr(b.total)}{b.owed < b.total - 0.5 && " · part paid"}</div>
                    </td>
                    <td className={`px-2 py-2 text-[13px] whitespace-nowrap ${b.due ? "text-red-600 font-medium" : "text-gray-700"}`}>{b.due_on ? (b.due ? `overdue · ${fmtDate(b.due_on)}` : fmtDate(b.due_on)) : "—"}</td>
                    <td className="px-2 py-2 text-right whitespace-nowrap">
                      <Money v={b.owed} />
                      {b.pending_cheques > 0.5 && <div className="text-[11px] text-emerald-700">− {inr(b.pending_cheques)} cheque</div>}
                      {b.pending_notes > 0.5 && <div className="text-[11px] text-emerald-700">− {inr(b.pending_notes)} debit note</div>}
                    </td>
                    <td className="px-4 py-2 text-right whitespace-nowrap">
                      <Money v={b.to_pay} strong className="text-gray-900" />
                      {canEdit && b.to_pay > 0.5 && !queued && (
                        <div className="mt-1">
                          <Btn size="sm" icon={Plus} busy={making === b.invoice_key} disabled={!!making} onClick={() => pay(b)}
                            title={`A cheque for ${inr(b.to_pay)}, dated ${b.due ? "today" : fmtDate(b.due_on)}, into the print queue`}>
                            Cheque
                          </Btn>
                        </div>
                      )}
                      {queued && <div className="text-[11px] text-indigo-700">cheque in queue</div>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="bg-navy-50/60">
                <td className="px-4 py-2.5 font-semibold text-navy-900" colSpan={3}>= To pay</td>
                <td className="px-4 py-2.5 text-right"><Money v={o.to_pay} strong className="text-[15px] text-navy-900" /></td>
              </tr>
            </tfoot>
          </table>
        )}
        <p className="px-4 py-2 text-[12px] text-gray-500 border-t border-gray-100">
          Payments clear the oldest bills first, so what we owe sits on the newest bills{o.paid_bills_n ? ` (${o.paid_bills_n} older bill${o.paid_bills_n === 1 ? " is" : "s are"} fully paid)` : ""}. A bill is due on its date plus the credit days.
        </p>
      </section>
    </div>
  );
}

// "Pick a month": Marg's balance − debit notes made here − our cheques Marg
// doesn't have yet = still to pay; of that, what falls due by the end of the
// month picked (overdue included), and what is left for each month after.
const ymOf = (d) => (d || "").slice(0, 7);
const ymLabel = (ym) => new Date(`${ym}-01T00:00:00`).toLocaleDateString("en-IN", { month: "long", year: "numeric" });
const nextYm = (ym) => {
  const [y, m] = ym.split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
};

function MonthPlan({ o, now }) {
  const thisYm = ymOf(now);
  const bills = o.open_bills.filter((b) => b.to_pay > 0.5);
  const lastYm = bills.reduce((m, b) => (b.due_on && ymOf(b.due_on) > m ? ymOf(b.due_on) : m), thisYm);
  const months = [];
  for (let ym = thisYm; ym <= lastYm; ym = nextYm(ym)) months.push(ym);
  const [pick, setPick] = useState(thisYm);
  const ym = months.includes(pick) ? pick : thisYm;

  const given = o.pending.filter((c) => c.why !== "queued");
  const queued = o.pending.filter((c) => c.why === "queued");
  const sum = (l) => l.reduce((t, c) => t + c.amount, 0);
  const owed = Math.max(0, o.marg_owed);

  // bills by the month they fall due; anything already overdue counts in this month
  const dueYm = (b) => (!b.due_on || ymOf(b.due_on) < thisYm ? thisYm : ymOf(b.due_on));
  const byMonth = {};
  for (const b of bills) (byMonth[dueYm(b)] ||= []).push(b);
  const monthTotal = (m) => (byMonth[m] || []).reduce((t, b) => t + b.to_pay, 0) + (m === thisYm ? o.older_owed : 0);
  const dueBy = months.filter((m) => m <= ym).reduce((t, m) => t + monthTotal(m), 0);
  const after = months.filter((m) => m > ym);
  const rest = after.reduce((t, m) => t + monthTotal(m), 0);

  return (
    <section className="rounded-2xl bg-white border-2 border-navy-200 overflow-hidden">
      <div className="px-4 py-2.5 border-b border-gray-100 flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-[14px] font-semibold text-gray-900">Pay by month</h4>
        <label className="inline-flex items-center gap-2 text-[13px] text-gray-600">
          Month
          <select value={ym} onChange={(e) => setPick(e.target.value)}
            className="h-8 rounded-lg border border-gray-300 bg-white px-2 text-[13px] text-gray-900 focus:outline-none focus:ring-4 focus:ring-indigo-100 focus:border-indigo-500">
            {months.map((m) => <option key={m} value={m}>{ymLabel(m)}</option>)}
          </select>
        </label>
      </div>
      <table className="w-full text-[14px]">
        <tbody className="divide-y divide-gray-50">
          <Line label="Marg ledger balance (what Marg says we owe)" v={owed} />
          {o.app_notes > 0.5 && <Line sign="−" label="Debit notes made here, not in Marg yet" v={o.app_notes} tone="text-emerald-700" />}
          {given.length > 0 && <Line sign="−" label={`Cheques handed over, not in Marg yet · ${given.map((c) => `#${c.cheque_no || "?"}`).join(", ")}`} v={sum(given)} tone="text-emerald-700" />}
          {queued.length > 0 && <Line sign="−" label={`Cheques in the print queue · ${queued.length}`} v={sum(queued)} tone="text-emerald-700" />}
          <tr className="bg-navy-50/60">
            <td className="px-4 py-2.5 font-semibold text-navy-900" colSpan={2}>= Still to pay</td>
            <td className="px-4 py-2.5 text-right"><Money v={o.to_pay} strong className="text-[16px] text-navy-900" /></td>
          </tr>
          <Line sign="−" label={`Due by the end of ${ymLabel(ym)}${o.due_now > 0.5 ? ` (incl. ${inr(o.due_now)} overdue)` : ""}`} v={dueBy} tone={dueBy > 0.5 ? "text-red-600 font-semibold" : "text-gray-900"} />
          <tr className="bg-gray-50">
            <td className="px-4 py-2.5 font-semibold text-gray-900" colSpan={2}>= Due in the months after</td>
            <td className="px-4 py-2.5 text-right"><Money v={rest} strong className="text-[15px] text-gray-900" /></td>
          </tr>
          {after.filter((m) => monthTotal(m) > 0.5).map((m) => (
            <tr key={m}>
              <td className="pl-4 pr-1 py-1.5" />
              <td className="px-2 py-1.5 text-[13px] text-gray-600">
                {ymLabel(m)}
                <span className="text-[12px] text-gray-400"> · {(byMonth[m] || []).map((b) => b.bill_no).join(", ")}</span>
              </td>
              <td className="px-4 py-1.5 text-right"><Money v={monthTotal(m)} className="text-[13px] text-gray-700" /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Line({ sign, label, v, tone = "text-gray-900" }) {
  return (
    <tr>
      <td className="pl-4 pr-1 py-2 w-6 text-gray-400 font-semibold">{sign}</td>
      <td className="px-2 py-2 text-gray-700">{label}</td>
      <td className="px-4 py-2 text-right"><Money v={v} className={tone} /></td>
    </tr>
  );
}
