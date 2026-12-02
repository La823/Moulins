"use client";

// A manufacturer's account in Marg's live ledger, for the manufacturers list
// (admins only): what we owe now, the year's bills and payments, and the
// latest entries with the balance after each. Backend: GET
// /admin/cheques/ledger?manufacturer=<id> (internal/cheques/ledger.go).

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, BookOpen, ChevronDown, ChevronRight, CircleAlert, CircleCheck, FileMinus, Receipt, Scale, ShoppingCart, Wallet } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { LedgerSource, Money } from "@/components/admin/cheques/ui";
import { fmtDate } from "@/lib/format";

const KINDS = {
  purchase: { label: "Bill", icon: Receipt, cls: "text-gray-700" },
  payment: { label: "Payment", icon: Wallet, cls: "text-emerald-700" },
  debit_note: { label: "Debit note", icon: FileMinus, cls: "text-emerald-700" },
  credit_note: { label: "Credit note", icon: FileMinus, cls: "text-amber-700" },
  sale: { label: "Sale to them", icon: ShoppingCart, cls: "text-indigo-700" },
  receipt: { label: "Receipt from them", icon: Wallet, cls: "text-indigo-700" },
  journal: { label: "Journal", icon: Scale, cls: "text-gray-700" },
};

// What each "thing to check" means, in plain words.
export const CHECKS = {
  note_off_list: { label: "Debit note passed as an accounts entry", why: "It's in Marg's ledger but not on its bill list, so the bill-wise figures don't show it. It does count in what we owe.", tone: "amber" },
  sale: { label: "Sale to them", why: "We sold goods to this supplier. It comes off what we owe.", tone: "indigo" },
  receipt: { label: "Money received from them", why: "They paid us. It changes what we owe.", tone: "indigo" },
  journal: { label: "Journal entry", why: "An adjustment by the accountant — not a bill, note or payment.", tone: "amber" },
  credit_note: { label: "Credit note", why: "Adds to what we owe them.", tone: "amber" },
  contra: { label: "Contra entry", why: "A transfer entry against this account.", tone: "amber" },
  marg_not_ours: { label: "Payment in Marg, not in our cheques", why: "Marg has this cheque number for them, but our cheque register doesn't.", tone: "red" },
  amount_differs: { label: "Same cheque, different amount", why: "Our cheque and Marg's entry have the same number but different amounts.", tone: "red" },
  number_differs: { label: "Same payment, cheque number differs", why: "Same supplier, same amount, within 3 days — but the cheque number is typed differently in our register and in Marg. Check the cheque book for the right one.", tone: "amber" },
  ours_not_in_marg: { label: "Our cheque, not in Marg", why: "In our register, but Marg has no payment with this number for them yet.", tone: "red" },
  ours_dated_later: { label: "Our cheque dated after today", why: "Post-dated (or a mistyped date): Marg can't have it yet.", tone: "amber" },
};
const TONE = { amber: "bg-amber-50 text-amber-800 ring-amber-200", red: "bg-red-50 text-red-700 ring-red-200", indigo: "bg-indigo-50 text-indigo-700 ring-indigo-200" };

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
  const [view, setView] = useState("months"); // months | latest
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
      <LedgerChecks a={a} />
      <div className="mb-2 inline-flex p-0.5 rounded-lg bg-gray-100 border border-gray-200/70">
        {[["months", "Month by month"], ["latest", "Latest entries"]].map(([k, l]) => (
          <button key={k} type="button" onClick={() => setView(k)}
            className={`h-7 px-2.5 rounded-md text-[13px] font-medium ${view === k ? "bg-white text-gray-900 shadow-sm ring-1 ring-gray-200" : "text-gray-600"}`}>{l}</button>
        ))}
      </div>
      {view === "months" && a.months ? (
        <MonthlyLedger a={a} />
      ) : a.entries.length === 0 ? (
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
                      {e.flag && CHECKS[e.flag] && (
                        <span title={CHECKS[e.flag].why} className={`mt-1 inline-flex items-center gap-1 h-5 px-1.5 rounded-full ring-1 ring-inset text-[11px] font-medium ${TONE[CHECKS[e.flag].tone]}`}>
                          <CircleAlert className="size-3" /> {CHECKS[e.flag].label}
                        </span>
                      )}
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

// The year's things to check: Marg entries that aren't bills, debit-note
// bills or payments we know, and our cheques Marg doesn't have.
function LedgerChecks({ a }) {
  const list = a.checks || [];
  if (!list.length)
    return (
      <p className="mb-4 inline-flex items-center gap-1.5 text-[13px] text-emerald-700 bg-emerald-50 rounded-lg px-2.5 py-1.5">
        <CircleCheck className="size-4" /> Nothing to check this year — every entry is a bill, a debit note on Marg&apos;s bill list, or a payment matching our cheques.
        {a.no_cheque_no > 0 && <span className="text-gray-500"> ({a.no_cheque_no} Marg payment{a.no_cheque_no === 1 ? " has" : "s have"} no cheque number.)</span>}
      </p>
    );
  return (
    <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50/40 overflow-hidden">
      <div className="px-3 py-2 text-[13px] font-semibold text-amber-900 flex items-center gap-1.5">
        <CircleAlert className="size-4" /> {list.length} thing{list.length === 1 ? "" : "s"} to check this year
      </div>
      <div className="divide-y divide-amber-100 bg-white">
        {list.map((c, i) => {
          const C = CHECKS[c.kind] || { label: c.kind, why: "", tone: "amber" };
          return (
            <div key={i} className="px-3 py-2 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <span className={`inline-flex items-center h-5 px-1.5 rounded-full ring-1 ring-inset text-[11px] font-medium ${TONE[C.tone]}`}>{C.label}</span>
                <span className="ml-2 text-[12px] text-gray-500 tabular-nums">{fmtDate(c.date)}</span>
                {c.kind === "number_differs" ? (
                  <span className="ml-2 text-[12px] text-gray-700 tabular-nums">ours #{c.cheque_no}{c.bank ? ` (${c.bank})` : ""} · Marg #{c.marg_cheque_no}</span>
                ) : (
                  c.cheque_no && <span className="ml-2 text-[12px] text-gray-700 tabular-nums">#{c.cheque_no}{c.bank ? ` · ${c.bank}` : ""}</span>
                )}
                {c.text && <div className="text-[12px] text-gray-600 truncate" title={c.text}>{c.text}</div>}
                <div className="text-[12px] text-gray-500">{C.why}</div>
              </div>
              <div className="text-right shrink-0">
                <Money v={c.amount} className="text-gray-900" />
                {c.marg_amount != null && <div className="text-[11px] text-red-700">Marg: <Money v={c.marg_amount} /></div>}
              </div>
            </div>
          );
        })}
      </div>
      {a.no_cheque_no > 0 && <div className="px-3 py-1.5 text-[11px] text-gray-500 border-t border-amber-100">{a.no_cheque_no} Marg payment{a.no_cheque_no === 1 ? " has" : "s have"} no cheque number, so they can&apos;t be matched by number.</div>}
    </div>
  );
}

// "Cr" when we owe them (Marg's way of writing it), "Dr" when they owe us
const crdr = (v) => (Math.abs(v) < 0.5 ? "—" : `${Math.abs(v).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${v > 0 ? "Cr" : "Dr"}`);
const num = (v) => (v > 0.005 ? v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "");

// Marg's monthly ledger: the opening, then April to March — Debit (payments,
// debit notes, sales to them), Credit (bills), and the balance after each
// month — with the totals. A month opens to its entries.
function MonthlyLedger({ a }) {
  const [open, setOpen] = useState({});
  const nowMonth = new Date().toLocaleDateString("en-CA").slice(0, 7);
  const totalDr = a.months.reduce((t, m) => t + m.debit, 0) + (a.opening < 0 ? -a.opening : 0);
  const totalCr = a.months.reduce((t, m) => t + m.credit, 0) + (a.opening > 0 ? a.opening : 0);
  const label = (ym) => new Date(ym + "-01T00:00:00").toLocaleDateString("en-IN", { month: "short", year: "numeric" });
  return (
    <div className="rounded-lg border border-gray-200 overflow-hidden">
      <table className="w-full text-[14px] tabular-nums">
        <thead className="bg-gray-50 text-[12px] font-semibold text-gray-500">
          <tr>
            <th className="text-left px-3 py-2">Particulars</th>
            <th className="text-right px-3 py-2" title="Payments, debit notes, sales to them">Debit</th>
            <th className="text-right px-3 py-2" title="Purchase bills">Credit</th>
            <th className="text-right px-3 py-2" title="Cr: we owe them · Dr: they owe us">Balance</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          <tr className="bg-sky-50/40">
            <td className="px-3 py-2 font-medium text-sky-800">Opening</td>
            <td className="px-3 py-2 text-right">{a.opening < 0 ? num(-a.opening) : ""}</td>
            <td className="px-3 py-2 text-right text-sky-800">{a.opening > 0 ? num(a.opening) : ""}</td>
            <td className="px-3 py-2 text-right text-[12px] text-gray-500">1 Apr</td>
          </tr>
          {a.months.map((m) => {
            const future = m.month > nowMonth;
            const has = m.entries.length > 0;
            const isOpen = open[m.month];
            const flags = m.entries.filter((e) => e.flag).length;
            return (
              <MonthRows key={m.month} m={m} label={label(m.month)} future={future} has={has} isOpen={isOpen} flags={flags}
                current={m.month === nowMonth} onToggle={() => has && setOpen((x) => ({ ...x, [m.month]: !x[m.month] }))} />
            );
          })}
        </tbody>
        <tfoot className="border-t-2 border-gray-200 bg-gray-50 font-semibold">
          <tr>
            <td className="px-3 py-2 text-gray-700">Total</td>
            <td className="px-3 py-2 text-right text-gray-900">{num(totalDr)}</td>
            <td className="px-3 py-2 text-right text-gray-900">{num(totalCr)}</td>
            <td className="px-3 py-2 text-right text-navy-900">{a.owed != null ? crdr(a.owed) : ""}</td>
          </tr>
        </tfoot>
      </table>
      <div className="px-3 py-1.5 text-[11px] text-gray-500 border-t border-gray-100">
        Debit: payments, debit notes and sales to them · Credit: purchase bills · Cr: we owe them, Dr: they owe us. Click a month for its entries.
      </div>
    </div>
  );
}

function MonthRows({ m, label, future, has, isOpen, flags, current, onToggle }) {
  return (
    <>
      <tr onClick={onToggle} className={`${has ? "cursor-pointer hover:bg-gray-50" : ""} ${current ? "bg-navy-50/50" : ""}`}>
        <td className="px-3 py-2">
          <span className="inline-flex items-center gap-1.5">
            {has ? (isOpen ? <ChevronDown className="size-3.5 text-gray-400" /> : <ChevronRight className="size-3.5 text-gray-400" />) : <span className="w-3.5" />}
            <span className={future ? "text-gray-400" : "text-gray-900"}>{label}</span>
            {has && <span className="text-[11px] text-gray-400">{m.entries.length} entr{m.entries.length === 1 ? "y" : "ies"}</span>}
            {flags > 0 && <span title="Entries to check this month" className="inline-flex items-center gap-0.5 text-[11px] text-amber-700"><CircleAlert className="size-3" /> {flags}</span>}
          </span>
        </td>
        <td className="px-3 py-2 text-right text-emerald-700">{num(m.debit)}</td>
        <td className="px-3 py-2 text-right text-gray-900">{num(m.credit)}</td>
        <td className="px-3 py-2 text-right font-medium text-gray-900">{future ? "" : crdr(m.balance)}</td>
      </tr>
      {isOpen && m.entries.map((e, i) => {
        const K = KINDS[e.kind] || { label: e.kind, icon: Scale, cls: "text-gray-600" };
        return (
          <tr key={i} className="bg-gray-50/60 text-[13px]">
            <td className="pl-9 pr-3 py-1.5">
              <span className="text-gray-500 mr-2">{fmtDate(e.date)}</span>
              <span className={`font-medium ${K.cls}`}>{K.label}</span>
              {e.cheque_no && <span className="ml-1 text-gray-900">#{e.cheque_no}</span>}
              {e.flag && CHECKS[e.flag] && <span title={CHECKS[e.flag].why} className="ml-1.5 text-[11px] text-amber-700">· {CHECKS[e.flag].label}</span>}
              <div className="text-[12px] text-gray-500 truncate max-w-md" title={e.narration}>{e.narration}</div>
            </td>
            <td className="px-3 py-1.5 text-right text-emerald-700">{e.amount > 0 ? num(e.amount) : ""}</td>
            <td className="px-3 py-1.5 text-right">{e.amount < 0 ? num(-e.amount) : ""}</td>
            <td className="px-3 py-1.5 text-right text-gray-500">{crdr(e.balance)}</td>
          </tr>
        );
      })}
    </>
  );
}
