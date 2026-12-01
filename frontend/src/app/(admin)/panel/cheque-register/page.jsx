"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import Loader from "@/components/Loader";
import InvoicePicker, { OPEN_BATCH_KEY, PAY_KEY, inr, isNote, outstanding, toLinks } from "@/components/admin/cheques/InvoicePicker";
import ManufacturerPicker, { forgetManufacturers } from "@/components/admin/cheques/ManufacturerPicker";

// Cheque register (admin only): every payment to a supplier — cheques and
// transfers, often post-dated — the Marg purchase invoices each one pays
// (less any debit notes it takes off), where each cheque is (made, in the
// office, handed over, cleared), remarks against it, and the invoices still
// to be paid, due by the supplier's credit period.
// Backend: internal/cheques/register.go.

const STATUS = {
  queued: { label: "Queued", cls: "bg-violet-50 text-violet-700" },
  made: { label: "Made", cls: "bg-blue-50 text-blue-700" },
  in_office: { label: "In office", cls: "bg-amber-50 text-amber-800" },
  handed_over: { label: "Handed over", cls: "bg-violet-50 text-violet-700" },
  cleared: { label: "Cleared", cls: "bg-green-50 text-green-700" },
  cancelled: { label: "Cancelled", cls: "bg-gray-100 text-gray-500 line-through" },
};
const STATUS_KEYS = Object.keys(STATUS);
const METHODS = { cheque: "Cheque", neft: "NEFT", rtgs: "RTGS", imps: "IMPS", upi: "UPI", cash: "Cash", other: "Other" };
const BANKS = ["ICICI BANK", "HDFC", "Indian Bank"];


const inputCls = "w-full px-3 py-2 border border-gray-300 rounded-lg text-sm text-gray-900 bg-white focus:outline-none focus:ring-2 focus:ring-blue-100 focus:border-blue-500";
const btnCls = "px-3 py-1.5 border border-gray-300 rounded-lg text-sm text-gray-800 bg-white hover:bg-gray-50 disabled:opacity-50";
const primaryCls = "px-4 py-2 bg-gray-900 text-white rounded-lg text-sm font-medium hover:bg-gray-800 disabled:opacity-50";
const today = () => new Date().toLocaleDateString("en-CA");
const fmtDate = (s) => (s ? new Date(s + (s.length === 10 ? "T00:00:00" : "")).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—");
const fmtWhen = (s) => new Date(s).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

export default function ChequeRegisterPage() {
  const [tab, setTab] = useState("bills");
  const [toast, setToast] = useState(null);
  const [editing, setEditing] = useState(null); // { id } or { draft }
  const [refresh, setRefresh] = useState(0);
  const toastTimer = useRef(null);
  const say = useCallback((msg, err) => {
    setToast({ msg, err });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), err ? 8000 : 2600);
  }, []);
  const changed = () => setRefresh((n) => n + 1);
  const close = useCallback(() => setEditing(null), []);

  return (
    <>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-gray-800">Cheque Register</h2>
          <p className="text-xs text-gray-400 mt-0.5">Payments to suppliers, the purchase invoices they pay, and what is still to be paid.</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setEditing({ draft: {} })} className={primaryCls}>+ Record payment</button>
          <div className="inline-flex border border-gray-200 rounded-lg overflow-hidden bg-white">
            {[["bills", "Purchase bills"], ["payments", "Cheques & payments"], ["dues", "To be paid"], ["suppliers", "Manufacturers"]].map(([k, l]) => (
              <button key={k} onClick={() => setTab(k)} className={`px-4 py-2 text-sm ${tab === k ? "bg-gray-900 text-white font-medium" : "text-gray-600 hover:bg-gray-50"}`}>{l}</button>
            ))}
          </div>
        </div>
      </div>

      {tab === "bills" && <BillsTab refresh={refresh} say={say} changed={changed} onOpen={(id) => setEditing({ id })} />}
      {tab === "payments" && <PaymentsTab refresh={refresh} onOpen={(id) => setEditing({ id })} say={say} changed={changed} />}
      {tab === "dues" && <DuesTab refresh={refresh} say={say} changed={changed} onRecord={(draft) => setEditing({ draft })} />}
      {tab === "suppliers" && <SuppliersTab say={say} />}

      {editing && (
        <PaymentDrawer
          key={editing.id ?? "new"}
          id={editing.id}
          draft={editing.draft}
          say={say}
          onClose={close}
          onSaved={(p) => {
            changed();
            setEditing({ id: p.id });
          }}
        />
      )}

      {toast && (
        <div className={`fixed bottom-5 left-1/2 -translate-x-1/2 z-[60] px-4 py-2 rounded-lg text-sm text-white ${toast.err ? "bg-red-600" : "bg-gray-900"}`}>{toast.msg}</div>
      )}
    </>
  );
}

// ---- purchase bills: one cheque per bill -------------------------------------------

const cellIn = "px-2 py-1 border border-gray-300 rounded text-sm text-gray-900 bg-white";
const NO_FILTERS = { supplier: "", from: "", to: "", due: "", min: "", max: "", status: "", bank: "" };

const addDaysTo = (ymd, n) => {
  const d = new Date(ymd + "T00:00:00");
  d.setDate(d.getDate() + n);
  return d.toLocaleDateString("en-CA");
};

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
      if (["7", "15", "30"].includes(f.due) && !(b.due_on >= now && b.due_on < addDaysTo(now, Number(f.due)))) return false;
      if (f.due === "later" && !(b.due_on >= addDaysTo(now, 30))) return false;
    }
    if (f.status === "none" && b.payments.length) return false;
    if (f.status === "part" && !(b.payments.length && b.remaining > 0.5)) return false;
    if (f.status && !["none", "part"].includes(f.status) && !b.payments.some((x) => x.status === f.status)) return false;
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

function FilterBox({ label, children }) {
  return (
    <div>
      <div className="text-xs text-gray-400 mb-1">{label}</div>
      <div className="flex items-center gap-1.5">{children}</div>
    </div>
  );
}

