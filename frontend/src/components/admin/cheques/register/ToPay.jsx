"use client";

// "To pay": the Marg purchase bills still to be paid, two ways round —
//  · By supplier: the payment schedule (what falls due when) and each
//    supplier's unpaid bills and unused debit notes, ticked to make cheques;
//  · Bill list: every bill, one per row, with the cheque that pays it and
//    "+ Cheque" to make one (numbered from the bank counter in the header).
// Bills dated before the "settled before" date count as paid (both views,
// one setting on the server: dues_from).

import { Fragment, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowDown, ArrowUp, ArrowUpDown, Banknote, BookOpen, CalendarDays, CalendarRange, Check, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Factory,
  FileMinus, Landmark, Layers, MessageSquare, PanelRightOpen, PenLine, Plus, Receipt, SlidersHorizontal, X,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import Loader from "@/components/Loader";
import { PAY_KEY, isNote, outstanding } from "@/components/admin/cheques/InvoicePicker";
import {
  Btn, Chip, DateField, DateRangeButton, DueText, LedgerSource, PAY_STATES, PayStateBadge, billPayState, Empty, InfoTip, METHODS, Money, Popover, SearchBox, Segmented, StatusBadge,
  cardCls, inputCls, smallInputCls, thCls,
} from "@/components/admin/cheques/ui";
import { addDays, fmtDate, fmtDateLong, inr, today } from "@/lib/chequeFormat";
import { SumBadge } from "./Accounts";
import { DebitNoteButton, RemarksButton, billState, notesLeft } from "./BillExtras";
import { useChequeEdit } from "../access";
import { useChequeRange } from "../range";
import CreditDays from "./CreditDays";
import SupplierPanel from "./SupplierPanel";

export const NO_FILTERS = { supplier: "", from: "", to: "", due: "", min: "", max: "", pay: "", bank: "" };
// the payment-status pills over the bill list, in order
const PAY_FILTERS = ["unpaid", "part", "queued", "given", "initiated", "paid"];
// the ones a "To pay" list can hold, and the ones a "Paid" list can
const IN_UNPAID = ["unpaid", "part", "queued"];
const IN_PAID = ["given", "initiated", "paid"];
const DUE_OPTS = [["overdue", "Overdue"], ["7", "Due in 7 days"], ["15", "Due in 15 days"], ["30", "Due in 30 days"], ["later", "Due after 30 days"]];

export default function ToPayTab({ view, setView, intent, counter, openCounter, setCounter, say, changed, refresh, onOpen, onRecord, onOpenAccount }) {
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [older, setOlder] = useState(false);
  const [from, setFrom] = useState(null); // the settled-before date, as the server sent it
  const [panel, setPanel] = useState(null); // the supplier key whose side panel is open
  useEffect(() => {
    const t = setTimeout(() => setQ(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  return (
    <div className={cardCls}>
      <div className="px-4 py-3 border-b border-gray-100 flex flex-wrap items-center gap-2.5">
        <SearchBox value={search} onChange={setSearch} placeholder="Search supplier, bill no., cheque no." className="w-full sm:w-80" />
        <Segmented value={view} onChange={setView} options={[["bills", "Bill list", null, Receipt], ["months", "By month", null, CalendarRange], ["supplier", "By supplier", null, Factory]]} />
        <div className="ml-auto">
          <SettledBefore from={from} older={older} setOlder={setOlder} say={say} onSaved={changed} />
        </div>
      </div>
      {view === "bills" || view === "months" ? (
        <BillsView
          key={intent.n} intent={intent} byMonth={view === "months"} q={q} older={older} onFrom={setFrom} counter={counter} setCounter={setCounter} openCounter={openCounter}
          say={say} changed={changed} refresh={refresh} onOpen={onOpen} onSupplier={setPanel}
        />
      ) : (
        <SupplierView q={q} older={older} onFrom={setFrom} counter={counter} openCounter={openCounter} say={say} changed={changed} refresh={refresh} onRecord={onRecord} onOpenAccount={onOpenAccount} onSupplier={setPanel} />
      )}
      {panel && <SupplierPanel key={panel} supplierKey={panel} onClose={() => setPanel(null)} say={say} changed={changed} />}
    </div>
  );
}

// The date before which Marg bills count as settled, and a switch to show them anyway.
function SettledBefore({ from, older, setOlder, say, onSaved }) {
  const canEdit = useChequeEdit();
  const [edit, setEdit] = useState("");
  const save = async (close) => {
    try {
      await apiFetch("/admin/cheques/dues/from", { method: "PUT", body: JSON.stringify({ from: edit }) });
      say(`Bills before ${fmtDate(edit)} now count as settled`);
      close();
      onSaved();
    } catch (e) {
      say(e.message || "Could not save the date", true);
    }
  };
  return (
    <Popover
      align="right" width="w-80"
      button={({ toggle }) => (
        <button type="button" onClick={() => { setEdit(from || today()); toggle(); }}
          className={`h-10 inline-flex items-center gap-2 px-3 rounded-lg border text-[13px] transition-colors ${older ? "border-indigo-300 bg-indigo-50 text-indigo-800" : "border-gray-300 bg-white text-gray-600 hover:bg-gray-50"}`}>
          <CalendarDays className="size-4 opacity-70" />
          {older ? "Showing all bills" : <>Bills from <b className="font-medium text-gray-900">{from ? fmtDate(from) : "…"}</b></>}
          <ChevronDown className="size-4 opacity-60" />
        </button>
      )}
    >
      {({ close }) => (
        <div>
          <p className="text-[13px] text-gray-600 mb-3">Bills dated before this are treated as settled and left out of To pay.</p>
          <div className="flex gap-2">
            <input type="date" value={edit} onChange={(e) => setEdit(e.target.value)} className={`${smallInputCls} flex-1`} />
            {canEdit && <Btn size="sm" variant="primary" onClick={() => save(close)} disabled={!edit || edit === from}>Save</Btn>}
          </div>
          <label className="flex items-center gap-2 mt-3 text-[13px] text-gray-700 cursor-pointer select-none">
            <input type="checkbox" checked={older} onChange={(e) => setOlder(e.target.checked)} className="size-4 accent-navy-900" />
            Also show the older bills
          </label>
        </div>
      )}
    </Popover>
  );
}

// ---- bill list -----------------------------------------------------------------------

// The bill list's filters, applied in the page (the list is loaded whole).
function filterBills(list, f, now) {
  const min = f.min.trim() === "" ? null : Number(f.min);
  const max = f.max.trim() === "" ? null : Number(f.max);
  return list.filter((b) => {
    if (f.supplier && b.supplier !== f.supplier) return false;
    if (f.from && b.bill_date < f.from) return false;
    if (f.to && b.bill_date > f.to) return false;
    if (min !== null && !isNaN(min) && b.total < min) return false;
    if (max !== null && !isNaN(max) && b.total > max) return false;
    if (f.due) {
      const open = b.remaining > 0.5;
      if (!open || !b.due_on) return false;
      if (f.due === "overdue" && !(b.due_on < now)) return false;
      if (["7", "15", "30"].includes(f.due) && !(b.due_on >= now && b.due_on < addDays(now, Number(f.due)))) return false;
      if (f.due === "later" && !(b.due_on >= addDays(now, 30))) return false;
    }
    if (f.pay && billState(b, billPayState) !== f.pay) return false;
    if (f.bank && !b.payments.some((x) => x.bank === f.bank)) return false;
    return true;
  });
}

// Sorts by a column; ties keep the list's own order. Empty values go last.
function sortBills(list, { key, dir }) {
  if (!key) return list;
  const val = (b) => {
    switch (key) {
      case "date": return b.bill_date;
      case "supplier": return b.supplier.toLowerCase();
      case "billno": return (b.supplier_bill_no || b.marg_no || "").toLowerCase();
      case "amount": return b.total;
      case "due": return b.remaining > 0.5 ? b.due_on : null;
      case "cheque": return b.payments[0]?.cheque_no || null;
      default: return null;
    }
  };
  return list
    .map((b, i) => ({ b, i, v: val(b) }))
    .sort((x, y) => {
      if (x.v == null || x.v === "") return y.v == null || y.v === "" ? x.i - y.i : 1;
      if (y.v == null || y.v === "") return -1;
      const c = typeof x.v === "number" ? x.v - y.v : String(x.v).localeCompare(String(y.v), undefined, { numeric: true });
      return c ? c * dir : x.i - y.i;
    })
    .map((x) => x.b);
}

function BillsView({ intent, byMonth, q, older, onFrom, counter, setCounter, openCounter, say, changed, refresh, onOpen, onSupplier }) {
  const canEdit = useChequeEdit();
  const range = useChequeRange();
  const [data, setData] = useState(null);
  const [show, setShow] = useState(intent.show ?? "unpaid");
  const [making, setMaking] = useState(""); // invoice_key of the cheque being made
  const [sort, setSort] = useState({ key: intent.sort || "", dir: 1 });
  // By month, grouped one of three ways (remembered):
  //  · month › supplier: each month, its bills clubbed under each supplier;
  //  · supplier › month: each supplier (folded to a summary line at first),
  //    its bills split by month;
  //  · bills only: month headings, then the bills.
  // Supplier lines carry the payment statuses and whether the supplier's
  // year adds up in Marg.
  const [group, setGroupState] = useState(() => (typeof window !== "undefined" && localStorage.getItem("cheques.monthGroup")) || "month");
  const setGroup = (g) => {
    setGroupState(g);
    try {
      localStorage.setItem("cheques.monthGroup", g);
    } catch {}
  };
  const club = group !== "plain";
  const supFirst = byMonth && group === "supplier";
  const [folded, setFolded] = useState({}); // "YYYY-MM|supplier key" → folded
  const [openSup, setOpenSup] = useState(() => new Set()); // supplier › month: the suppliers opened
  const [checks, setChecks] = useState(null); // supplier key → its account (Marg check)
  useEffect(() => {
    if (!byMonth || !club || checks) return;
    let off = false;
    apiFetch("/admin/cheques/accounts")
      .then((d) => !off && setChecks(Object.fromEntries((d.accounts || []).map((a) => [a.key, a]))))
      .catch(() => !off && setChecks({}));
    return () => {
      off = true;
    };
  }, [byMonth, club, checks]);
  // every Marg purchase bill (paid too) by supplier and month: the group rows show these
  const [allTotals, setAllTotals] = useState(null);
  useEffect(() => {
    if (!byMonth) return;
    let off = false;
    apiFetch("/admin/cheques/bills/month-totals")
      .then((d) => !off && setAllTotals(d.totals || []))
      .catch(() => !off && setAllTotals([]));
    return () => {
      off = true;
    };
  }, [byMonth, refresh]);
  const [f, setF] = useState({ ...NO_FILTERS, ...intent.f });
  const put = (k, v) => setF((x) => ({ ...x, [k]: v }));

  useEffect(() => {
    let off = false;
    (async () => {
      const qs = new URLSearchParams({ show });
      if (older) qs.set("older", "1");
      if (q.trim()) qs.set("search", q.trim());
      try {
        const d = await apiFetch(`/admin/cheques/bills?${qs}`);
        if (off) return;
        setData(d);
        onFrom(d.from);
      } catch (e) {
        if (!off) say(e.message || "Could not load bills", true);
      }
    })();
    return () => {
      off = true;
    };
  }, [show, older, q, say, refresh, onFrom]);

  const all = (data?.bills || []).filter((b) => range.has(b.bill_date));
  const now = today();
  const suppliers = [...new Set(all.map((b) => b.supplier))].sort((a, b) => a.localeCompare(b));
  const bankNames = [...new Set(all.flatMap((b) => b.payments.map((x) => x.bank)).filter(Boolean))].sort();
  // by month: newest month first, each with its count and totals
  const bills = sortBills(filterBills(all, f, now), byMonth && sort.key !== "date" ? { key: "date", dir: -1 } : sort);
  // how many bills in each payment status, under the other filters
  const payCounts = {};
  for (const b of filterBills(all, { ...f, pay: "" }, now)) {
    const k = billState(b, billPayState);
    payCounts[k] = (payCounts[k] || 0) + 1;
  }
  // a status the current list can't hold switches it to All
  const pickPay = (k) => {
    if (k && ((show === "unpaid" && !IN_UNPAID.includes(k)) || (show === "paid" && !IN_PAID.includes(k)))) setShow("");
    put("pay", f.pay === k ? "" : k);
  };
  const monthTotals = {};
  const groupTotals = {}; // "YYYY-MM|key" → { n, total, left, states }
  const supTotals = {}; // key → { n, total, left, states, months }
  const clubbed = byMonth && club;
  if (byMonth)
    for (const b of bills) {
      const ym = b.bill_date.slice(0, 7);
      const t = (monthTotals[ym] ||= { n: 0, total: 0, left: 0, suppliers: new Set() });
      t.n++;
      t.total += b.total;
      t.left += Math.max(0, b.remaining - notesLeft(b));
      t.suppliers.add(billSupplierKey(b));
      const g = (groupTotals[ym + "|" + billSupplierKey(b)] ||= { n: 0, total: 0, left: 0, states: {} });
      g.n++;
      g.total += b.total;
      g.left += Math.max(0, b.remaining - notesLeft(b));
      const st = billState(b, billPayState);
      g.states[st] = (g.states[st] || 0) + 1;
      const sg = (supTotals[billSupplierKey(b)] ||= { n: 0, total: 0, left: 0, states: {}, months: new Set() });
      sg.n++;
      sg.total += b.total;
      sg.left += Math.max(0, b.remaining - notesLeft(b));
      sg.states[st] = (sg.states[st] || 0) + 1;
      sg.months.add(ym);
    }
  // the group rows count and total every purchase bill of the month, paid or not
  if (byMonth && allTotals) {
    const byGroup = {};
    const byMonthAll = {};
    for (const t of allTotals) {
      byGroup[t.month + "|" + t.key] = t;
      const m = (byMonthAll[t.month] ||= { n: 0, total: 0, notes: 0, sales: 0, suppliers: new Set() });
      m.n += t.n;
      m.total += t.total;
      m.notes += t.notes;
      m.sales += t.sales;
      if (t.n) m.suppliers.add(t.key);
    }
    for (const [gk, g] of Object.entries(groupTotals)) {
      const t = byGroup[gk];
      if (t) Object.assign(g, { n: t.n, total: t.total, notes: t.notes, sales: t.sales });
    }
    for (const [k, sg] of Object.entries(supTotals)) {
      const a = { n: 0, total: 0, notes: 0, sales: 0 };
      for (const ym of sg.months) {
        const t = byGroup[ym + "|" + k];
        if (t) for (const f of Object.keys(a)) a[f] += t[f];
      }
      if (a.n) Object.assign(sg, a);
    }
    for (const [ym, mt] of Object.entries(monthTotals)) {
      const m = byMonthAll[ym];
      if (m) Object.assign(mt, m);
    }
  }
  // clubbed: within a month, supplier by supplier (A–Z), newest bill first
  // supplier › month: supplier by supplier (A–Z), newest month first
  const rows = supFirst
    ? [...bills].sort((a, b) => a.supplier.localeCompare(b.supplier) || billSupplierKey(a).localeCompare(billSupplierKey(b)) || b.bill_date.localeCompare(a.bill_date))
    : clubbed
    ? [...bills].sort((a, b) => b.bill_date.slice(0, 7).localeCompare(a.bill_date.slice(0, 7)) || a.supplier.localeCompare(b.supplier) || b.bill_date.localeCompare(a.bill_date))
    : bills;
  const supKeys = supFirst ? Object.keys(supTotals) : [];
  const allOpen = supKeys.length > 0 && supKeys.every((k) => openSup.has(k));
  const unpaidTotal = bills.reduce((t, b) => t + Math.max(0, b.remaining - notesLeft(b)), 0);
  const billTotal = bills.reduce((t, b) => t + b.total, 0);

  // the filters that are on, as chips (dates have their own button)
  const chips = [
    f.supplier && ["supplier", f.supplier],
    f.due && ["due", DUE_OPTS.find(([k]) => k === f.due)?.[1]],
    (f.min || f.max) && ["amount", `₹${f.min || "0"} – ${f.max ? "₹" + f.max : "any"}`, () => setF((x) => ({ ...x, min: "", max: "" }))],
    f.bank && ["bank", f.bank],
  ].filter(Boolean);
  const moreOn = chips.length;

  const head = (key, label, right) => (
    <th className={`${thCls} ${right ? "text-right" : "text-left"}`}>
      <button
        type="button"
        onClick={() => setSort((x) => (x.key === key ? (x.dir === 1 ? { key, dir: -1 } : { key: "", dir: 1 }) : { key, dir: 1 }))}
        className={`inline-flex items-center gap-1 uppercase hover:text-gray-900 ${sort.key === key ? "text-gray-900" : ""}`}
      >
        {label}
        {sort.key === key ? (sort.dir === 1 ? <ArrowUp className="size-3.5" /> : <ArrowDown className="size-3.5" />) : <ArrowUpDown className="size-3.5 opacity-40" />}
      </button>
    </th>
  );

  const makeCheque = async (b) => {
    if (making) return;
    if (!counter?.next_no) {
      openCounter({ bank: counter?.bank || "", next_no: "" });
      return say("Set the next cheque number first", true);
    }
    setMaking(b.invoice_key);
    try {
      const r = await apiFetch("/admin/cheques/bills/cheque", { method: "POST", body: JSON.stringify({ invoice_key: b.invoice_key }) });
      setCounter((c) => ({ ...c, next_no: r.next_no }));
      const skip = r.skipped?.length ? ` — skipped ${r.skipped.length > 3 ? `${r.skipped.length} numbers` : r.skipped.join(", ")}, already used` : "";
      const dated = r.date && r.date > today() ? `, dated ${fmtDate(r.date)} (the bill's due date)` : r.date ? ", dated today (the bill is due)" : "";
      say(`Cheque ${r.cheque_no}${r.bank ? ` (${r.bank})` : ""} ${r.numbered ? "given to the queued cheque" : "queued for printing"} for ${r.payee} · ${inr(r.amount)}${dated}${skip}`);
      changed();
    } catch (e) {
      say(e.message || "Could not make the cheque", true);
      // a counter problem: open the counter, filled with the next free number
      if (/cheque number/i.test(e.message || "")) {
        try {
          const c = await apiFetch("/admin/cheques/bills/settings");
          setCounter(c);
          openCounter({ bank: c.bank || "", next_no: c.next_free || "" });
        } catch {}
      }
    } finally {
      setMaking("");
    }
  };

  return (
    <>
      <div className="px-4 py-3 border-b border-gray-100 flex flex-wrap items-center gap-2.5">
        <Segmented size="sm" value={show} onChange={setShow} options={[["unpaid", "To pay"], ["paid", "Paid"], ["", "All"]]} />
        {byMonth && (
          <Segmented size="sm" value={group} onChange={setGroup}
            options={[["month", "Month › supplier", null, CalendarRange], ["supplier", "Supplier › month", null, Factory], ["plain", "Bills only", null, Receipt]]} />
        )}
        {supFirst && supKeys.length > 0 && (
          <button type="button" onClick={() => setOpenSup(allOpen ? new Set() : new Set(supKeys))}
            className="h-8 inline-flex items-center gap-1.5 px-2.5 rounded-lg text-[13px] font-medium text-gray-600 hover:bg-gray-100 hover:text-gray-900">
            {allOpen ? <ChevronsDownUp className="size-4" /> : <ChevronsUpDown className="size-4" />}
            {allOpen ? "Fold all" : "Open all"}
          </button>
        )}
        <DateRangeButton label="Bill date" from={f.from} to={f.to} onChange={(a, b) => setF((x) => ({ ...x, from: a, to: b }))} />
        <Popover
          width="w-80"
          button={({ toggle, open }) => (
            <button type="button" onClick={toggle}
              className={`h-10 inline-flex items-center gap-2 px-3 rounded-lg border text-[14px] ${moreOn ? "border-indigo-300 bg-indigo-50 text-indigo-800" : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50"} ${open ? "ring-4 ring-indigo-100" : ""}`}>
              <SlidersHorizontal className="size-4" /> Filters
              {moreOn > 0 && <span className="size-5 rounded-full bg-indigo-600 text-white text-[11px] font-semibold flex items-center justify-center">{moreOn}</span>}
            </button>
          )}
        >
          <div className="space-y-3">
            <FilterRow label="Supplier">
              <select value={f.supplier} onChange={(e) => put("supplier", e.target.value)} className={inputCls}>
                <option value="">All suppliers</option>
                {suppliers.map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </FilterRow>
            <FilterRow label="Due">
              <select value={f.due} onChange={(e) => put("due", e.target.value)} className={inputCls}>
                <option value="">Any time</option>
                {DUE_OPTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </FilterRow>
            <FilterRow label="Bill amount (₹)">
              <div className="flex items-center gap-2">
                <input value={f.min} onChange={(e) => put("min", e.target.value)} placeholder="Min" inputMode="decimal" className={inputCls} />
                <span className="text-gray-400">–</span>
                <input value={f.max} onChange={(e) => put("max", e.target.value)} placeholder="Max" inputMode="decimal" className={inputCls} />
              </div>
            </FilterRow>
            {bankNames.length > 0 && (
              <FilterRow label="Bank">
                <select value={f.bank} onChange={(e) => put("bank", e.target.value)} className={inputCls}>
                  <option value="">Any bank</option>
                  {bankNames.map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </FilterRow>
            )}
          </div>
        </Popover>
        {chips.map(([k, l, clear]) => (
          <Chip key={k} onRemove={clear || (() => put(k, ""))}>{l}</Chip>
        ))}
        {(moreOn > 0 || f.pay || f.from || f.to || sort.key) && (
          <button type="button" onClick={() => { setF(NO_FILTERS); setSort({ key: "", dir: 1 }); }} className="text-[13px] text-gray-500 hover:text-gray-900 inline-flex items-center gap-1">
            <X className="size-3.5" /> Reset
          </button>
        )}
        {data && (
          <div className="ml-auto text-[13px] text-gray-500 tabular-nums">
            {bills.length}{bills.length !== all.length ? ` of ${all.length}` : ""} bills · <Money v={billTotal} />
            {unpaidTotal > 0.5 && <> · to pay <Money v={unpaidTotal} strong className="text-gray-900" /></>}
          </div>
        )}
      </div>

      {/* filter by where each bill stands: the same colours as the rows */}
      <div className="px-4 py-2.5 border-b border-gray-100 flex flex-wrap items-center gap-1.5">
        <button type="button" onClick={() => pickPay("")}
          className={`h-8 inline-flex items-center gap-1.5 px-3 rounded-full text-[13px] font-medium border transition-colors ${!f.pay ? "bg-navy-900 text-white border-navy-900" : "bg-white border-gray-200 text-gray-600 hover:border-gray-400"}`}>
          All statuses
        </button>
        {PAY_FILTERS.map((k) => {
          const S = PAY_STATES[k], on = f.pay === k, n = payCounts[k] || 0;
          return (
            <button key={k} type="button" onClick={() => pickPay(k)}
              title={show && !(show === "unpaid" ? IN_UNPAID : IN_PAID).includes(k) ? "Switches the list to All bills" : undefined}
              className={`h-8 inline-flex items-center gap-1.5 px-3 rounded-full text-[13px] font-medium ring-1 ring-inset transition-all ${on ? `${S.cls} ring-2` : "bg-white text-gray-600 ring-gray-200 hover:ring-gray-400"}`}>
              <S.icon className="size-3.5" /> {S.label}
              <span className={`tabular-nums ${on ? "opacity-70" : "text-gray-400"}`}>{n}</span>
            </button>
          );
        })}
      </div>

      {!data ? (
        <div className="p-10"><Loader /></div>
      ) : bills.length === 0 ? (
        <Empty icon={Receipt} title={q || moreOn || f.from || f.to ? "No bills match" : show === "unpaid" ? "Nothing left to pay" : "No bills"}>
          {q || moreOn ? "Try clearing a filter or the search." : null}
        </Empty>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-gray-50/80 border-b border-gray-100">
              <tr>
                {head("date", "Bill date")}
                {head("supplier", "Supplier")}
                {head("billno", "Bill no.")}
                {head("amount", "Amount", true)}
                {head("due", "Due")}
                <th className={`${thCls} text-left`}>Payment</th>
                {head("cheque", "Paid by")}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {rows.map((b, i) => {
                const open = b.remaining > 0.5;
                const ym = b.bill_date.slice(0, 7);
                const sk = billSupplierKey(b);
                const gk = ym + "|" + sk;
                const prev = rows[i - 1];
                const newSup = supFirst && sk !== billSupplierKey(prev);
                const supOpen = !supFirst || openSup.has(sk);
                // supplier › month: a month line under the supplier
                const newSubMonth = supFirst && supOpen && (newSup || ym !== prev?.bill_date.slice(0, 7));
                const mt = byMonth && !supFirst && ym !== prev?.bill_date.slice(0, 7) ? monthTotals[ym] : null;
                const newGroup = clubbed && !supFirst && (mt || sk !== billSupplierKey(prev));
                const isFolded = (clubbed && folded[gk]) || !supOpen;
                const notes = (b.debit_notes || []).filter((n) => n.status !== "cancelled");
                // from Marg: remaining is the bill's share of Marg's balance less what
                // Marg doesn't have yet (debit notes made here, our cheques); else our links
                const mb = b.marg_based;
                const dnLeft = mb ? b.pending_notes : notesLeft(b);
                const chequeAmt = mb ? b.remaining : Math.max(0, b.remaining - dnLeft);
                const covered = mb ? b.owed > 0.5 && b.remaining <= 0.5 && b.pending_notes > 0.5 : open && dnLeft > 0.5 && chequeAmt <= 0.5;
                const st = billState(b, billPayState);
                return (
                  <Fragment key={b.invoice_key}>
                  {mt && (
                    <tr className="bg-navy-50/70">
                      <td colSpan={7} className="px-4 py-2.5">
                        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                          <span className="text-[14px] font-semibold text-navy-900">
                            {new Date(ym + "-01T00:00:00").toLocaleDateString("en-IN", { month: "long", year: "numeric" })}
                          </span>
                          <span className="text-[13px] text-gray-600 tabular-nums">
                            {mt.n} bill{mt.n === 1 ? "" : "s"}{clubbed ? ` · ${mt.suppliers.size} supplier${mt.suppliers.size === 1 ? "" : "s"}` : ""} · <Money v={mt.total} className="text-red-600 font-medium" />
                          </span>
                          <NotesSales g={mt} />
                        </div>
                      </td>
                    </tr>
                  )}
                  {newSup && (
                    <SupplierGroupRow onDetails={() => onSupplier(sk)}
                      name={b.supplier} g={supTotals[sk]} check={checks ? checks[sk] || null : undefined} big
                      folded={!supOpen} onToggle={() => setOpenSup((x) => { const n = new Set(x); n.has(sk) ? n.delete(sk) : n.add(sk); return n; })}
                    />
                  )}
                  {newSubMonth && (
                    <MonthSubRow ym={ym} g={groupTotals[gk]} folded={!!folded[gk]} onToggle={() => setFolded((x) => ({ ...x, [gk]: !x[gk] }))} />
                  )}
                  {newGroup && (
                    <SupplierGroupRow onDetails={() => onSupplier(sk)}
                      name={b.supplier} g={groupTotals[gk]} check={checks ? checks[sk] || null : undefined}
                      folded={isFolded} onToggle={() => setFolded((x) => ({ ...x, [gk]: !x[gk] }))}
                    />
                  )}
                  {!isFolded && (
                  <tr className={covered ? "bg-emerald-50/60" : PAY_STATES[st].row}>
                    <td className="px-4 py-3 whitespace-nowrap text-gray-600 tabular-nums" title={fmtDateLong(b.bill_date)}>{fmtDate(b.bill_date)}</td>
                    <td className={`px-4 py-3 ${clubbed ? "pl-8 text-[13px]" : ""}`}>
                      <button type="button" onClick={() => onSupplier(sk)} title="Open this supplier's details"
                        className={`text-left hover:text-indigo-700 hover:underline underline-offset-2 ${clubbed ? "text-gray-500" : "text-gray-900 font-medium"}`}>
                        {b.supplier}
                      </button>
                    </td>
                    <td className="px-4 py-3 text-gray-700 tabular-nums max-w-56" title={b.marg_no ? `Marg ${b.marg_no}` : ""}>
                      <span className="whitespace-nowrap">{b.supplier_bill_no || b.marg_no || "—"}</span>
                      {b.remarks?.length > 0 && (
                        <span className="mt-0.5 flex items-center gap-1 text-[12px] text-amber-800" title={b.remarks.map((r) => `${r.by}: ${r.note}`).join("\n")}>
                          <MessageSquare className="size-3 shrink-0" /><span className="truncate">{b.remarks[b.remarks.length - 1].note}</span>
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Money v={b.total} className={(mb ? b.owed < b.total - 0.5 || dnLeft > 0.5 || b.pending_cheques > 0.5 : dnLeft > 0.5 && open) ? "text-gray-500" : "text-gray-900"} />
                      {mb ? (
                        <>
                          {b.owed > 0.5 && b.owed < b.total - 0.5 && <div className="text-[12px] text-amber-700 tabular-nums" title="Marg's balance leaves this much on the bill">{inr(b.owed)} still owed</div>}
                          {(dnLeft > 0.5 || b.pending_cheques > 0.5) && (
                            <div className="mt-1 pt-1 border-t border-dashed border-emerald-300 text-[13px] tabular-nums">
                              {dnLeft > 0.5 && <div className="text-emerald-700 font-medium">− {inr(dnLeft)} <span className="font-normal">debit note</span></div>}
                              {b.pending_cheques > 0.5 && <div className="text-indigo-700 font-medium" title="Our cheque Marg doesn't show yet">− {inr(b.pending_cheques)} <span className="font-normal">our cheque</span></div>}
                              <div className="text-gray-900 font-semibold">= {inr(chequeAmt)} <span className="font-normal text-gray-500">to pay</span></div>
                            </div>
                          )}
                        </>
                      ) : (
                        <>
                          {b.used > 0.5 && open && <div className="text-[12px] text-amber-700 tabular-nums">{inr(b.remaining)} left</div>}
                          {open && dnLeft > 0.5 && (
                            <div className="mt-1 pt-1 border-t border-dashed border-emerald-300 text-[13px] tabular-nums">
                              <div className="text-emerald-700 font-medium">− {inr(dnLeft)} <span className="font-normal">debit note</span></div>
                              <div className="text-gray-900 font-semibold">= {inr(chequeAmt)} <span className="font-normal text-gray-500">cheque</span></div>
                            </div>
                          )}
                        </>
                      )}
                    </td>
                    <td className="px-4 py-3">{open ? <DueText due={b.due_on} now={now} /> : <span className="text-gray-300">—</span>}</td>
                    <td className="px-4 py-3">
                      {covered ? (
                        <span className="inline-flex items-center gap-1 h-6 px-2 rounded-full bg-emerald-100 text-emerald-800 ring-1 ring-inset ring-emerald-300 text-[12px] font-semibold whitespace-nowrap">
                          <FileMinus className="size-3.5" /> Covered by debit note
                        </span>
                      ) : (
                        <PayStateBadge state={st} />
                      )}
                      {notes.map((n) => (
                        <div key={n.id} title={`${n.reason} · by ${n.by || "—"} · ${fmtDate(n.note_date)}${n.used > 0.5 ? " · taken off the cheque" : ""}`}
                          className="mt-1.5 rounded-lg bg-emerald-50 ring-1 ring-inset ring-emerald-200 px-2 py-1 text-[12px] leading-tight max-w-56">
                          <div className="flex items-center gap-1 font-semibold text-emerald-800 tabular-nums"><FileMinus className="size-3.5 shrink-0" /> Debit note −{inr(n.amount)}</div>
                          <div className="text-emerald-900/80 truncate">{n.reason}</div>
                          <div className={n.status === "in_marg" ? "text-emerald-700" : "text-amber-700"}>{n.status === "in_marg" ? `In Marg${n.marg_no ? ` · ${n.marg_no}` : ""}` : "Not in Marg yet"}</div>
                        </div>
                      ))}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex flex-col items-start gap-1.5">
                        {b.payments.map((x) => (
                          <button key={x.id} type="button" onClick={() => onOpen(x.id)} className="group inline-flex items-center gap-2 text-left">
                            <StatusBadge s={x.status} method={x.method} size="sm" />
                            <span className="font-medium text-gray-900 group-hover:underline tabular-nums">
                              {x.method === "cheque" ? (x.cheque_no ? `#${x.cheque_no}` : "No number yet") : x.date ? fmtDate(x.date) : METHODS[x.method] || x.method}
                            </span>
                            {x.bank && <span className="text-[12px] text-gray-500">{x.bank}</span>}
                          </button>
                        ))}
                        <div className="flex items-center gap-0.5">
                          {canEdit && open && !covered && <DebitNoteButton b={b} say={say} onDone={changed} />}
                          <RemarksButton b={b} say={say} onChanged={changed} readOnly={!canEdit} />
                        </div>
                        {covered && b.payments.length === 0 && <span className="text-[12px] text-emerald-700">No cheque needed</span>}
                        {canEdit && ((open && !covered) || b.payments.some((x) => x.status === "queued" && !x.cheque_no)) && (
                          <div className="flex items-center gap-1">
                            <Btn
                              size="sm" icon={Plus} busy={making === b.invoice_key} disabled={!!making && making !== b.invoice_key}
                              onClick={() => makeCheque(b)}
                              title={counter?.next_no ? `Make cheque #${counter.next_no}${counter.bank ? ` (${counter.bank})` : ""} for ${inr(chequeAmt)}, dated ${b.due_on && b.due_on > now ? fmtDate(b.due_on) + " (due date)" : "today"}, and queue it for printing` : "Set the next cheque number first"}
                            >
                              {open ? "Cheque" : "Give it a number"}
                            </Btn>
                            {open && <PaidBy b={b} say={say} changed={changed} />}
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                  )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function FilterRow({ label, children }) {
  return (
    <div>
      <div className="text-[12px] font-medium text-gray-500 mb-1">{label}</div>
      {children}
    </div>
  );
}

// ---- by supplier ----------------------------------------------------------------------

// With the register's date range: each supplier keeps only the bills and
// notes dated in it, with its totals worked out again from those.
function inRange(dues, range) {
  if (!range.on) return dues;
  const now = today();
  return dues
    .map((s) => {
      const invoices = s.invoices.filter((b) => range.has(b.bill_date));
      const notes = s.notes.filter((b) => range.has(b.bill_date));
      const outstanding = invoices.reduce((t, b) => t + b.remaining, 0);
      const credits = notes.reduce((t, b) => t + Math.abs(b.remaining), 0);
      const open = invoices.filter((b) => b.remaining > 0.5 && b.due_on);
      return {
        ...s, invoices, notes, outstanding, credits, balance: outstanding - credits,
        overdue: open.filter((b) => b.due_on < now).reduce((t, b) => t + b.remaining, 0),
        next_due: open.map((b) => b.due_on).sort()[0] || null,
      };
    })
    .filter((s) => s.invoices.length || s.notes.length);
}

function SupplierView({ q, older, onFrom, counter, openCounter, say, changed, refresh, onRecord, onOpenAccount, onSupplier }) {
  const router = useRouter();
  const range = useChequeRange();
  const canEdit = useChequeEdit();
  const [data, setData] = useState(null);
  // ticked invoices and notes, across any number of suppliers (invoice keys are unique)
  const [picked, setPicked] = useState({});
  const [opened, setOpened] = useState({}); // suppliers opened (each starts closed: a summary row)
  const [ask, setAsk] = useState(null); // a schedule cheque waiting for OK: { s, sel, upto }
  const [queueing, setQueueing] = useState(false);

  useEffect(() => {
    let off = false;
    (async () => {
      const qs = new URLSearchParams();
      if (older) qs.set("older", "1");
      if (q.trim()) qs.set("search", q.trim());
      try {
        const [d, qu] = await Promise.all([apiFetch(`/admin/cheques/dues?${qs}`), apiFetch("/admin/cheques/queue")]);
        if (off) return;
        setData({ ...d, queue: qu.queue || [] });
        onFrom(d.from);
      } catch (e) {
        if (!off) say(e.message || "Could not load", true);
      }
    })();
    return () => {
      off = true;
    };
  }, [older, q, say, refresh, onFrom]);

  const dues = useMemo(() => inRange(data?.dues || [], range), [data, range.from, range.to]); // eslint-disable-line react-hooks/exhaustive-deps
  const keyOf = (s) => s.manufacturer_id || "party:" + s.name;
  const now = today();
  const toggle = (invs, on) =>
    setPicked((p) => {
      const n = { ...p };
      for (const v of invs) n[v.invoice_key] = on;
      return n;
    });
  // each supplier with something ticked: one cheque each
  const groups = dues
    .map((s) => {
      const vs = [...s.invoices, ...s.notes].filter((v) => picked[v.invoice_key]);
      return { s, sel: vs, total: vs.reduce((t, v) => t + (isNote(v) ? -1 : 1) * outstanding(v), 0) };
    })
    .filter((g) => g.sel.length);
  // Write now / Record as paid work on one supplier at a time
  const one = groups.length === 1 ? groups[0] : null;
  const pickedCount = groups.reduce((n, g) => n + g.sel.length, 0);
  const pickedTotal = groups.reduce((t, g) => t + Math.max(0, g.total), 0);

  const draft = () => ({ invoices: one.sel, payee: one.s.name, manufacturer_id: one.s.manufacturer_id || null, amount: Math.max(0, one.total).toFixed(2) });
  const writeCheque = () => {
    try {
      sessionStorage.setItem(PAY_KEY, JSON.stringify(draft()));
    } catch {}
    router.push("/panel/cheques?tab=write");
  };

  // One cheque per supplier into the cheque queue, on the server: each is
  // recorded in the register straight away as Queued, numbered from the
  // cheque book, with the bills it pays, so those bills leave this list and can't go on a
  // second cheque. The Print queue tab prints it.
  const addToQueue = async (list = groups) => {
    if (queueing) return;
    setQueueing(true);
    const skipped = [];
    const added = [];
    for (const g of list) {
      const links = g.sel.map((v) => ({ invoice_key: v.invoice_key, amount: (isNote(v) ? -1 : 1) * Math.round(outstanding(v) * 100) / 100 }));
      const total = Math.round(links.reduce((t, l) => t + l.amount, 0) * 100) / 100;
      if (!g.sel.some((v) => !isNote(v)) || total <= 0) {
        skipped.push(`${g.s.name} (the debit notes cover it)`);
        continue;
      }
      try {
        const p = await apiFetch("/admin/cheques/register", {
          method: "POST",
          body: JSON.stringify({
            method: "cheque", status: "queued", payment_date: today(), payee: g.s.name,
            manufacturer_id: g.s.manufacturer_id || null, other_payee: !g.s.manufacturer_id, amount: total, ac_payee: true,
            invoices: links,
          }),
        });
        added.push(`#${p.cheque_no} ${g.s.name} ${inr(total)}`);
      } catch (e) {
        skipped.push(`${g.s.name} (${e.message || "error"})`);
        // no cheque book number to give: open the cheque book, and stop
        if (/cheque number/i.test(e.message || "")) {
          openCounter({ bank: counter?.bank || "", next_no: counter?.next_free || "" });
          break;
        }
      }
    }
    setQueueing(false);
    setPicked({});
    setAsk(null);
    if (added.length) changed();
    if (skipped.length) say(`${added.length ? `Queued ${added.join(", ")}. ` : ""}Not queued: ${skipped.join(", ")}`, true);
    else say(`Cheque${added.length > 1 ? "s" : ""} for ${added.join(", ")} added to the print queue`, false, { label: "Open queue", run: () => router.push("/panel/cheques?tab=queue") });
  };

  if (!data) return <div className="p-10"><Loader /></div>;
  const allOpen = dues.length > 0 && dues.every((s) => opened[keyOf(s)]);

  return (
    <div className="pb-24">
      {(dues.length > 0 || data.queue.length > 0) && (
        <Schedule dues={dues} now={now} queue={data.queue} busy={queueing} onCheque={canEdit ? (s, sel, upto) => setAsk({ s, sel, upto }) : null} />
      )}

      {dues.length === 0 ? (
        <Empty icon={Factory} title={q ? "No supplier matches" : "Nothing to pay"}>
          {q ? "Try another name or bill number." : "Every Marg purchase bill from the settled-before date has a payment."}
        </Empty>
      ) : (
        <div className="px-4 pt-4 space-y-3">
          <div className="flex items-center gap-2 text-[13px] text-gray-500">
            <span className="font-medium text-gray-700">{dues.length} suppliers</span>
            <InfoTip>
              Marg purchase bills not yet fully paid, and debit notes not yet taken off a cheque. Due = bill date + the supplier&apos;s credit period.
              Tick bills (and notes) to make one cheque per supplier.
            </InfoTip>
            <button type="button" onClick={() => setOpened(allOpen ? {} : Object.fromEntries(dues.map((s) => [keyOf(s), true])))}
              className="ml-auto inline-flex items-center gap-1 hover:text-gray-900">
              {allOpen ? <><ChevronsDownUp className="size-4" /> Close all</> : <><ChevronsUpDown className="size-4" /> Open all</>}
            </button>
          </div>
          {dues.map((s) => {
            const k = keyOf(s);
            const rows = [...s.invoices, ...s.notes];
            const on = rows.filter((v) => picked[v.invoice_key]).length;
            const allOn = s.invoices.length > 0 && s.invoices.every((v) => picked[v.invoice_key]);
            const isClosed = !opened[k];
            const flip = () => setOpened((o) => ({ ...o, [k]: !o[k] }));
            return (
              <div key={k} className={`rounded-xl border transition-colors ${on ? "border-indigo-300 ring-1 ring-indigo-200" : "border-gray-200"}`}>
                {/* the summary row: a dropdown that opens the bills and the ledger check */}
                <div onClick={flip} title={isClosed ? "Show the bills and the check against Marg's ledger" : undefined}
                  className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 bg-gray-50/80 cursor-pointer hover:bg-gray-100/70 ${isClosed ? "rounded-xl" : "rounded-t-xl"}`}>
                  <input type="checkbox" checked={allOn} onChange={() => toggle(s.invoices, !allOn)} onClick={(e) => e.stopPropagation()} className="size-4 accent-indigo-600" aria-label={`Tick all of ${s.name}'s bills`} />
                  <button type="button" onClick={(e) => { e.stopPropagation(); flip(); }} aria-expanded={!isClosed} className="inline-flex items-center gap-1.5 text-left">
                    {isClosed ? <ChevronRight className="size-4 text-gray-400" /> : <ChevronDown className="size-4 text-gray-400" />}
                    <span className="text-[15px] font-semibold text-gray-900">{s.name}</span>
                  </button>
                  <span onClick={(e) => e.stopPropagation()}><InfoTip>
                    {s.manufacturer_code || "Not linked to a manufacturer"} · {" · "}{s.invoices.length} bill{s.invoices.length === 1 ? "" : "s"}{s.notes.length ? `, ${s.notes.length} debit note${s.notes.length > 1 ? "s" : ""}` : ""}
                  </InfoTip></span>
                  <span className="text-[12px] text-gray-500 tabular-nums">{s.invoices.length} bill{s.invoices.length === 1 ? "" : "s"}</span>
                  <span onClick={(e) => e.stopPropagation()} className="text-[12px]">
                    <CreditDays manufacturerId={s.manufacturer_id} name={s.name} days={s.credit_days} isDefault={s.credit_default} say={say} onSaved={changed} />
                  </span>
                  <button type="button" onClick={(e) => { e.stopPropagation(); onSupplier(supplierKey(s)); }} title="Details, debit notes and remarks"
                    className="inline-flex items-center gap-1 h-7 px-2 rounded-md text-[12px] font-medium text-gray-500 hover:text-indigo-700 hover:bg-indigo-50">
                    <PanelRightOpen className="size-3.5" /> Details
                  </button>
                  <span className="ml-auto flex items-center gap-3 text-[13px]">
                    {s.overdue > 0 && <span className="text-red-600 font-medium tabular-nums">{inr(s.overdue)} overdue</span>}
                    {s.credits > 0 && <span className="text-emerald-700 tabular-nums" title="Unused debit notes">−{inr(s.credits)} notes</span>}
                    <Money v={s.balance} strong className="text-[15px] text-gray-900" />
                  </span>
                </div>
                {!isClosed && <LedgerStrip k={supplierKey(s)} onOpenAccount={onOpenAccount} />}
                {!isClosed && (
                  <table className="w-full">
                    <thead>
                      <tr className="text-[12px] text-gray-500 border-b border-gray-100">
                        <th className="w-10"></th>
                        <th className="text-left font-medium px-2 py-2">Bill</th>
                        <th className="text-left font-medium px-2 py-2">Date</th>
                        <th className="text-right font-medium px-2 py-2">Unpaid</th>
                        <th className="text-left font-medium px-4 py-2">Due</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {rows.map((v) => {
                        const note = isNote(v);
                        const part = v.used > 0.005;
                        return (
                          <tr key={v.invoice_key} onClick={() => toggle([v], !picked[v.invoice_key])}
                            className={`cursor-pointer ${picked[v.invoice_key] ? "bg-indigo-50/60" : note ? "bg-emerald-50/40 hover:bg-emerald-50/70" : "hover:bg-gray-50"}`}>
                            <td className="px-3 py-2.5 text-center" onClick={(e) => e.stopPropagation()}>
                              <input type="checkbox" checked={!!picked[v.invoice_key]} onChange={(e) => toggle([v], e.target.checked)} className="size-4 accent-indigo-600" />
                            </td>
                            <td className="px-2 py-2.5" title={v.marg_no ? `Marg ${v.marg_no}` : ""}>
                              {note ? (
                                <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium"><FileMinus className="size-4" /> Debit note <span className="text-[12px] font-normal text-emerald-600/80">{v.source === "app" ? "made here · not in Marg yet" : v.marg_no}</span></span>
                              ) : (
                                <span className="text-gray-900 tabular-nums">{v.supplier_bill_no || v.marg_no || "—"}</span>
                              )}
                            </td>
                            <td className="px-2 py-2.5 whitespace-nowrap text-gray-600 tabular-nums" title={fmtDateLong(v.bill_date)}>{fmtDate(v.bill_date)}</td>
                            <td className="px-2 py-2.5 text-right">
                              <Money v={outstanding(v)} neg={note} className={`font-medium ${note ? "text-emerald-700" : "text-gray-900"}`} />
                              {part && <div className="text-[12px] text-gray-500 tabular-nums">of {inr(v.total)}</div>}
                            </td>
                            <td className="px-4 py-2.5">
                              {note ? <span className="text-[12px] text-emerald-700">comes off the cheque</span> : v.due_on ? <DueText due={v.due_on} now={now} /> : <span className="text-[12px] text-gray-400">no credit period</span>}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            );
          })}
        </div>
      )}

      {canEdit && groups.length > 0 && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 w-[min(94vw,760px)] flex flex-wrap items-center gap-2 bg-navy-900 text-white rounded-2xl shadow-2xl shadow-navy-950/30 pl-5 pr-2 py-2">
          <div className="text-[14px] mr-auto py-1">
            <span className="font-semibold">{one ? one.s.name : `${groups.length} suppliers`}</span>
            <span className="text-white/60"> · {pickedCount} ticked · </span>
            <span className="font-semibold tabular-nums">{inr(one ? Math.max(0, one.total) : pickedTotal)}</span>
            {!one && <span className="text-white/60"> in {groups.length} cheques</span>}
          </div>
          {one && (
            <>
              <button type="button" onClick={writeCheque} className="h-9 px-3 inline-flex items-center gap-1.5 rounded-lg text-[13px] font-medium hover:bg-white/10">
                <PenLine className="size-4" /> Write now
              </button>
              <button type="button" onClick={() => onRecord(draft())} className="h-9 px-3 inline-flex items-center gap-1.5 rounded-lg text-[13px] font-medium hover:bg-white/10" title="Already paid by NEFT, cash…, or a cheque written by hand">
                <Banknote className="size-4" /> Record as paid
              </button>
            </>
          )}
          <button type="button" onClick={() => addToQueue()} disabled={queueing}
            className="h-9 px-4 inline-flex items-center gap-1.5 rounded-lg bg-white text-gray-900 text-[13px] font-semibold hover:bg-gray-100 disabled:opacity-60">
            <Layers className="size-4" /> {queueing ? "Adding…" : `Add to print queue${groups.length > 1 ? ` (${groups.length})` : ""}`}
          </button>
          <button type="button" onClick={() => setPicked({})} className="size-9 inline-flex items-center justify-center rounded-lg text-white/60 hover:text-white hover:bg-white/10" aria-label="Clear ticks">
            <X className="size-4" />
          </button>
        </div>
      )}

      {ask && <ConfirmQueue ask={ask} counter={counter} busy={queueing} onCancel={() => setAsk(null)} onOk={() => addToQueue([{ s: ask.s, sel: ask.sel }])} />}
    </div>
  );
}

// Payment schedule: per supplier, how much falls due when, with column
// totals. Clicking an amount asks to queue one cheque for everything of that
// supplier due up to the end of that column (overdue included), less its
// unused debit notes.
function Schedule({ dues, now, queue, busy, onCheque }) {
  const [open, setOpen] = useState(true);
  const queuedFor = {};
  for (const x of queue) {
    const k = x.manufacturer_id || "party:" + x.payee;
    queuedFor[k] = (queuedFor[k] || 0) + x.amount;
  }
  const short = (ymd) => new Date(ymd + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  const cols = [
    { label: "Overdue", sub: `before ${short(now)}`, last: addDays(now, -1) },
    { label: "7 days", sub: `till ${short(addDays(now, 6))}`, last: addDays(now, 6) },
    { label: "8–15 days", sub: `till ${short(addDays(now, 14))}`, last: addDays(now, 14) },
    { label: "16–30 days", sub: `till ${short(addDays(now, 29))}`, last: addDays(now, 29) },
    { label: "31–60 days", sub: `till ${short(addDays(now, 59))}`, last: addDays(now, 59) },
    { label: "Later", sub: "", last: "9999-12-31" },
  ];
  const colOf = (v) => cols.findIndex((c) => (v.due_on || "9999-12-31") <= c.last);
  const rows = dues.map((s) => {
    const amt = cols.map(() => 0);
    for (const v of s.invoices) amt[colOf(v)] += outstanding(v);
    return { s, amt };
  });
  const colTotals = cols.map((_, i) => rows.reduce((t, r) => t + r.amt[i], 0));
  const credits = dues.reduce((t, s) => t + s.credits, 0);
  const balance = dues.reduce((t, s) => t + s.balance, 0);
  // bills due up to column i (all of them with i = null), plus the notes
  const pick = (s, i) => [...s.invoices.filter((v) => i === null || colOf(v) <= i), ...s.notes];
  const cell = (s, i, v) =>
    v > 0.5 && !onCheque ? (
      <span className={`tabular-nums ${i === 0 ? "text-red-600 font-medium" : "text-gray-900"}`}>{inr(v)}</span>
    ) : v > 0.5 ? (
      <button
        type="button"
        onClick={() => onCheque(s, pick(s, i), i === null ? "all bills" : i === 0 ? "overdue bills" : `bills due within ${cols[i].label}`)}
        disabled={busy}
        title="Make one cheque for everything due up to here"
        className={`group inline-flex items-center gap-1 rounded-md px-2 py-1 -my-1 tabular-nums transition-colors hover:bg-indigo-50 hover:text-indigo-700 ${i === 0 ? "text-red-600 font-medium" : "text-gray-900"}`}
      >
        <Layers className="size-3.5 opacity-0 group-hover:opacity-100 transition-opacity" />
        {inr(v)}
      </button>
    ) : (
      <span className="text-gray-300">—</span>
    );

  return (
    <div className="mx-4 mt-4 rounded-xl border border-gray-200 overflow-hidden">
      <button type="button" onClick={() => setOpen(!open)} className="w-full px-4 py-2.5 bg-gray-50/80 flex items-center gap-2 text-left">
        {open ? <ChevronDown className="size-4 text-gray-400" /> : <ChevronRight className="size-4 text-gray-400" />}
        <span className="text-[15px] font-semibold text-gray-900">Payment schedule</span>
        <span onClick={(e) => e.stopPropagation()}>
          <InfoTip>
            Unpaid bills by due date. Click an amount to make one cheque for everything due up to then (overdue included, less debit notes). It goes into the
            print queue and the register as Queued, and its bills leave this table.
          </InfoTip>
        </span>
        {!open && (
          <span className="ml-auto text-[13px] text-gray-500 tabular-nums">
            {colTotals[0] > 0.5 && <span className="text-red-600 font-medium">{inr(colTotals[0])} overdue · </span>}
            {inr(balance)} in all
          </span>
        )}
      </button>
      {open && (
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead className="border-y border-gray-100">
              <tr>
                <th className={`${thCls} text-left`}>Supplier</th>
                {cols.map((c, i) => (
                  <th key={c.label} className={`${thCls} text-right ${i === 0 ? "text-red-600" : ""}`}>
                    {c.label}
                    {c.sub && <span className="block font-normal normal-case tracking-normal text-[11px] text-gray-400">{c.sub}</span>}
                  </th>
                ))}
                <th className={`${thCls} text-right`}>Notes</th>
                <th className={`${thCls} text-right`}>Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {rows.map(({ s, amt }) => {
                const queued = queuedFor[s.manufacturer_id || "party:" + s.name];
                return (
                  <tr key={s.manufacturer_id || s.name} className="hover:bg-gray-50/60">
                    <td className="px-4 py-2 text-gray-900">
                      <span title={s.credit_days != null ? `${s.credit_days} days credit${s.credit_default ? " (default)" : ""}` : "No credit period"}>{s.name}</span>
                      {queued > 0 && (
                        <span className="ml-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[11px] font-medium tabular-nums" title="Already waiting in the print queue">
                          <Layers className="size-3" /> {inr(queued)}
                        </span>
                      )}
                    </td>
                    {amt.map((v, i) => (
                      <td key={i} className="px-2 py-2 text-right whitespace-nowrap">{cell(s, i, v)}</td>
                    ))}
                    <td className="px-2 py-2 text-right whitespace-nowrap text-emerald-700 tabular-nums">{s.credits > 0.5 ? `−${inr(s.credits)}` : ""}</td>
                    <td className="px-3 py-2 text-right whitespace-nowrap font-semibold">{cell(s, null, s.balance)}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="border-t-2 border-gray-200 bg-gray-50/80 font-semibold tabular-nums">
              <tr>
                <td className="px-4 py-2.5 text-gray-900">Total</td>
                {colTotals.map((v, i) => (
                  <td key={i} className={`px-4 py-2.5 text-right whitespace-nowrap ${i === 0 && v > 0.5 ? "text-red-600" : "text-gray-900"}`}>{v > 0.5 ? inr(v) : "—"}</td>
                ))}
                <td className="px-2 py-2.5 text-right whitespace-nowrap text-emerald-700">{credits > 0.5 ? `−${inr(credits)}` : ""}</td>
                <td className="px-3 py-2.5 text-right whitespace-nowrap text-gray-900">{inr(balance)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
}

// "Queue this cheque?" for a click in the schedule, with what it pays.
function ConfirmQueue({ ask, counter, busy, onCancel, onOk }) {
  const bills = ask.sel.filter((v) => !isNote(v));
  const notes = ask.sel.filter(isNote);
  const total = ask.sel.reduce((t, v) => t + (isNote(v) ? -1 : 1) * outstanding(v), 0);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-900/40 p-4" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl p-6">
        <div className="flex items-center gap-3 mb-4">
          <span className="size-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center"><Layers className="size-5" /></span>
          <div>
            <h3 className="text-[17px] font-semibold text-gray-900">Queue a cheque?</h3>
            <p className="text-[13px] text-gray-500">{ask.s.name} · {ask.upto}</p>
          </div>
        </div>
        <div className="rounded-xl bg-gray-50 border border-gray-100 divide-y divide-gray-100 text-[14px] mb-5">
          <div className="flex justify-between px-4 py-2.5"><span className="text-gray-600">{bills.length} bill{bills.length === 1 ? "" : "s"}</span><Money v={bills.reduce((t, v) => t + outstanding(v), 0)} /></div>
          {notes.length > 0 && (
            <div className="flex justify-between px-4 py-2.5 text-emerald-700"><span>{notes.length} debit note{notes.length > 1 ? "s" : ""}</span><Money v={notes.reduce((t, v) => t + outstanding(v), 0)} neg /></div>
          )}
          <div className="flex justify-between px-4 py-3 font-semibold text-gray-900"><span>Cheque</span><Money v={Math.max(0, total)} strong className="text-[16px]" /></div>
        </div>
        <p className="flex items-center gap-2 text-[13px] text-gray-600 -mt-2 mb-5">
          <Landmark className="size-4 text-gray-400" />
          {counter?.next_no ? (
            <span>Takes cheque <b className="font-semibold text-gray-900 tabular-nums">#{counter.next_free || counter.next_no}</b>{counter.bank ? ` from the ${counter.bank} cheque book` : ""}</span>
          ) : (
            <span className="text-amber-700">Set the cheque book&apos;s next number first (at the top of the page).</span>
          )}
        </p>
        <div className="flex justify-end gap-2">
          <Btn onClick={onCancel}>Cancel</Btn>
          <Btn variant="primary" icon={Layers} busy={busy} onClick={onOk} disabled={total <= 0 || !counter?.next_no}>Add to print queue</Btn>
        </div>
      </div>
    </div>
  );
}

// A bill paid another way than by cheque — cash, NEFT, RTGS, IMPS, UPI or
// other: recorded in the register as paid, against this bill.
const OTHER_METHODS = Object.entries(METHODS).filter(([k]) => k !== "cheque");

function PaidBy({ b, say, changed }) {
  const [method, setMethod] = useState("cash");
  const [date, setDate] = useState(today());
  const [amount, setAmount] = useState(Math.max(0, b.remaining).toFixed(2));
  const [note, setNote] = useState("");
  const [status, setStatus] = useState("cleared");
  const [busy, setBusy] = useState(false);

  const save = async (close) => {
    const amt = Number(amount);
    if (!(amt > 0)) return say("Enter the amount paid", true);
    setBusy(true);
    try {
      await apiFetch("/admin/cheques/register", {
        method: "POST",
        body: JSON.stringify({
          method, status, payment_date: date || null, payee: b.supplier,
          manufacturer_id: b.manufacturer_id || null, other_payee: !b.manufacturer_id, marg_party_code: b.party_code || null,
          amount: amt, invoices: [{ invoice_key: b.invoice_key, amount: Math.min(amt, Math.max(0, b.remaining)) }], remark: note,
        }),
      });
      say(`${b.supplier}: ${inr(amt)} by ${METHODS[method]} recorded${status === "made" ? " as initiated" : " as paid"}`);
      close();
      changed();
    } catch (e) {
      say(e.message || "Could not record the payment", true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Popover
      align="right" width="w-80"
      button={({ toggle }) => (
        <Btn size="sm" variant="ghost" icon={Banknote} onClick={toggle} title="Paid another way: cash, NEFT, UPI…">
          Paid by <ChevronDown className="size-3.5" />
        </Btn>
      )}
    >
      {({ close }) => (
        <div>
          <div className="text-[14px] font-semibold text-gray-900">Paid another way</div>
          <p className="text-[12px] text-gray-500 mb-3 truncate">{b.supplier} · bill {b.supplier_bill_no || b.marg_no}</p>
          <div className="text-[12px] font-medium text-gray-600 mb-1.5">How was it paid?</div>
          <div className="flex flex-wrap gap-1.5 mb-3">
            {OTHER_METHODS.map(([k, l]) => (
              <button key={k} type="button" onClick={() => setMethod(k)}
                className={`h-7 px-2.5 rounded-full text-[12px] font-medium border transition-colors ${method === k ? "bg-navy-900 text-white border-navy-900" : "bg-white text-gray-600 border-gray-200 hover:border-gray-400"}`}>
                {l}
              </button>
            ))}
          </div>
          <div className="text-[12px] font-medium text-gray-600 mb-1">Status</div>
          <select value={status} onChange={(e) => setStatus(e.target.value)} className={`${smallInputCls} w-full mb-3`}>
            <option value="cleared">Paid</option>
            <option value="made">Initiated, not confirmed yet</option>
          </select>
          <div className="text-[12px] font-medium text-gray-600 mb-1">Date</div>
          <DateField value={date} onChange={setDate} quick={[0, -1, -2, -7]} postDatedHint={false} />
          <div className="grid grid-cols-2 gap-2 mt-3">
            <div>
              <div className="text-[12px] font-medium text-gray-600 mb-1">Amount (₹)</div>
              <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" className={`${smallInputCls} w-full tabular-nums`} />
            </div>
            <div>
              <div className="text-[12px] font-medium text-gray-600 mb-1">Reference</div>
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="UTR, receipt…" className={`${smallInputCls} w-full`} />
            </div>
          </div>
          <div className="flex justify-end gap-2 mt-4">
            <Btn size="sm" onClick={close}>Cancel</Btn>
            <Btn size="sm" variant="primary" icon={Check} busy={busy} onClick={() => save(close)}>{status === "made" ? "Record" : "Mark paid"}</Btn>
          </div>
        </div>
      )}
    </Popover>
  );
}

// a supplier's key, as the accounts endpoint takes it
const supplierKey = (s) => (s.manufacturer_id ? "m:" + s.manufacturer_id : "p:" + ((s.invoices[0] || s.notes[0])?.party_code || ""));

// Inside an opened supplier: does their year add up in Marg? opening + bills
// − debit notes − payments − other entries against what Marg says we owe
// (the register's payments are left out for now), and the way to the details.
function LedgerStrip({ k, onOpenAccount }) {
  const [d, setD] = useState(null);
  const [failed, setFailed] = useState("");
  useEffect(() => {
    let off = false;
    apiFetch(`/admin/cheques/account?key=${encodeURIComponent(k)}`)
      .then((x) => !off && setD(x))
      .catch((e) => !off && setFailed(e.message || "Could not load the ledger"));
    return () => {
      off = true;
    };
  }, [k]);

  const box = "px-4 py-3 border-b border-gray-100 bg-white";
  if (failed) return <div className={`${box} text-[13px] text-gray-500 flex items-center gap-2`}><BookOpen className="size-4 text-gray-400" /> {failed}</div>;
  if (!d)
    return (
      <div className={`${box} flex items-center gap-6 animate-pulse`}>
        <div className="h-4 w-40 bg-gray-100 rounded" />
        <div className="h-4 w-56 bg-gray-100 rounded" />
        <div className="h-4 w-32 bg-gray-100 rounded" />
      </div>
    );
  if (d.marg_balance == null)
    return <div className={`${box} text-[13px] text-gray-500 flex items-center gap-2`}><BookOpen className="size-4 text-gray-400" /> No balance for them in Marg&apos;s ledger yet.</div>;

  // Marg's own figures adding up: opening + bills − notes − paid − other = should owe
  const off = d.diff != null && Math.abs(d.diff) >= 1;
  return (
    <div className={`${box} flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px]`}>
      <span className="inline-flex items-center gap-1.5 font-semibold text-gray-900">
        <BookOpen className="size-4 text-navy-700" /> Marg ledger
        <LedgerSource ledger={d.ledger} end={d.daybook_end} className="font-normal" />
      </span>
      {d.expected != null && (
        <span className="tabular-nums text-gray-600" title="Opening + bills − debit notes − payments − other entries, this year">
          {inr(d.opening)} + bills {inr(d.bills_total)}{d.notes > 0.5 ? ` − notes ${inr(d.notes)}` : ""} − paid {inr(d.marg_paid)}
          {Math.abs(d.marg_other) > 0.5 ? ` − other ${inr(d.marg_other)}` : ""} = <b className="text-gray-900">{inr(d.expected)}</b>
        </span>
      )}
      <span className="tabular-nums">
        <span className="text-gray-500">Marg says we owe </span><Money v={d.marg_balance} className="font-semibold text-gray-900" />
      </span>
      {d.diff == null ? null : !off ? (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200 font-medium">Matches</span>
      ) : (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200 font-medium tabular-nums">
          {inr(Math.abs(d.diff))} {d.diff > 0 ? "more" : "less"} than Marg&apos;s balance
        </span>
      )}
      <span className="ml-auto">
        <Btn size="sm" onClick={() => onOpenAccount(k)}>Details <ChevronRight className="size-4" /></Btn>
      </span>
    </div>
  );
}

// a bill's supplier key, as the accounts endpoint gives it
const billSupplierKey = (b) => (b ? (b.manufacturer_id ? "m:" + b.manufacturer_id : "p:" + (b.party_code || "")) : "");

// Beside the purchase bills (red): Marg's debit notes + our sales bills to the
// party that month, in green, each on hover;
// then, in blue, the net: purchase bills − (debit notes + sales bills).
function NotesSales({ g, small }) {
  const v = (g?.notes || 0) + (g?.sales || 0);
  const size = small ? "text-[12px]" : "text-[13px]";
  return (
    <>
      {v >= 0.5 && (
        <span title={`Debit notes ${inr(g.notes || 0)} + sales bills ${inr(g.sales || 0)}`} className={`${size} text-emerald-700 font-medium tabular-nums`}>
          debit notes + sales <Money v={v} />
        </span>
      )}
      <span title={`Purchase bills ${inr(g?.total || 0)} − debit notes and sales ${inr(v)}`} className={`${size} text-blue-700 font-semibold tabular-nums`}>
        net <Money v={(g?.total || 0) - v} />
      </span>
    </>
  );
}

// In By month, the row heading a supplier's bills that month: just the bill
// count and the bills' total (asked for, 5 Dec 2026), and Marg's balance.
// Folds its bills. big: the top line in supplier › month.
function SupplierGroupRow({ name, g, check, folded, onToggle, big, onDetails }) {
  return (
    <tr onClick={onToggle} className={`cursor-pointer border-t ${big ? "bg-navy-50/70 hover:bg-navy-50 border-navy-100" : "bg-gray-50/90 hover:bg-gray-100/80 border-gray-200"}`}>
      <td colSpan={7} className={`px-4 ${big ? "py-2.5" : "py-2"}`}>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          {folded ? <ChevronRight className="size-4 text-gray-400" /> : <ChevronDown className="size-4 text-gray-400" />}
          <span className={`font-semibold ${big ? "text-[15px] text-navy-900" : "text-[14px] text-gray-900"}`}>{name}</span>
          <span className="text-[13px] text-gray-500 tabular-nums">
            {g.n} bill{g.n === 1 ? "" : "s"} · <Money v={g.total} className="text-red-600 font-medium" />
          </span>
          <NotesSales g={g} />
          {onDetails && (
            <button type="button" onClick={(e) => { e.stopPropagation(); onDetails(); }} title="Details, debit notes and remarks"
              className="inline-flex items-center gap-1 h-6 px-1.5 rounded-md text-[12px] font-medium text-gray-500 hover:text-indigo-700 hover:bg-indigo-50">
              <PanelRightOpen className="size-3.5" /> Details
            </button>
          )}
          <span className="ml-auto inline-flex items-center gap-1.5 text-[12px] text-gray-500">
            Marg {check === undefined ? <span className="h-5 w-20 rounded-full bg-gray-200 animate-pulse" /> : check ? (
              <>
                {check.marg_balance != null && (
                  <span title="What Marg's live ledger says we owe them now" className="inline-flex items-center gap-1 text-[12px] text-gray-600 tabular-nums">
                    balance <Money v={Math.abs(check.marg_balance)} strong className={check.marg_balance < -0.5 ? "text-emerald-700" : "text-gray-900"} />
                    {check.marg_balance < -0.5 && <span className="text-emerald-700">advance</span>}
                  </span>
                )}
                <SumBadge a={check} />
              </>
            ) : <span className="text-gray-400">—</span>}
          </span>
        </div>
      </td>
    </tr>
  );
}

// In supplier › month, a month's line under its supplier: the month, its
// bills' count and total. Folds them.
function MonthSubRow({ ym, g, folded, onToggle }) {
  return (
    <tr onClick={onToggle} className="cursor-pointer bg-white hover:bg-gray-50 border-t border-gray-100">
      <td colSpan={7} className="pl-10 pr-4 py-1.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {folded ? <ChevronRight className="size-3.5 text-gray-400" /> : <ChevronDown className="size-3.5 text-gray-400" />}
          <span className="text-[13px] font-semibold text-gray-700">
            {new Date(ym + "-01T00:00:00").toLocaleDateString("en-IN", { month: "long", year: "numeric" })}
          </span>
          <span className="text-[12px] text-gray-500 tabular-nums">{g.n} bill{g.n === 1 ? "" : "s"} · <Money v={g.total} className="text-red-600 font-medium" /></span>
          <NotesSales g={g} small />
        </div>
      </td>
    </tr>
  );
}
