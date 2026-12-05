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

import { Fragment, useState } from "react";
import { CircleAlert, CircleCheck } from "lucide-react";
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

export function MonthPlan({ o, now, creditDays, creditDefault, ledger, allBills }) {
  const thisYm = ymOf(now);
  const bills = o.open_bills.filter((b) => b.owed > 0.5);
  const lastYm = bills.reduce((m, b) => (b.due_on && ymOf(b.due_on) > m ? ymOf(b.due_on) : m), thisYm);
  // past months of the year too, from the first month of Marg's ledger
  const firstYm = ledger?.months?.length ? ledger.months[0].month : thisYm;
  const months = [];
  for (let ym = firstYm < thisYm ? firstYm : thisYm; ym <= lastYm; ym = nextYm(ym)) months.push(ym);
  const [pick, setPick] = useState(thisYm);
  const ym = months.includes(pick) ? pick : thisYm;
  const start = `${ym}-01`;
  const end = lastDay(ym);
  const picker = (
    <label className="inline-flex items-center gap-2 text-[13px] text-gray-600">
      Month
      <select value={ym} onChange={(e) => setPick(e.target.value)}
        className="h-8 rounded-lg border border-gray-300 bg-white px-2 text-[13px] text-gray-900 focus:outline-none focus:ring-4 focus:ring-indigo-100 focus:border-indigo-500">
        {months.map((m) => <option key={m} value={m}>{ymLabel(m)}{m === thisYm ? " (this month)" : ""}</option>)}
      </select>
    </label>
  );
  if (ym < thisYm) return <PastMonth ym={ym} ledger={ledger} allBills={allBills || []} o={o} picker={picker} creditDays={creditDays} creditDefault={creditDefault} />;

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
        {picker}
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

// LedgerSplit — Marg's ledger balance now, worked out from a month picked:
//   owed at the start of the month
// + that month's net bills (purchase bills − debit notes − sales bills)
// + the net bills from the month's end to today
// − payments Marg has from the month's start to today
// = Marg's ledger balance now (checked); less our cheques handed over that
// Marg doesn't have yet = still to pay. All from Marg's ledger, by entry date.
export function LedgerSplit({ ledger, o, now }) {
  const thisYm = ymOf(now);
  const ms = (ledger?.months || []).filter((m) => m.month <= thisYm);
  const [pick, setPick] = useState(thisYm);
  if (!ledger) return <div className="h-48 rounded-2xl bg-white border border-stone-200 animate-pulse" />;
  if (!ledger.party_codes?.length || !ms.length) return null;
  const found = ms.findIndex((m) => m.month === pick);
  const i = found >= 0 ? found : ms.length - 1;
  const ym = ms[i].month;
  const add = (list) => {
    const t = { bills: 0, notes: 0, sales: 0, paid: 0, other: 0, pays: [] };
    for (const m of list)
      for (const e of m.entries || []) {
        if (e.kind === "purchase") t.bills += -e.amount;
        else if (e.kind === "debit_note") t.notes += e.amount;
        else if (e.kind === "sale") t.sales += e.amount;
        else if (e.kind === "payment") (t.paid += e.amount), t.pays.push(e);
        else t.other += e.amount;
      }
    t.net = t.bills - t.notes - t.sales;
    return t;
  };
  const one = add([ms[i]]);
  const rest = add(ms.slice(i + 1));
  const hasRest = i + 1 < ms.length;
  const start = i === 0 ? ledger.opening ?? 0 : ms[i - 1].balance;
  const paid = one.paid + rest.paid;
  const other = one.other + rest.other;
  const pays = [...one.pays, ...rest.pays].sort((x, y) => (y.date || "").localeCompare(x.date || ""));
  const bal = ms[ms.length - 1].balance;
  const worked = start + one.net + rest.net - paid - other;
  const adds = Math.abs(worked - bal) < 1;
  const given = o.pending.filter((c) => c.why !== "queued");
  const queued = o.pending.filter((c) => c.why === "queued");
  const handed = given.reduce((t, c) => t + c.amount, 0);
  const inQueue = queued.reduce((t, c) => t + c.amount, 0);
  const month = ymLabel(ym);
  const restLabel = hasRest ? `${ymShort(ms[i + 1].month)} → today` : "Since then";

  return (
    <section className="rounded-2xl bg-white border border-stone-200 overflow-hidden">
      {/* header: Marg's balance first */}
      <div className="px-5 py-4 bg-gradient-to-br from-navy-950 via-navy-900 to-navy-800 text-white flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-[12px] text-white/60">Marg ledger balance now</div>
          <Money v={bal} strong className="text-[24px] text-white" />
        </div>
        <label className="inline-flex items-center gap-2 text-[13px] text-white/70">
          Worked out from
          <select value={ym} onChange={(e) => setPick(e.target.value)}
            className="h-8 rounded-lg bg-white/10 ring-1 ring-white/20 px-2 text-[13px] text-white focus:outline-none focus:ring-gold-400 [&>option]:text-gray-900">
            {ms.map((m) => <option key={m.month} value={m.month}>{ymLabel(m.month)}</option>)}
          </select>
        </label>
      </div>

      {/* the two periods' bills, side by side */}
      <div className="grid sm:grid-cols-2 gap-3 p-4">
        <NetCard title={month} t={one} />
        <NetCard title={restLabel} t={rest} muted={!hasRest} />
      </div>

      {/* the working */}
      <div className="px-4 pb-4">
        <div className="rounded-xl border border-gray-200 overflow-hidden">
          <table className="w-full text-[14px]">
            <tbody className="divide-y divide-gray-100">
              <Calc label={`Owed at the start of ${month}`} v={start} />
              <Calc sign="+" label={`Net bills, ${month}`} v={one.net} />
              <Calc sign="+" label={`Net bills, ${hasRest ? restLabel.replace("→", "to") : "since then"}`} v={rest.net} />
              <Calc sign="−" label={`Payments in Marg since 1 ${month}`} v={paid} green
                more={pays.length > 0 && `${pays.length} payment${pays.length === 1 ? "" : "s"}`}>
                {pays.map((e, k) => (
                  <div key={k} className="flex justify-between gap-3 text-[12px] text-gray-600">
                    <span className="truncate" title={e.narration}>{e.cheque_no ? `Cheque ${e.cheque_no}` : "Payment"} · {fmtDate(e.date)}</span>
                    <span className="tabular-nums">{inr(e.amount)}</span>
                  </div>
                ))}
              </Calc>
              {Math.abs(other) > 0.5 && <Calc sign={other > 0 ? "−" : "+"} label="Other entries in Marg (journals)" v={Math.abs(other)} />}
              <tr className="bg-gray-50">
                <td className="px-4 py-2.5" colSpan={2}>
                  <span className="font-semibold text-gray-900">= Marg ledger balance</span>
                  <span className={`ml-2 inline-flex items-center gap-1 text-[12px] ${adds ? "text-emerald-700" : "text-amber-700"}`}>
                    {adds ? <CircleCheck className="size-3.5" /> : <CircleAlert className="size-3.5" />}
                    {adds ? "matches Marg" : `differs from Marg by ${inr(Math.abs(worked - bal))}`}
                  </span>
                  <div className="text-[12px] text-gray-500 tabular-nums mt-0.5">
                    {inr(start)} + {inr(one.net)} + {inr(rest.net)} − {inr(paid)}{Math.abs(other) > 0.5 ? ` − ${inr(other)}` : ""}
                  </div>
                </td>
                <td className="px-4 py-2.5 text-right align-top"><Money v={worked} strong className="text-gray-900" /></td>
              </tr>
              {handed > 0.5 && (
                <Calc sign="−" label="Cheques handed over, not in Marg yet" v={handed} green
                  more={given.map((c) => `#${c.cheque_no || "?"}`).join(", ")}>
                  {given.map((c) => (
                    <div key={c.id} className="flex justify-between gap-3 text-[12px] text-gray-600">
                      <span>{c.bank ? `${c.bank} ` : ""}#{c.cheque_no || "?"} · {c.date ? fmtDate(c.date) : "no date"} · {WHY[c.why] || c.why}</span>
                      <span className="tabular-nums">{inr(c.amount)}</span>
                    </div>
                  ))}
                </Calc>
              )}
              {inQueue > 0.5 && <Calc sign="−" label={`Cheques in the print queue (${queued.length})`} v={inQueue} green />}
              <tr className="bg-navy-50">
                <td className="px-4 py-3" colSpan={2}>
                  <span className="font-semibold text-navy-900">= Still to pay</span>
                  {(handed > 0.5 || inQueue > 0.5) && (
                    <div className="text-[12px] text-gray-500 tabular-nums mt-0.5">
                      {inr(bal)}{handed > 0.5 ? ` − ${inr(handed)}` : ""}{inQueue > 0.5 ? ` − ${inr(inQueue)}` : ""}
                    </div>
                  )}
                </td>
                <td className="px-4 py-3 text-right align-top"><Money v={Math.max(0, bal - handed - inQueue)} strong className="text-[17px] text-navy-900" /></td>
              </tr>
            </tbody>
          </table>
        </div>
        <Mismatch month={month} start={start} paid={paid} other={other} handed={handed + inQueue}
          adjusted={bal - handed - inQueue} nets={[one.net, rest.net]} />
      </div>
    </section>
  );
}

// The adjusted ledger (Marg's balance less our cheques it doesn't have yet)
// against the net bills from the month picked on: the gap is what was owed
// going into the month, less every payment and cheque since.
function Mismatch({ month, start, paid, other, handed, adjusted, nets }) {
  const sum = nets[0] + nets[1];
  const gap = adjusted - sum;
  const same = Math.abs(gap) < 1;
  const tone = same ? "border-emerald-200 bg-emerald-50/60" : gap > 0 ? "border-amber-200 bg-amber-50/60" : "border-sky-200 bg-sky-50/60";
  return (
    <div className={`mt-3 rounded-xl border px-4 py-3 text-[13px] ${tone}`}>
      <div className="grid sm:grid-cols-3 gap-3 tabular-nums">
        <div>
          <div className="text-[12px] text-gray-500">Adjusted ledger</div>
          <Money v={adjusted} strong className="text-[15px] text-navy-900" />
          <div className="text-[11px] text-gray-500">Marg balance − cheques handed over</div>
        </div>
        <div>
          <div className="text-[12px] text-gray-500">Net bills, {month} onwards</div>
          <Money v={sum} strong className="text-[15px] text-navy-900" />
          <div className="text-[11px] text-gray-500">{inr(nets[0])} + {inr(nets[1])}</div>
        </div>
        <div>
          <div className="text-[12px] text-gray-500">{same ? "Difference" : gap > 0 ? "Adjusted ledger is more by" : "Adjusted ledger is less by"}</div>
          <Money v={Math.abs(gap)} strong className={`text-[15px] ${same ? "text-emerald-700" : gap > 0 ? "text-amber-800" : "text-sky-800"}`} />
          <div className="text-[11px] text-gray-500">{inr(adjusted)} − {inr(sum)}</div>
        </div>
      </div>
      <p className="mt-2.5 pt-2.5 border-t border-black/5 text-gray-700">
        {same
          ? `They match: what we still owe is exactly the net bills from ${month} onwards.`
          : gap > 0
          ? `We still owe ${inr(gap)} more than the bills from ${month} onwards — that much is still unpaid on bills from before ${month}.`
          : `We owe ${inr(-gap)} less than the bills from ${month} onwards — payments since then have already covered that much of these bills.`}
        {!same && (
          <span className="block text-[12px] text-gray-500 tabular-nums mt-1">
            Owed at the start of {month} {inr(start)} − payments in Marg since {inr(paid)}{Math.abs(other) > 0.5 ? ` − other entries ${inr(other)}` : ""}{handed > 0.5 ? ` − cheques handed over ${inr(handed)}` : ""} = {inr(gap)}
          </span>
        )}
      </p>
    </div>
  );
}

// one period's bills: purchases less debit notes and sales bills = net
function NetCard({ title, t, muted }) {
  return (
    <div className={`rounded-xl border border-gray-200 px-4 py-3 ${muted ? "opacity-60" : ""}`}>
      <div className="text-[12px] font-semibold uppercase tracking-wide text-gray-500 mb-2">{title}</div>
      <div className="space-y-1 text-[13px] tabular-nums">
        <div className="flex justify-between"><span className="text-gray-600">Purchase bills</span><Money v={t.bills} className="text-gray-900" /></div>
        <div className="flex justify-between"><span className="text-gray-600">− Debit notes</span><Money v={t.notes} className="text-emerald-700" /></div>
        <div className="flex justify-between"><span className="text-gray-600">− Sales bills</span><Money v={t.sales} className="text-emerald-700" /></div>
      </div>
      <div className="mt-2 pt-2 border-t border-gray-100 flex justify-between items-baseline">
        <span className="text-[13px] font-semibold text-navy-900">Net bills</span>
        <Money v={t.net} strong className="text-[15px] text-navy-900" />
      </div>
      <div className="text-[11px] text-gray-400 tabular-nums text-right">{inr(t.bills)} − {inr(t.notes)} − {inr(t.sales)}</div>
    </div>
  );
}

// a line of the working; children fold open under it
function Calc({ sign = "", label, v, green, more, children }) {
  const [open, setOpen] = useState(false);
  const has = Array.isArray(children) ? children.length > 0 : !!children;
  return (
    <tr className="align-top">
      <td className="pl-4 pr-1 py-2 w-6 text-gray-400 font-semibold">{sign}</td>
      <td className="px-2 py-2">
        <span className="text-gray-800">{label}</span>
        {more && has && (
          <button type="button" onClick={() => setOpen(!open)} className="ml-2 text-[12px] text-indigo-600 hover:text-indigo-800">{more} · {open ? "hide" : "show"}</button>
        )}
        {open && has && <div className="mt-1.5 space-y-0.5 border-l-2 border-gray-100 pl-2.5">{children}</div>}
      </td>
      <td className="px-4 py-2 text-right whitespace-nowrap"><Money v={v} className={green ? "text-emerald-700" : "text-gray-900"} /></td>
    </tr>
  );
}

// A month gone by, rebuilt from Marg's ledger: what we owed at its start sat on
// the newest bills (payments clear the oldest first); of that, what was
// already due or fell due in the month, less Marg's debit notes and payments
// in the month = what was left unpaid at its end (or paid ahead of due dates).
function PastMonth({ ym, ledger, allBills, o, picker, creditDays, creditDefault }) {
  const ms = ledger.months || [];
  const i = ms.findIndex((m) => m.month === ym);
  if (i < 0) return null;
  const start = `${ym}-01`;
  const end = lastDay(ym);
  const balStart = i === 0 ? ledger.opening ?? 0 : ms[i - 1].balance;
  const balEnd = ms[i].balance;
  const t = { purchase: 0, note: 0, other: 0 };
  const pays = [];
  for (const e of ms[i].entries || []) {
    if (e.kind === "purchase") t.purchase += -e.amount;
    else if (e.kind === "debit_note") t.note += e.amount;
    else if (e.kind === "payment") pays.push(e);
    else t.other += e.amount;
  }
  const paid = pays.reduce((s, e) => s + e.amount, 0);

  // what was owed on each bill at the month's start: the balance on the newest bills
  const invs = allBills.filter((b) => b.kind !== "debit_note" && b.bill_date < start).sort((a, b) => b.bill_date.localeCompare(a.bill_date));
  let left = Math.max(0, balStart);
  const owedAt = [];
  for (const b of invs) {
    if (left <= 0.5) break;
    const share = Math.min(b.total, left);
    left -= share;
    owedAt.push({ ...b, bill_no: b.supplier_bill_no || b.marg_no, owed: share });
  }
  const older = left; // beyond the bills we have (more than a year back)
  const sum = (l) => l.reduce((s, x) => s + x.owed, 0);
  const overdueIn = owedAt.filter((b) => !b.due_on || b.due_on < start);
  const fallsDue = owedAt.filter((b) => b.due_on && b.due_on >= start && b.due_on <= end);
  const notYet = owedAt.filter((b) => b.due_on && b.due_on > end);
  // bills dated in the month itself
  const newBills = allBills.filter((b) => b.kind !== "debit_note" && b.bill_date >= start && b.bill_date <= end)
    .map((b) => ({ ...b, bill_no: b.supplier_bill_no || b.marg_no, owed: b.total }));
  const newDue = newBills.filter((b) => b.due_on && b.due_on <= end);
  const prev = sum(overdueIn) + older;
  const due = sum(fallsDue) + sum(newDue);
  const dueTotal = prev + due;
  const off = t.note + paid + t.other;
  const diff = dueTotal - off;
  const adds = Math.abs(balStart + t.purchase - t.note - paid - t.other - balEnd) < 1;
  const ours = o.pending.filter((c) => ymOf(c.date) === ym);

  return (
    <section className="rounded-2xl bg-white border-2 border-navy-200 overflow-hidden">
      <div className="px-4 py-2.5 border-b border-gray-100 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-[14px] font-semibold text-gray-900">{ymLabel(ym)} — what was due and what was paid</h4>
          <p className="text-[12px] text-gray-500">From Marg&apos;s ledger. Credit period {creditDays} days{creditDefault ? " (default)" : ""}: a bill is due {creditDays} days after its bill date.</p>
        </div>
        {picker}
      </div>
      <table className="w-full text-[14px]">
        <tbody className="divide-y divide-gray-100">
          <Row sign="" label={`Still owed from before ${ymLabel(ym)}, already due`} sub={prev > 0.5 ? "overdue going into the month" : "nothing overdue going in"} v={prev} tone={prev > 0.5 ? "text-red-600" : ""}>
            {older > 0.5 && <BillLine label="Older than the bills listed here" v={older} />}
            {overdueIn.map((b) => <BillLine key={b.invoice_key} b={b} />)}
          </Row>
          <Row sign="+" label={`Falling due in ${ymLabel(ym)}`} sub={`${fallsDue.length + newDue.length} bill${fallsDue.length + newDue.length === 1 ? "" : "s"}`} v={due}>
            {[...fallsDue, ...newDue].map((b) => <BillLine key={b.invoice_key} b={b} />)}
          </Row>
          <tr className="bg-gray-50">
            <td className="px-4 py-2 font-semibold text-gray-900" colSpan={2}>= Due in {ymLabel(ym)}</td>
            <td className="px-4 py-2 text-right"><Money v={dueTotal} strong className="text-gray-900" /></td>
          </tr>
          {t.note > 0.5 && <Row sign="−" label={`Debit notes in Marg in ${ymLabel(ym)}`} v={t.note} tone="text-emerald-700" />}
          <Row sign="−" label={`Paid in ${ymLabel(ym)} (Marg)`} sub={`${pays.length} payment${pays.length === 1 ? "" : "s"}`} v={paid} tone="text-emerald-700">
            {pays.map((e, k) => (
              <div key={k} className="flex justify-between gap-3 text-[12px] text-gray-600">
                <span className="truncate" title={e.narration}>{e.cheque_no ? `Cheque ${e.cheque_no}` : "Payment"} · {fmtDate(e.date)}</span>
                <span className="tabular-nums">{inr(e.amount)}</span>
              </div>
            ))}
          </Row>
          {Math.abs(t.other) > 0.5 && <Row sign={t.other > 0 ? "−" : "+"} label="Other entries (journals)" v={Math.abs(t.other)} />}
          <tr className={diff > 0.5 ? "bg-red-50/60" : "bg-emerald-50/50"}>
            <td className="px-4 py-3 font-semibold text-navy-900" colSpan={2}>
              {diff > 0.5 ? `= Left unpaid at the end of ${ymLabel(ym)} (overdue)` : diff < -0.5 ? "= Paid ahead of due dates" : "= Everything due was paid"}
            </td>
            <td className="px-4 py-3 text-right"><Money v={Math.abs(diff)} strong className={`text-[17px] ${diff > 0.5 ? "text-red-600" : "text-emerald-700"}`} /></td>
          </tr>
          <Row sign="" label={`Not yet due at the end of ${ymLabel(ym)}`} sub="falls due in later months" v={sum(notYet) + sum(newBills) - sum(newDue)} small>
            {[...notYet, ...newBills.filter((b) => !newDue.includes(b))].map((b) => <BillLine key={b.invoice_key} b={b} />)}
          </Row>
          {ours.length > 0 && (
            <Row sign="" label={`Our cheques dated in ${ymLabel(ym)}, not in Marg yet`} v={ours.reduce((s, c) => s + c.amount, 0)} tone="text-indigo-700" small>
              {ours.map((c) => (
                <div key={c.id} className="flex justify-between gap-3 text-[12px] text-gray-600">
                  <span>{c.bank ? `${c.bank} ` : ""}#{c.cheque_no || "?"} · {fmtDate(c.date)} · {WHY[c.why] || c.why}</span>
                  <span className="tabular-nums">{inr(c.amount)}</span>
                </div>
              ))}
            </Row>
          )}
        </tbody>
      </table>
      <div className={`px-4 py-2 text-[12px] flex items-center gap-1.5 border-t border-gray-100 ${adds ? "text-emerald-700 bg-emerald-50/50" : "text-amber-800 bg-amber-50/60"}`}>
        {adds ? <CircleCheck className="size-3.5" /> : <CircleAlert className="size-3.5" />}
        Marg&apos;s ledger: {inr(balStart)} at the start + bills {inr(t.purchase)} − debit notes {inr(t.note)} − payments {inr(paid)}{Math.abs(t.other) > 0.5 ? ` − other ${inr(t.other)}` : ""} = {inr(balEnd)} at the end{adds ? " ✓" : " — doesn't add up"}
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

export function MonthTable({ ledger: d, o, now }) {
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