// Every Marg purchase bill, one per row, with the cheque that pays it. A bill
// without one gets "+ Cheque": one click makes the cheque — to the bill's
// supplier, for what is left on it, dated today — with the next number from
// the counter at the top (bank + next cheque no., goes up by one each time,
// changeable when the cheque book changes or a leaf is spoilt).
function BillsTab({ refresh, say, changed, onOpen }) {
  const router = useRouter();
  const [data, setData] = useState(null);
  const [show, setShow] = useState("unpaid");
  const [older, setOlder] = useState(false);
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [counter, setCounter] = useState(null); // { bank, next_no }
  const [counterEdit, setCounterEdit] = useState(null); // { bank, next_no } while changing it
  const [making, setMaking] = useState(""); // invoice_key of the cheque being made
  const [queued, setQueued] = useState(null); // { n, total } waiting in the print queue
  const [sort, setSort] = useState({ key: "", dir: 1 }); // "" = the list's own order
  const [f, setF] = useState(NO_FILTERS);
  const setFilter = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));

  useEffect(() => {
    const t = setTimeout(() => setQ(search), 300);
    return () => clearTimeout(t);
  }, [search]);
  useEffect(() => {
    let off = false;
    (async () => {
      const qs = new URLSearchParams({ show });
      if (older) qs.set("older", "1");
      if (q.trim()) qs.set("search", q.trim());
      try {
        const d = await apiFetch(`/admin/cheques/bills?${qs}`);
        if (!off) setData(d);
      } catch (e) {
        if (!off) say(e.message || "Could not load bills", true);
      }
    })();
    return () => {
      off = true;
    };
  }, [show, older, q, say, refresh]);
  useEffect(() => {
    apiFetch("/admin/cheques/bills/settings")
      .then(setCounter)
      .catch((e) => say(e.message || "Could not load the cheque counter", true));
    apiFetch("/admin/cheques/queue")
      .then((r) => setQueued({ n: (r.queue || []).length, total: (r.queue || []).reduce((t, x) => t + x.amount, 0) }))
      .catch(() => {});
  }, [say, refresh]);

  const all = data?.bills || [];
  const now = today();
  const suppliers = [...new Set(all.map((b) => b.supplier))].sort((a, b) => a.localeCompare(b));
  const bankNames = [...new Set(all.flatMap((b) => b.payments.map((x) => x.bank)).filter(Boolean))].sort();
  const bills = sortBills(filterBills(all, f, now), sort);
  const unpaidTotal = bills.reduce((t, b) => t + Math.max(0, b.remaining), 0);
  const billTotal = bills.reduce((t, b) => t + b.total, 0);
  const filtered = Object.keys(NO_FILTERS).some((k) => f[k] !== NO_FILTERS[k]);
  const head = (key, label, right) => (
    <th className={`font-medium px-4 py-2 ${right ? "text-right" : "text-left"}`}>
      <button
        onClick={() => setSort((x) => (x.key === key ? (x.dir === 1 ? { key, dir: -1 } : { key: "", dir: 1 }) : { key, dir: 1 }))}
        className={`inline-flex items-center gap-1 hover:text-gray-900 ${sort.key === key ? "text-gray-900" : ""}`}
        title="Sort"
      >
        {label}
        <span className="text-[10px]">{sort.key === key ? (sort.dir === 1 ? "▲" : "▼") : "↕"}</span>
      </button>
    </th>
  );

  const makeCheque = async (b) => {
    if (making) return;
    if (!counter?.next_no) {
      setCounterEdit({ bank: counter?.bank || "", next_no: "" });
      return say("Set the next cheque number first", true);
    }
    setMaking(b.invoice_key);
    try {
      const r = await apiFetch("/admin/cheques/bills/cheque", { method: "POST", body: JSON.stringify({ invoice_key: b.invoice_key }) });
      setCounter((c) => ({ ...c, next_no: r.next_no }));
      const skip = r.skipped?.length ? ` — skipped ${r.skipped.length > 3 ? `${r.skipped.length} numbers` : r.skipped.join(", ")}, already used` : "";
      say(`Cheque ${r.cheque_no}${r.bank ? ` (${r.bank})` : ""} ${r.numbered ? "given to the queued cheque" : "queued for printing"} for ${r.payee} · ${inr(r.amount)}${skip}`);
      changed();
    } catch (e) {
      say(e.message || "Could not make the cheque", true);
      // a counter problem: open the counter, filled with the next free number
      if (/cheque number/i.test(e.message || "")) {
        try {
          const c = await apiFetch("/admin/cheques/bills/settings");
          setCounter(c);
          setCounterEdit({ bank: c.bank || "", next_no: c.next_free || "" });
        } catch {}
      }
    } finally {
      setMaking("");
    }
  };
  const saveCounter = async (v = counterEdit) => {
    try {
      const r = await apiFetch("/admin/cheques/bills/settings", { method: "PUT", body: JSON.stringify({ bank: v.bank, next_no: v.next_no }) });
      setCounter(r);
      setCounterEdit(null);
      say(`Next cheque: ${r.bank ? r.bank + " " : ""}${r.next_no}`);
    } catch (e) {
      say(e.message || "Could not save", true);
    }
  };

  return (
    <div className="bg-white rounded-xl border border-gray-200">
      <div className="p-4 border-b border-gray-100 flex flex-wrap items-center gap-3">
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search supplier, bill no., cheque no." className={`${inputCls} max-w-sm`} />
        <div className="inline-flex border border-gray-200 rounded-lg overflow-hidden">
          {[["unpaid", "No cheque yet"], ["paid", "Paid"], ["", "All"]].map(([k, l]) => (
            <button key={k} onClick={() => setShow(k)} className={`px-3 py-1.5 text-sm ${show === k ? "bg-gray-900 text-white" : "text-gray-600 hover:bg-gray-50"}`}>{l}</button>
          ))}
        </div>
        <label className="text-sm text-gray-600 flex items-center gap-1.5 cursor-pointer select-none">
          <input type="checkbox" checked={older} onChange={(e) => setOlder(e.target.checked)} /> bills before {fmtDate(data?.from)}
        </label>
        <div className="flex items-center gap-2 text-sm text-gray-600 bg-gray-50 border border-gray-200 rounded-lg px-3 py-1.5">
          {counterEdit ? (
            <>
              <input value={counterEdit.bank} onChange={(e) => setCounterEdit({ ...counterEdit, bank: e.target.value })} placeholder="Bank" className={`${cellIn} w-28`} />
              <input
                autoFocus value={counterEdit.next_no} onChange={(e) => setCounterEdit({ ...counterEdit, next_no: e.target.value })}
                onKeyDown={(e) => e.key === "Enter" && saveCounter()} placeholder="Next cheque no." inputMode="numeric" className={`${cellIn} w-28`}
              />
              <button onClick={() => saveCounter()} className="px-2.5 py-1 bg-gray-900 text-white rounded text-xs font-medium">Save</button>
              <button onClick={() => setCounterEdit(null)} className="text-xs text-gray-400">Cancel</button>
            </>
          ) : (
            <>
              Next cheque:
              <b className="text-gray-900">{counter ? `${counter.bank ? counter.bank + " " : ""}${counter.next_no || "not set"}` : "…"}</b>
              <button onClick={() => setCounterEdit({ bank: counter?.bank || "", next_no: counter?.next_no || "" })} className="text-xs text-blue-600 hover:underline">Change</button>
              {counter?.used_by && (
                <span className="flex items-center gap-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1">
                  <span>
                    {counter.next_no} is already used —{" "}
                    <button onClick={() => onOpen(counter.used_by.id)} className="underline">
                      {counter.used_by.payee}{counter.used_by.date ? `, ${fmtDate(counter.used_by.date)}` : ""}
                    </button>
                  </span>
                  {counter.next_free ? (
                    <button onClick={() => saveCounter({ bank: counter.bank, next_no: counter.next_free })} className="px-2 py-0.5 bg-amber-600 text-white rounded font-medium">
                      Use {counter.next_free}
                    </button>
                  ) : (
                    <span>set the next leaf of your cheque book</span>
                  )}
                </span>
              )}
            </>
          )}
        </div>
        <button
          onClick={() => {
            try {
              sessionStorage.setItem(OPEN_BATCH_KEY, "1");
            } catch {}
            router.push("/panel/cheques");
          }}
          className="px-3 py-1.5 bg-gray-900 text-white rounded-lg text-sm font-medium hover:bg-gray-800 whitespace-nowrap"
        >
          Print queue{queued?.n ? ` (${queued.n} · ${inr(queued.total)})` : ""} →
        </button>
        {data && (
          <div className="ml-auto text-sm text-gray-600">
            {bills.length}{filtered ? ` of ${all.length}` : ""} bills · {inr(billTotal)}
            {unpaidTotal > 0.5 && <> · to pay <b className="text-gray-900">{inr(unpaidTotal)}</b></>}
          </div>
        )}
      </div>

      <div className="px-4 py-3 border-b border-gray-100 flex flex-wrap items-end gap-3 text-sm">
        <FilterBox label="Supplier">
          <select value={f.supplier} onChange={setFilter("supplier")} className={`${cellIn} max-w-56`}>
            <option value="">All suppliers</option>
            {suppliers.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </FilterBox>
        <FilterBox label="Bill date">
          <input type="date" value={f.from} onChange={setFilter("from")} className={cellIn} />
          <span className="text-gray-400">to</span>
          <input type="date" value={f.to} onChange={setFilter("to")} className={cellIn} />
        </FilterBox>
        <FilterBox label="Due">
          <select value={f.due} onChange={setFilter("due")} className={cellIn}>
            <option value="">Any time</option>
            <option value="overdue">Overdue</option>
            <option value="7">Due in the next 7 days</option>
            <option value="15">Due in the next 15 days</option>
            <option value="30">Due in the next 30 days</option>
            <option value="later">Due after 30 days</option>
          </select>
        </FilterBox>
        <FilterBox label="Amount ₹">
          <input value={f.min} onChange={setFilter("min")} placeholder="min" inputMode="decimal" className={`${cellIn} w-24`} />
          <span className="text-gray-400">to</span>
          <input value={f.max} onChange={setFilter("max")} placeholder="max" inputMode="decimal" className={`${cellIn} w-24`} />
        </FilterBox>
        <FilterBox label="Cheque">
          <select value={f.status} onChange={setFilter("status")} className={cellIn}>
            <option value="">Any</option>
            <option value="none">No cheque</option>
            <option value="part">Part paid</option>
            {STATUS_KEYS.filter((k) => k !== "cancelled").map((k) => <option key={k} value={k}>{STATUS[k].label}</option>)}
          </select>
        </FilterBox>
        {bankNames.length > 0 && (
          <FilterBox label="Bank">
            <select value={f.bank} onChange={setFilter("bank")} className={cellIn}>
              <option value="">Any bank</option>
              {bankNames.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </FilterBox>
        )}
        {(filtered || sort.key) && (
          <button onClick={() => { setF(NO_FILTERS); setSort({ key: "", dir: 1 }); }} className="text-sm text-blue-600 hover:underline pb-1.5">
            Clear filters &amp; sort
          </button>
        )}
      </div>

      {!data ? (
        <div className="p-8"><Loader /></div>
      ) : bills.length === 0 ? (
        <p className="p-8 text-center text-sm text-gray-400">No bills{q || filtered ? " match" : ""}.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-xs text-gray-500">
              <tr>
                {head("date", "Bill date")}
                {head("supplier", "Supplier")}
                {head("billno", "Bill no.")}
                {head("amount", "Amount", true)}
                {head("due", "Due")}
                {head("cheque", "Cheque")}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {bills.map((b) => {
                const open = b.remaining > 0.5;
                const late = open && b.due_on && b.due_on < now;
                return (
                  <tr key={b.invoice_key} className="align-top">
                    <td className="px-4 py-2.5 whitespace-nowrap text-gray-700">{fmtDate(b.bill_date)}</td>
                    <td className="px-4 py-2.5 text-gray-900">{b.supplier}</td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <div className="text-gray-900">{b.supplier_bill_no || "—"}</div>
                      <div className="text-xs text-gray-400">{b.marg_no}</div>
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap text-gray-900">
                      {inr(b.total)}
                      {b.used > 0.5 && open && <div className="text-xs text-amber-700">{inr(b.remaining)} left</div>}
                    </td>
                    <td className={`px-4 py-2.5 whitespace-nowrap ${late ? "text-red-600 font-medium" : "text-gray-700"}`}>
                      {open ? (b.due_on ? fmtDate(b.due_on) : "—") : <span className="text-gray-300">—</span>}
                      {late && <span className="block text-xs">overdue</span>}
                    </td>
                    <td className="px-4 py-2.5">
                      {b.payments.map((x) => (
                        <button key={x.id} onClick={() => onOpen(x.id)} className="flex items-center gap-2 mb-1 text-left hover:underline">
                          <span className="font-medium text-gray-900">
                            {x.method === "cheque" ? (x.cheque_no ? `Cheque ${x.cheque_no}` : "Cheque (not printed)") : METHODS[x.method] || x.method}
                          </span>
                          {x.bank && <span className="text-xs text-gray-400">{x.bank}</span>}
                          <span className={`text-xs px-1.5 py-0.5 rounded ${STATUS[x.status]?.cls || "bg-gray-100 text-gray-600"}`}>{STATUS[x.status]?.label || x.status}</span>
                        </button>
                      ))}
                      {(open || b.payments.some((x) => x.status === "queued" && !x.cheque_no)) && (
                        <button
                          onClick={() => makeCheque(b)} disabled={!!making}
                          title={counter?.next_no ? `Make cheque ${counter.next_no}${counter.bank ? ` (${counter.bank})` : ""} for ${inr(b.remaining)}` : "Set the next cheque number first"}
                          className="px-2.5 py-1 border border-gray-300 rounded text-xs text-gray-800 hover:bg-gray-50 disabled:opacity-50"
                        >
                          {making === b.invoice_key ? "Making…" : open ? "+ Cheque" : "Give it a number"}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ---- cheques & payments --------------------------------------------------------

function PaymentsTab({ refresh, onOpen, say, changed }) {
  const [status, setStatus] = useState("");
  const [method, setMethod] = useState("");
  const [linked, setLinked] = useState("");
  const [postDated, setPostDated] = useState(false);
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setQ(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);
  // a new filter starts again from page 1
  const filter = (setter) => (v) => {
    setter(v);
    setPage(1);
  };

  useEffect(() => {
    let off = false;
    (async () => {
      const qs = new URLSearchParams({ page: String(page) });
      if (status) qs.set("status", status);
      if (method) qs.set("method", method);
      if (linked) qs.set("linked", linked);
      if (postDated) qs.set("post_dated", "1");
      if (q.trim()) qs.set("search", q.trim());
      try {
        const d = await apiFetch(`/admin/cheques/register?${qs}`);
        if (!off) setData(d);
      } catch (e) {
        if (!off) say(e.message || "Could not load payments", true);
      }
    })();
    return () => {
      off = true;
    };
  }, [page, status, method, linked, postDated, q, say, refresh]);

  const setRowStatus = async (p, s) => {
    try {
      await apiFetch(`/admin/cheques/register/${p.id}/status`, { method: "POST", body: JSON.stringify({ status: s }) });
      say(`${p.cheque_no ? "Cheque " + p.cheque_no : "Payment"} · ${STATUS[s].label}`);
      changed();
    } catch (e) {
      say(e.message || "Could not change status", true);
    }
  };

  const counts = data?.counts || {};
  const all = STATUS_KEYS.reduce((s, k) => s + (counts[k] || 0), 0);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.page_size)) : 1;

  return (
    <div className="bg-white rounded-xl border border-gray-200">
      <div className="p-4 border-b border-gray-100 space-y-3">
        <div className="flex flex-wrap gap-1.5">
          {[["", "All", all], ...STATUS_KEYS.map((k) => [k, STATUS[k].label, counts[k] || 0])].map(([k, l, n]) => (
            <button key={k || "all"} onClick={() => filter(setStatus)(k)} className={`px-3 py-1 rounded-full text-xs border ${status === k ? "bg-gray-900 text-white border-gray-900" : "border-gray-200 text-gray-600 hover:bg-gray-50"}`}>
              {l} <span className={status === k ? "text-gray-300" : "text-gray-400"}>{n}</span>
            </button>
          ))}
          <button onClick={() => filter(setPostDated)(!postDated)} className={`ml-2 px-3 py-1 rounded-full text-xs border ${postDated ? "bg-blue-600 text-white border-blue-600" : "border-blue-200 text-blue-700 hover:bg-blue-50"}`}>
            Post-dated <span className={postDated ? "text-blue-100" : "text-blue-400"}>{counts.post_dated || 0}</span>
          </button>
        </div>
        <div className="flex flex-wrap gap-2">
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search payee, cheque no., bill no." className={`${inputCls} max-w-sm`} />
          <select value={method} onChange={(e) => filter(setMethod)(e.target.value)} className={`${inputCls} w-auto`}>
            <option value="">Cheques & transfers</option>
            <option value="cheque">Cheques only</option>
            <option value="transfer">Transfers only</option>
          </select>
          <select value={linked} onChange={(e) => filter(setLinked)(e.target.value)} className={`${inputCls} w-auto`}>
            <option value="">Linked or not</option>
            <option value="yes">Linked to invoices</option>
            <option value="no">Not linked to an invoice</option>
          </select>
        </div>
      </div>
      {!data ? (
        <div className="p-8"><Loader /></div>
      ) : data.payments.length === 0 ? (
        <p className="p-8 text-center text-sm text-gray-400">No payments match.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-gray-500 bg-gray-50">
              <tr>
                <th className="text-left font-medium px-4 py-2">Date</th>
                <th className="text-left font-medium px-4 py-2">Cheque / ref</th>
                <th className="text-left font-medium px-4 py-2">Payee</th>
                <th className="text-right font-medium px-4 py-2">Amount</th>
                <th className="text-left font-medium px-4 py-2">Invoices</th>
                <th className="text-left font-medium px-4 py-2">Status</th>
                <th className="text-left font-medium px-4 py-2">Last remark</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {data.payments.map((p) => (
                <tr key={p.id} onClick={() => onOpen(p.id)} className="hover:bg-gray-50 cursor-pointer align-top">
                  <td className="px-4 py-2.5 whitespace-nowrap text-gray-700">
                    {fmtDate(p.payment_date)}
                    {p.payment_date > today() && !["cleared", "cancelled"].includes(p.status) && <span className="block text-xs text-blue-700">post-dated</span>}
                  </td>
                  <td className="px-4 py-2.5 whitespace-nowrap">
                    <div className="text-gray-900">
                      {p.method === "cheque" ? p.cheque_no || (p.status === "queued" ? <span className="text-xs text-violet-700">in queue, not printed</span> : "") : METHODS[p.method]}
                    </div>
                    <div className="text-xs text-gray-400">{p.bank || (p.method === "cheque" ? "" : "")}</div>
                  </td>
                  <td className="px-4 py-2.5 max-w-56">
                    <div className="text-gray-900 truncate">{p.manufacturer_name || p.payee}</div>
                    <div className="text-xs text-gray-400 truncate">{p.manufacturer_code || (p.manufacturer_id ? "" : "Other payee")}</div>
                  </td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap text-gray-900">{inr(p.amount)}</td>
                  <td className="px-4 py-2.5 max-w-48">
                    {p.invoice_nos.length ? (
                      <span className="text-gray-700">{p.invoice_nos.slice(0, 3).join(", ")}{p.invoice_nos.length > 3 ? ` +${p.invoice_nos.length - 3}` : ""}</span>
                    ) : (
                      <span className="text-xs text-amber-700 bg-amber-50 px-2 py-0.5 rounded">Not linked</span>
                    )}
                  </td>
                  <td className="px-4 py-2.5" onClick={(e) => e.stopPropagation()}>
                    <select value={p.status} onChange={(e) => setRowStatus(p, e.target.value)} className={`text-xs rounded px-2 py-1 border-0 ${STATUS[p.status].cls}`}>
                      {STATUS_KEYS.map((k) => <option key={k} value={k}>{STATUS[k].label}</option>)}
                    </select>
                  </td>
                  <td className="px-4 py-2.5 text-gray-500 max-w-64 truncate">{p.last_remark || ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && pages > 1 && (
        <div className="flex items-center justify-between px-4 py-3 border-t border-gray-100 text-sm text-gray-500">
          <span>{data.total} payments</span>
          <div className="flex items-center gap-2">
            <button disabled={page <= 1} onClick={() => setPage(page - 1)} className={btnCls}>Previous</button>
            <span>Page {page} of {pages}</span>
            <button disabled={page >= pages} onClick={() => setPage(page + 1)} className={btnCls}>Next</button>
          </div>
        </div>
      )}
    </div>
  );
}

// ---- one payment: details, invoices, status, remarks -------------------------

function PaymentDrawer({ id, draft, say, onClose, onSaved }) {
  const d0 = draft || {};
  const [p, setP] = useState(null);
  const [form, setForm] = useState(() => (id ? null : {
    method: "cheque", bank: "", cheque_no: "", payment_date: today(), payee: d0.payee || "",
    manufacturer_id: d0.manufacturer_id || null, other_payee: false, amount: d0.amount ? String(d0.amount) : "", status: "made",
  }));
  const [links, setLinks] = useState(() => (id ? [] : (d0.invoices || []).map((inv) => ({ inv, amount: outstanding(inv).toFixed(2), own: 0 }))));
  const [remark, setRemark] = useState("");
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const load = () => setReload((n) => n + 1);

  useEffect(() => {
    if (!id) return;
    let off = false;
    (async () => {
      try {
        const x = await apiFetch(`/admin/cheques/register/${id}`);
        if (off) return;
        setP(x);
        setForm({ method: x.method, bank: x.bank || "", cheque_no: x.cheque_no || "", payment_date: x.payment_date || "", payee: x.payee, manufacturer_id: x.manufacturer_id, other_payee: !x.manufacturer_id, amount: String(x.amount), status: x.status });
        setLinks(x.invoices.map((a) => ({ inv: a, amount: Math.abs(a.amount).toFixed(2), own: a.amount })));
      } catch (e) {
        if (off) return;
        say(e.message || "Could not load payment", true);
        onClose();
      }
    })();
    return () => {
      off = true;
    };
  }, [id, say, onClose, reload]);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const save = async () => {
    setBusy(true);
    try {
      const body = {
        ...form,
        amount: Number(form.amount),
        manufacturer_id: form.other_payee ? null : form.manufacturer_id,
        invoices: toLinks(links),
        remark: id ? "" : remark,
      };
      const out = await apiFetch(id ? `/admin/cheques/register/${id}` : "/admin/cheques/register", { method: id ? "PUT" : "POST", body: JSON.stringify(body) });
      say(id ? "Payment saved" : "Payment recorded");
      setRemark("");
      onSaved(out);
    } catch (e) {
      say(e.message || "Could not save", true);
    } finally {
      setBusy(false);
    }
  };
  const setStatus = async (s) => {
    try {
      await apiFetch(`/admin/cheques/register/${id}/status`, { method: "POST", body: JSON.stringify({ status: s, note: remark }) });
      setRemark("");
      say(STATUS[s].label);
      onSaved({ id });
      load();
    } catch (e) {
      say(e.message || "Could not change status", true);
    }
  };
  const addRemark = async () => {
    if (!remark.trim()) return;
    try {
      await apiFetch(`/admin/cheques/register/${id}/remarks`, { method: "POST", body: JSON.stringify({ note: remark }) });
      setRemark("");
      onSaved({ id });
      load();
    } catch (e) {
      say(e.message || "Could not save remark", true);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/30" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="w-full max-w-xl h-full bg-white shadow-2xl overflow-y-auto">
        <div className="sticky top-0 bg-white border-b border-gray-100 px-5 py-3 flex items-center justify-between z-10">
          <div>
            <h3 className="text-base font-semibold text-gray-900">
              {id ? (p?.method === "cheque" ? `Cheque ${p?.cheque_no || ""}` : `${METHODS[p?.method] || ""} payment`) : "Record payment"}
            </h3>
            {p && <p className="text-xs text-gray-400">{p.source === "import" ? "From the Invoice Tracker" : p.source === "print" ? "Printed from Cheques" : "Entered by hand"} · added {fmtWhen(p.created_at)}</p>}
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-700 text-xl leading-none px-2">✕</button>
        </div>
        {!form ? (
          <div className="p-8"><Loader /></div>
        ) : (
          <div className="p-5 space-y-5">
            {id && (
              <div>
                <div className="text-xs font-medium text-gray-500 mb-1.5">Status</div>
                <div className="flex flex-wrap gap-1.5">
                  {STATUS_KEYS.map((k) => (
                    <button key={k} onClick={() => k !== p?.status && setStatus(k)} className={`px-3 py-1 rounded-full text-xs border ${k === p?.status ? `${STATUS[k].cls} border-transparent font-medium` : "border-gray-200 text-gray-600 hover:bg-gray-50"}`}>
                      {STATUS[k].label}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-gray-400 mt-1">A remark typed below is saved with the status change.</p>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <L label="Paid by">
                <select value={form.method} onChange={set("method")} className={inputCls}>
                  {Object.entries(METHODS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              </L>
              <L label="Bank">
                <input value={form.bank} onChange={set("bank")} list="register-banks" className={inputCls} />
                <datalist id="register-banks">{BANKS.map((b) => <option key={b} value={b} />)}</datalist>
              </L>
              {form.method === "cheque" && (
                <L label="Cheque no."><input value={form.cheque_no} onChange={set("cheque_no")} inputMode="numeric" className={inputCls} /></L>
              )}
              <L label={form.method === "cheque" ? "Cheque date" : "Date"}><input type="date" value={form.payment_date} onChange={set("payment_date")} className={inputCls} /></L>
              <L label="Amount"><input value={form.amount} onChange={set("amount")} inputMode="decimal" className={inputCls} /></L>
              {!id && (
                <L label="Status">
                  <select value={form.status} onChange={set("status")} className={inputCls}>
                    {STATUS_KEYS.map((k) => <option key={k} value={k}>{STATUS[k].label}</option>)}
                  </select>
                </L>
              )}
            </div>
            <div>
              <div className="text-xs font-medium text-gray-500 mb-1">Paid to</div>
              <ManufacturerPicker
                value={{ manufacturer_id: form.manufacturer_id, payee: form.payee, other_payee: form.other_payee }}
                onChange={(v) => setForm((f) => ({ ...f, ...v }))}
              />
            </div>

            <div>
              <div className="text-xs font-medium text-gray-500 mb-1.5">Invoices this pays</div>
              <InvoicePicker links={links} setLinks={setLinks} total={form.amount} manufacturerId={form.other_payee ? null : form.manufacturer_id} />
            </div>

            <div>
              <div className="text-xs font-medium text-gray-500 mb-1.5">{id ? "Add a remark" : "Remark"}</div>
              <textarea value={remark} onChange={(e) => setRemark(e.target.value)} rows={2} placeholder="e.g. handed to Rajesh at the gate" className={inputCls} />
              {id && <button onClick={addRemark} disabled={!remark.trim()} className={`${btnCls} mt-2`}>Add remark</button>}
            </div>

            <div className="flex gap-2">
              <button onClick={save} disabled={busy} className={primaryCls}>{id ? "Save changes" : "Record payment"}</button>
              <button onClick={onClose} className={btnCls}>Close</button>
            </div>

            {p?.events?.length > 0 && (
              <div>
                <div className="text-xs font-medium text-gray-500 mb-2">Remarks & history</div>
                <ol className="space-y-2">
                  {[...p.events].reverse().map((e) => (
                    <li key={e.id} className="text-sm border-l-2 border-gray-200 pl-3">
                      <div className="text-gray-800">
                        {e.kind === "remark" ? e.note
                          : e.kind === "status" ? <>Marked <b>{STATUS[e.status]?.label || e.status}</b>{e.note ? ` — ${e.note}` : ""}</>
                          : e.kind === "created" ? <>Recorded{e.status ? <> as <b>{STATUS[e.status]?.label}</b></> : ""}{e.note ? ` — ${e.note}` : ""}</>
                          : "Details or invoices changed"}
                      </div>
                      <div className="text-xs text-gray-400">{e.actor || "—"} · {fmtWhen(e.created_at)}</div>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// ---- to be paid -----------------------------------------------------------------

const addDays = (ymd, n) => {
  const d = new Date(ymd + "T00:00:00");
  d.setDate(d.getDate() + n);
  return d.toLocaleDateString("en-CA");
};
const shortDate = (ymd) => new Date(ymd + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" });

// Payment schedule: per supplier, how much falls due when (unpaid invoice
// amounts by due date), with column totals. Clicking an amount makes one
// cheque for everything of that supplier due up to the end of that column
// (overdue included), less its unused debit notes, and puts it in the cheque
// batch.
function Schedule({ dues, now, queue, busy, onOpenQueue, onCheque }) {
  // what each supplier already has waiting in the cheque queue
  const queuedFor = {};
  for (const q of queue) {
    const k = q.manufacturer_id || "party:" + q.payee;
    queuedFor[k] = (queuedFor[k] || 0) + q.amount;
  }
  const queueTotal = queue.reduce((t, q) => t + q.amount, 0);
  const cols = [
    { label: "Overdue", sub: `before ${shortDate(now)}`, last: addDays(now, -1) },
    { label: "Next 7 days", sub: `till ${shortDate(addDays(now, 6))}`, last: addDays(now, 6) },
    { label: "8–15 days", sub: `till ${shortDate(addDays(now, 14))}`, last: addDays(now, 14) },
    { label: "16–30 days", sub: `till ${shortDate(addDays(now, 29))}`, last: addDays(now, 29) },
    { label: "31–60 days", sub: `till ${shortDate(addDays(now, 59))}`, last: addDays(now, 59) },
    { label: "Later", sub: "", last: "9999-12-31" },
  ];
  const colOf = (v) => {
    const due = v.due_on || "9999-12-31";
    return cols.findIndex((c) => due <= c.last);
  };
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
    v > 0.5 ? (
      <button
        onClick={() => onCheque(s, pick(s, i))}
        disabled={busy}
        title={`Cheque for ${s.name}: everything due up to ${i === null ? "the last bill" : cols[i].label.toLowerCase()}${s.credits > 0 ? ", less debit notes" : ""} → cheque queue`}
        className={`hover:underline ${i === 0 ? "text-red-600 font-medium" : "text-gray-900"}`}
      >
        {inr(v)}
      </button>
    ) : (
      <span className="text-gray-300">—</span>
    );

  return (
    <div className="mx-4 mt-3 border border-gray-200 rounded-lg overflow-x-auto">
      <div className="px-3 py-2 bg-gray-50 text-sm flex flex-wrap items-baseline gap-x-3">
        <span className="font-medium text-gray-900">Payment schedule</span>
        <span className="text-xs text-gray-500">
          Unpaid bills by due date. Click an amount to make one cheque for everything due up to then (overdue included, less debit notes). It goes into the
          cheque queue and the Cheque Register as Queued, and its bills leave this table.
        </span>
        <button onClick={onOpenQueue} className="ml-auto px-3 py-1 bg-gray-900 text-white rounded text-xs font-medium hover:bg-gray-800 whitespace-nowrap">
          Cheque queue{queue.length ? ` (${queue.length} · ${inr(queueTotal)})` : ""} →
        </button>
      </div>
      <table className="w-full text-sm">
        <thead className="text-xs text-gray-500 border-b border-gray-200">
          <tr>
            <th className="text-left font-medium px-3 py-2">Supplier</th>
            <th className="text-right font-medium px-2 py-2">Credit</th>
            {cols.map((c) => (
              <th key={c.label} className="text-right font-medium px-2 py-2 whitespace-nowrap">
                {c.label}
                {c.sub && <span className="block font-normal text-gray-400">{c.sub}</span>}
              </th>
            ))}
            <th className="text-right font-medium px-2 py-2">Debit notes</th>
            <th className="text-right font-medium px-3 py-2">Total to pay</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {rows.map(({ s, amt }) => (
            <tr key={s.manufacturer_id || s.name}>
              <td className="px-3 py-1.5 text-gray-900">
                {s.name}
                {queuedFor[s.manufacturer_id || "party:" + s.name] > 0 && (
                  <span className="ml-2 px-1.5 py-0.5 rounded bg-violet-50 text-violet-700 text-xs" title="Already waiting in the cheque queue">
                    {inr(queuedFor[s.manufacturer_id || "party:" + s.name])} queued
                  </span>
                )}
              </td>
              <td className="px-2 py-1.5 text-right whitespace-nowrap text-gray-500">
                {s.credit_days != null ? `${s.credit_days}d` : "—"}
                {s.credit_default && <span className="text-gray-300" title="No credit period set for this manufacturer: the default is used"> *</span>}
              </td>
              {amt.map((v, i) => (
                <td key={i} className="px-2 py-1.5 text-right whitespace-nowrap">{cell(s, i, v)}</td>
              ))}
              <td className="px-2 py-1.5 text-right whitespace-nowrap text-emerald-700">{s.credits > 0.5 ? `−${inr(s.credits)}` : ""}</td>
              <td className="px-3 py-1.5 text-right whitespace-nowrap font-medium">{cell(s, null, s.balance)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot className="border-t-2 border-gray-200 bg-gray-50 font-medium">
          <tr>
            <td className="px-3 py-2 text-gray-900">Total</td>
            <td></td>
            {colTotals.map((v, i) => (
              <td key={i} className={`px-2 py-2 text-right whitespace-nowrap ${i === 0 && v > 0.5 ? "text-red-600" : "text-gray-900"}`}>{v > 0.5 ? inr(v) : "—"}</td>
            ))}
            <td className="px-2 py-2 text-right whitespace-nowrap text-emerald-700">{credits > 0.5 ? `−${inr(credits)}` : ""}</td>
            <td className="px-3 py-2 text-right whitespace-nowrap text-gray-900">{inr(balance)}</td>
          </tr>
        </tfoot>
      </table>
      <p className="px-3 py-2 text-xs text-gray-400">* no credit period set for this manufacturer, so the default (60 days) is used. Set one in the Manufacturers tab.</p>
    </div>
  );
}

function DuesTab({ refresh, say, changed, onRecord }) {
  const router = useRouter();
  const [data, setData] = useState(null);
  const [older, setOlder] = useState(false);
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  // ticked invoices and notes, across any number of suppliers (invoice keys
  // are unique across suppliers)
  const [picked, setPicked] = useState({ keys: {} });
  const [fromEdit, setFromEdit] = useState(null);

  useEffect(() => {
    const t = setTimeout(() => setQ(search), 300);
    return () => clearTimeout(t);
  }, [search]);
  const [reload, setReload] = useState(0);
  const load = () => setReload((n) => n + 1);
  useEffect(() => {
    let off = false;
    (async () => {
      const qs = new URLSearchParams();
      if (older) qs.set("older", "1");
      if (q.trim()) qs.set("search", q.trim());
      try {
        const [d, q] = await Promise.all([apiFetch(`/admin/cheques/dues?${qs}`), apiFetch("/admin/cheques/queue")]);
        if (!off) setData({ ...d, queue: q.queue || [] });
      } catch (e) {
        if (!off) say(e.message || "Could not load", true);
      }
    })();
    return () => {
      off = true;
    };
  }, [older, q, say, refresh, reload]);

  const dues = data?.dues || [];
  const keyOf = (s) => s.manufacturer_id || "party:" + s.name;
  const now = today();
  const toggle = (s, invs, on) =>
    setPicked((p) => {
      const keys = { ...p.keys };
      for (const v of invs) keys[v.invoice_key] = on;
      return { keys };
    });
  // each supplier with something ticked: one cheque each
  const groups = dues
    .map((s) => {
      const vs = [...s.invoices, ...s.notes].filter((v) => picked.keys[v.invoice_key]);
      return { s, sel: vs, total: vs.reduce((t, v) => t + (isNote(v) ? -1 : 1) * outstanding(v), 0) };
    })
    .filter((g) => g.sel.length);
  // Write cheque / Record payment work on one supplier at a time
  const supplier = groups.length === 1 ? groups[0].s : null;
  const sel = supplier ? groups[0].sel : [];
  const selTotal = supplier ? groups[0].total : 0;
  const pickedCount = groups.reduce((n, g) => n + g.sel.length, 0);
  const pickedTotal = groups.reduce((t, g) => t + Math.max(0, g.total), 0);
  const totals = dues.reduce((t, s) => ({ out: t.out + s.outstanding, overdue: t.overdue + s.overdue, credits: t.credits + s.credits }), { out: 0, overdue: 0, credits: 0 });

  const saveFrom = async () => {
    try {
      await apiFetch("/admin/cheques/dues/from", { method: "PUT", body: JSON.stringify({ from: fromEdit }) });
      setFromEdit(null);
      load();
    } catch (e) {
      say(e.message || "Could not save the date", true);
    }
  };
  const draft = () => ({ invoices: sel, payee: supplier?.name || "", manufacturer_id: supplier?.manufacturer_id || null, amount: Math.max(0, selTotal).toFixed(2) });
  const writeCheque = () => {
    try {
      sessionStorage.setItem(PAY_KEY, JSON.stringify(draft()));
    } catch {}
    router.push("/panel/cheques");
  };

  // One cheque per ticked supplier into the cheque batch (kept in this
  // browser), then over to the Cheques page's Batch tab. Invoices already in
  // the batch are left out, so nothing goes on two cheques.
  // One cheque per supplier into the cheque queue, on the server: each is
  // recorded in the register straight away as Queued (no cheque number yet)
  // with the bills it pays, so those bills leave this list and can't go on a
  // second cheque. The Cheques page prints the queue.
  const [queueing, setQueueing] = useState(false);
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
        await apiFetch("/admin/cheques/register", {
          method: "POST",
          body: JSON.stringify({
            method: "cheque", status: "queued", payment_date: today(), payee: g.s.name,
            manufacturer_id: g.s.manufacturer_id || null, other_payee: !g.s.manufacturer_id, amount: total, ac_payee: true,
            invoices: links,
          }),
        });
        added.push(`${g.s.name} ${inr(total)}`);
      } catch (e) {
        skipped.push(`${g.s.name} (${e.message || "error"})`);
      }
    }
    setQueueing(false);
    setPicked({ keys: {} });
    if (added.length) changed();
    if (skipped.length) say(`${added.length ? `Queued ${added.join(", ")}. ` : ""}Not queued: ${skipped.join(", ")}`, true);
    else say(`Cheque${added.length > 1 ? "s" : ""} for ${added.join(", ")} added to the cheque queue and the register`);
  };
  const openQueue = () => {
    try {
      sessionStorage.setItem(OPEN_BATCH_KEY, "1");
    } catch {}
    router.push("/panel/cheques");
  };
  const queue = data?.queue || [];

  return (
    <div className="bg-white rounded-xl border border-gray-200">
      <div className="p-4 border-b border-gray-100 flex flex-wrap items-center gap-3">
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search supplier, bill no., Marg no." className={`${inputCls} max-w-sm`} />
        <div className="text-sm text-gray-600 flex items-center gap-2">
          Invoices from
          {fromEdit === null ? (
            <button onClick={() => setFromEdit(data?.from || today())} className="font-medium text-gray-900 underline decoration-dotted underline-offset-2">{fmtDate(data?.from)}</button>
          ) : (
            <>
              <input type="date" value={fromEdit} onChange={(e) => setFromEdit(e.target.value)} className="px-2 py-1 border border-gray-300 rounded text-sm" />
              <button onClick={saveFrom} className={btnCls}>Save</button>
              <button onClick={() => setFromEdit(null)} className="text-gray-400 text-sm">Cancel</button>
            </>
          )}
        </div>
        <label className="text-sm text-gray-600 flex items-center gap-1.5 cursor-pointer select-none">
          <input type="checkbox" checked={older} onChange={(e) => setOlder(e.target.checked)} /> include older invoices
        </label>
        {data && (
          <div className="ml-auto text-sm text-gray-600">
            {dues.length} suppliers · unpaid <b className="text-gray-900">{inr(totals.out)}</b>
            {totals.overdue > 0 && <span className="text-red-600"> · overdue {inr(totals.overdue)}</span>}
            {totals.credits > 0 && <span className="text-emerald-700"> · debit notes {inr(totals.credits)}</span>}
          </div>
        )}
      </div>
      <p className="px-4 pt-3 text-xs text-gray-400">
        Marg purchase invoices not yet fully paid, and debit notes not yet taken off a cheque. Due = invoice date + the supplier&apos;s credit period.
        Invoices dated before the date above count as settled. Tick a supplier&apos;s invoices (and notes) to write one cheque for them, or tick several suppliers and add them to the cheque queue (one cheque each) to print together.
      </p>

      {groups.length > 0 && (
        <div className="sticky top-0 z-10 mx-4 mt-3 flex flex-wrap items-center gap-3 bg-gray-900 text-white rounded-lg px-4 py-2.5 text-sm">
          {supplier ? (
            <>
              <span>{supplier.name} · {sel.length} ticked · cheque for {inr(Math.max(0, selTotal))}</span>
              <button onClick={writeCheque} className="px-3 py-1 bg-white text-gray-900 rounded font-medium">Write cheque</button>
              <button onClick={() => onRecord(draft())} className="px-3 py-1 border border-white/40 rounded">Record payment</button>
            </>
          ) : (
            <span>{groups.length} suppliers · {pickedCount} ticked · {groups.length} cheques for {inr(pickedTotal)}</span>
          )}
          <button onClick={() => addToQueue()} disabled={queueing} className={`px-3 py-1 rounded font-medium disabled:opacity-60 ${supplier ? "border border-white/40" : "bg-white text-gray-900"}`}>
            {queueing ? "Adding…" : `Add to cheque queue${groups.length > 1 ? ` (${groups.length})` : ""}`}
          </button>
          <button onClick={() => setPicked({ keys: {} })} className="text-white/60 ml-auto">Clear</button>
        </div>
      )}

      {data && (dues.length > 0 || queue.length > 0) && (
        <Schedule dues={dues} now={now} queue={queue} busy={queueing} onOpenQueue={openQueue} onCheque={(s, sel) => addToQueue([{ s, sel }])} />
      )}

      {!data ? (
        <div className="p-8"><Loader /></div>
      ) : dues.length === 0 ? (
        <p className="p-8 text-center text-sm text-gray-400">Nothing to pay{q ? " matches" : ""}.</p>
      ) : (
        <div className="p-4 space-y-4">
          {dues.map((s) => {
            const allOn = s.invoices.length > 0 && s.invoices.every((v) => picked.keys[v.invoice_key]);
            return (
              <div key={keyOf(s)} className="border border-gray-200 rounded-lg overflow-x-auto">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 bg-gray-50 text-sm">
                  <input type="checkbox" checked={allOn} onChange={() => toggle(s, s.invoices, !allOn)} />
                  <span className="font-medium text-gray-900">{s.name}</span>
                  <span className="text-xs text-gray-400">
                    {s.manufacturer_code || "not linked to a manufacturer"} · {s.credit_days != null ? `${s.credit_days} days credit${s.credit_default ? " (default)" : ""}` : "no credit period set"}
                  </span>
                  <span className="ml-auto text-gray-700">
                    {s.overdue > 0 && <span className="text-red-600 mr-3">overdue {inr(s.overdue)}</span>}
                    {s.credits > 0 ? <>unpaid {inr(s.outstanding)} − notes {inr(s.credits)} = <b>{inr(s.balance)}</b></> : <b>{inr(s.outstanding)}</b>}
                  </span>
                </div>
                <table className="w-full text-sm">
                  <thead className="text-xs text-gray-400">
                    <tr>
                      <th className="w-8"></th>
                      <th className="text-left font-normal px-2 py-1.5">Supplier bill</th>
                      <th className="text-left font-normal px-2 py-1.5">Marg no.</th>
                      <th className="text-left font-normal px-2 py-1.5">Date</th>
                      <th className="text-right font-normal px-2 py-1.5">Amount</th>
                      <th className="text-right font-normal px-2 py-1.5">Paid</th>
                      <th className="text-right font-normal px-2 py-1.5">Unpaid</th>
                      <th className="text-left font-normal px-2 py-1.5">Due</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {[...s.invoices, ...s.notes].map((v) => {
                      const note = isNote(v);
                      const late = !note && v.due_on && v.due_on < now;
                      return (
                        <tr key={v.invoice_key} className={`align-top ${note ? "bg-emerald-50/40" : ""}`}>
                          <td className="px-2 py-2 text-center">
                            <input type="checkbox" checked={!!picked.keys[v.invoice_key]} onChange={(e) => toggle(s, [v], e.target.checked)} />
                          </td>
                          <td className={`px-2 py-2 ${note ? "text-emerald-700" : "text-gray-900"}`}>{note ? "Debit note" : v.supplier_bill_no || "—"}</td>
                          <td className="px-2 py-2 text-gray-500">{v.marg_no}</td>
                          <td className="px-2 py-2 whitespace-nowrap text-gray-700">{fmtDate(v.bill_date)}</td>
                          <td className="px-2 py-2 text-right whitespace-nowrap text-gray-700">{note ? "−" : ""}{inr(v.total)}</td>
                          <td className="px-2 py-2 text-right whitespace-nowrap text-gray-500">{v.used ? inr(v.used) : "—"}</td>
                          <td className={`px-2 py-2 text-right whitespace-nowrap font-medium ${note ? "text-emerald-700" : "text-gray-900"}`}>{note ? "−" : ""}{inr(outstanding(v))}</td>
                          <td className={`px-2 py-2 whitespace-nowrap ${late ? "text-red-600 font-medium" : "text-gray-700"}`}>
                            {note ? <span className="text-xs text-emerald-700">takes off a cheque</span> : v.due_on ? fmtDate(v.due_on) : <span className="text-xs text-gray-400">no credit period</span>}
                            {late && <span className="block text-xs">overdue</span>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ---- manufacturers: Marg links, flags, credit periods -----------------------

function SuppliersTab({ say }) {
  const [list, setList] = useState(null);
  const [q, setQ] = useState("");
  const [flaggedOnly, setFlaggedOnly] = useState(false);
  const [linking, setLinking] = useState(null);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let off = false;
    apiFetch("/admin/cheques/suppliers")
      .then((r) => !off && setList(r.suppliers))
      .catch((e) => !off && say(e.message || "Could not load", true));
    return () => {
      off = true;
    };
  }, [say, reload]);
  const save = async (s, v) => {
    const days = v.trim() === "" ? null : Number(v);
    if (days !== null && (!Number.isInteger(days) || days < 0 || days > 365)) return say("Days must be a whole number from 0 to 365", true);
    if (days === s.credit_days) return;
    try {
      await apiFetch(`/admin/cheques/suppliers/${s.id}/credit-days`, { method: "PUT", body: JSON.stringify({ credit_days: days }) });
      setList((l) => l.map((x) => (x.id === s.id ? { ...x, credit_days: days } : x)));
      forgetManufacturers();
      say(`${s.name}: ${days == null ? "no credit period" : days + " days"}`);
    } catch (e) {
      say(e.message || "Could not save", true);
    }
  };
  if (!list) return <div className="bg-white rounded-xl border border-gray-200 p-8"><Loader /></div>;
  const needle = q.toLowerCase();
  const flagged = list.filter((s) => s.marg_flag).length;
  const shown = list.filter((s) => (!flaggedOnly || s.marg_flag) &&
    (s.name.toLowerCase().includes(needle) || (s.code || "").toLowerCase().includes(needle) || s.marg_parties.some((p) => p.party_code.toLowerCase().includes(needle))));
  return (
    <div className="bg-white rounded-xl border border-gray-200">
      <div className="p-4 border-b border-gray-100 flex flex-wrap items-center gap-3">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, MFR code or Marg code" className={`${inputCls} max-w-xs`} />
        <label className="text-sm text-gray-600 flex items-center gap-1.5 cursor-pointer select-none">
          <input type="checkbox" checked={flaggedOnly} onChange={(e) => setFlaggedOnly(e.target.checked)} /> needs linking only
          <span className={`text-xs px-1.5 rounded ${flagged ? "bg-amber-100 text-amber-800" : "bg-gray-100 text-gray-500"}`}>{flagged}</span>
        </label>
        <p className="text-xs text-gray-400 w-full">
          Names follow Marg&apos;s supplier names, which print on cheques. Credit period: days to pay, counted from the invoice date.
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-xs text-gray-500 bg-gray-50">
            <tr>
              <th className="text-left font-medium px-4 py-2">Manufacturer</th>
              <th className="text-left font-medium px-4 py-2">Marg party</th>
              <th className="text-right font-medium px-4 py-2">Invoices</th>
              <th className="text-left font-medium px-4 py-2">Credit</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {shown.map((s) => (
              <tr key={s.id} className="align-top">
                <td className="px-4 py-2.5">
                  <div className="text-gray-900">{s.name}</div>
                  <div className="text-xs text-gray-400">{s.code}</div>
                  {s.marg_flag && <div className="text-xs text-amber-800 bg-amber-50 rounded px-2 py-1 mt-1 max-w-md">{s.marg_flag}</div>}
                </td>
                <td className="px-4 py-2.5">
                  {s.marg_parties.length ? (
                    s.marg_parties.map((p) => (
                      <div key={p.party_code} className="text-gray-700"><span className="text-xs text-gray-400 mr-1">{p.party_code}</span>{p.name}{p.city ? <span className="text-gray-400"> · {p.city}</span> : ""}</div>
                    ))
                  ) : (
                    <span className="text-xs text-gray-400">not linked</span>
                  )}
                  <button onClick={() => setLinking(s)} className="text-xs text-blue-700 hover:underline mt-1">{s.marg_parties.length ? "Change" : "Link Marg party…"}</button>
                </td>
                <td className="px-4 py-2.5 text-right text-gray-600">{s.invoices}</td>
                <td className="px-4 py-2.5 whitespace-nowrap">
                  <input
                    defaultValue={s.credit_days ?? ""}
                    onBlur={(e) => save(s, e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                    inputMode="numeric"
                    placeholder="—"
                    className="w-16 px-2 py-1 border border-gray-300 rounded text-sm text-right"
                  />
                  <span className="text-gray-400 ml-1">days</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {linking && (
        <MargLinkModal
          mfr={linking}
          say={say}
          onClose={() => setLinking(null)}
          onDone={() => {
            setLinking(null);
            forgetManufacturers();
            setReload((n) => n + 1);
          }}
        />
      )}
    </div>
  );
}

// Linking a manufacturer to its Marg party (or parties — Marg keeps some
// suppliers twice); optionally taking Marg's name, which its POs follow.
function MargLinkModal({ mfr, say, onClose, onDone }) {
  const [picked, setPicked] = useState(mfr.marg_parties);
  const [q, setQ] = useState("");
  const [found, setFound] = useState([]);
  const [rename, setRename] = useState(true);
  const [name, setName] = useState("");
  const seq = useRef(0);
  const list = q.trim().length < 2 ? [] : found;

  useEffect(() => {
    if (q.trim().length < 2) return;
    const t = setTimeout(async () => {
      const n = ++seq.current;
      try {
        const r = await apiFetch(`/admin/cheques/marg-parties?search=${encodeURIComponent(q.trim())}`);
        if (n === seq.current) setFound(r.parties || []);
      } catch {}
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  const save = async () => {
    try {
      await apiFetch(`/admin/cheques/suppliers/${mfr.id}/marg`, {
        method: "PUT",
        body: JSON.stringify({ party_codes: picked.map((p) => p.party_code), rename: rename && picked.length > 0, name: rename ? name : "" }),
      });
      say(`${mfr.code} linked${picked.length ? " to Marg " + picked.map((p) => p.party_code).join(", ") : ""}`);
      onDone();
    } catch (e) {
      say(e.message || "Could not link", true);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="w-full max-w-lg bg-white rounded-xl shadow-2xl p-5">
        <h3 className="text-base font-semibold text-gray-900">Link {mfr.code} to Marg</h3>
        <p className="text-sm text-gray-600 mb-1">{mfr.name} · {mfr.invoices} Marg invoices</p>
        {mfr.marg_flag && <p className="text-xs text-amber-800 bg-amber-50 rounded px-2 py-1 mb-3">{mfr.marg_flag}</p>}
        <div className="flex flex-wrap gap-1.5 mb-2">
          {picked.map((p) => (
            <span key={p.party_code} className="inline-flex items-center gap-1 bg-gray-100 rounded px-2 py-1 text-xs text-gray-800">
              {p.party_code} · {p.name}
              <button onClick={() => setPicked(picked.filter((x) => x.party_code !== p.party_code))} className="text-gray-400 hover:text-red-600">✕</button>
            </span>
          ))}
          {!picked.length && <span className="text-xs text-gray-400">No Marg party linked.</span>}
        </div>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search Marg suppliers by name or code" className={inputCls} />
        <ul className="mt-1 max-h-56 overflow-auto divide-y divide-gray-100 text-sm">
          {list.map((p) => (
            <li
              key={p.party_code}
              onClick={() => !picked.some((x) => x.party_code === p.party_code) && setPicked([...picked, p])}
              className="px-2 py-1.5 cursor-pointer hover:bg-gray-50"
            >
              <span className="text-xs text-gray-400 mr-1">{p.party_code}</span>{p.name}{p.city ? <span className="text-gray-400"> · {p.city}</span> : ""}
              {p.manufacturer_code && p.manufacturer_code !== mfr.code && <span className="block text-xs text-amber-700">now linked to {p.manufacturer_code} {p.manufacturer_name} — picking it moves it here</span>}
            </li>
          ))}
        </ul>
        <label className="flex items-center gap-2 text-sm text-gray-700 mt-3 cursor-pointer select-none">
          <input type="checkbox" checked={rename} onChange={(e) => setRename(e.target.checked)} />
          Rename to the Marg name (its POs follow)
        </label>
        {rename && (
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder={`Full name, only if Marg cut it short — else ${picked[0]?.name || "the first Marg name"}`} className={`${inputCls} mt-2`} />
        )}
        <div className="flex gap-2 mt-4">
          <button onClick={save} className={primaryCls}>Save</button>
          <button onClick={onClose} className={btnCls}>Cancel</button>
        </div>
      </div>
    </div>
  );
}

function L({ label, children }) {
  return (
    <label className="block">
      <span className="block text-xs font-medium text-gray-500 mb-1">{label}</span>
      {children}
    </label>
  );
}
