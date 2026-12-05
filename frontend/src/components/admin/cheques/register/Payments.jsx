"use client";

// The register: every payment (cheques and transfers), filtered by status,
// with a one-click "next step" on each row (Made → In office → Handed over
// → Cleared). A row opens the payment.

import { useEffect, useState } from "react";
import { ArrowRight, CalendarClock, ChevronLeft, ChevronRight, ListChecks, MessageSquare, Receipt, Unlink } from "lucide-react";
import { apiFetch } from "@/lib/api";
import Loader from "@/components/Loader";
import { Btn, Empty, METHODS, Money, NEXT_STATUS, STATUS, STATUS_KEYS, SearchBox, StatusBadge, cardCls, inputCls, thCls } from "@/components/admin/cheques/ui";
import { fmtDate, fmtDateLong, relDays, today } from "@/lib/chequeFormat";
import { useChequeRange } from "../range";

export default function PaymentsTab({ intent, refresh, onOpen, say, changed }) {
  const [status, setStatus] = useState("");
  const [method, setMethod] = useState("");
  const [linked, setLinked] = useState("");
  const [postDated, setPostDated] = useState(!!intent.postDated);
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const range = useChequeRange();
  const [data, setData] = useState(null);
  const [stepping, setStepping] = useState(null);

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
      if (range.from) qs.set("from", range.from);
      if (range.to) qs.set("to", range.to);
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
  }, [page, status, method, linked, postDated, q, say, refresh, range.from, range.to]);

  const step = async (p, s) => {
    setStepping(p.id);
    try {
      await apiFetch(`/admin/cheques/register/${p.id}/status`, { method: "POST", body: JSON.stringify({ status: s }) });
      say(`${p.cheque_no ? "Cheque " + p.cheque_no : "Payment"} → ${STATUS[s].label}`, false, {
        label: "Undo",
        run: async () => {
          try {
            await apiFetch(`/admin/cheques/register/${p.id}/status`, { method: "POST", body: JSON.stringify({ status: p.status, note: "undone" }) });
            changed();
          } catch (e) {
            say(e.message || "Could not undo", true);
          }
        },
      });
      changed();
    } catch (e) {
      say(e.message || "Could not change status", true);
    } finally {
      setStepping(null);
    }
  };

  const counts = data?.counts || {};
  const all = STATUS_KEYS.reduce((s, k) => s + (counts[k] || 0), 0);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.page_size)) : 1;
  const now = today();

  return (
    <div className={cardCls}>
      <div className="px-4 py-3 border-b border-gray-100 space-y-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {[["", "All", all, null], ...STATUS_KEYS.map((k) => [k, STATUS[k].label, counts[k] || 0, STATUS[k].icon])].map(([k, l, n, Icon]) => {
            const on = status === k;
            return (
              <button key={k || "all"} type="button" onClick={() => filter(setStatus)(k)}
                className={`h-8 inline-flex items-center gap-1.5 px-3 rounded-full text-[13px] font-medium border transition-colors ${on ? "bg-navy-900 text-white border-navy-900" : "bg-white border-gray-200 text-gray-600 hover:border-gray-400"}`}>
                {Icon && <Icon className="size-3.5" />}
                {l}
                <span className={`tabular-nums ${on ? "text-white/60" : "text-gray-400"}`}>{n}</span>
              </button>
            );
          })}
          <span className="w-px h-5 bg-gray-200 mx-1" />
          <button type="button" onClick={() => filter(setPostDated)(!postDated)}
            className={`h-8 inline-flex items-center gap-1.5 px-3 rounded-full text-[13px] font-medium border transition-colors ${postDated ? "bg-sky-600 text-white border-sky-600" : "bg-white border-sky-200 text-sky-700 hover:bg-sky-50"}`}>
            <CalendarClock className="size-3.5" /> Post-dated <span className={`tabular-nums ${postDated ? "text-white/70" : "text-sky-400"}`}>{counts.post_dated || 0}</span>
          </button>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <SearchBox value={search} onChange={setSearch} placeholder="Search payee, cheque no., bill no." className="w-full sm:w-80" />
          <select value={method} onChange={(e) => filter(setMethod)(e.target.value)} className={`${inputCls} w-auto`}>
            <option value="">Cheques & transfers</option>
            <option value="cheque">Cheques only</option>
            <option value="transfer">Transfers only</option>
          </select>
          <select value={linked} onChange={(e) => filter(setLinked)(e.target.value)} className={`${inputCls} w-auto`}>
            <option value="">Linked or not</option>
            <option value="yes">Linked to bills</option>
            <option value="no">Not linked to a bill</option>
          </select>
        </div>
      </div>
      {!data ? (
        <div className="p-10"><Loader /></div>
      ) : data.payments.length === 0 ? (
        <Empty icon={ListChecks} title="No payments match">Try another status or clear the search.</Empty>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-gray-50/80 border-b border-gray-100">
              <tr>
                <th className={`${thCls} text-left`}>Date</th>
                <th className={`${thCls} text-left`}>Cheque / ref</th>
                <th className={`${thCls} text-left`}>Payee</th>
                <th className={`${thCls} text-right`}>Amount</th>
                <th className={`${thCls} text-left`}>Bills</th>
                <th className={`${thCls} text-left`}>Status</th>
                <th className="w-10"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {data.payments.map((p) => {
                const pd = p.payment_date > now && !["cleared", "cancelled"].includes(p.status);
                // a cheque moves through its steps; a transfer, cash or UPI is only initiated → paid
                const next = p.method === "cheque" ? NEXT_STATUS[p.status] : p.status === "made" ? "cleared" : null;
                const nextLabel = next && (p.method !== "cheque" && next === "cleared" ? "Paid" : STATUS[next].label);
                return (
                  <tr key={p.id} onClick={() => onOpen(p.id)} className="group hover:bg-gray-50/70 cursor-pointer">
                    <td className="px-4 py-3 whitespace-nowrap" title={fmtDateLong(p.payment_date)}>
                      <div className="text-gray-700 tabular-nums">{fmtDate(p.payment_date)}</div>
                      {pd && (
                        <span className="inline-flex items-center gap-1 text-[12px] text-sky-700 font-medium">
                          <CalendarClock className="size-3" /> {relDays(p.payment_date, now)}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="text-gray-900 font-medium tabular-nums">
                        {p.method === "cheque" ? (p.cheque_no ? `#${p.cheque_no}` : <span className="text-[13px] font-normal text-slate-500">Not printed yet</span>) : METHODS[p.method]}
                      </div>
                      {p.bank && <div className="text-[12px] text-gray-500">{p.bank}</div>}
                    </td>
                    <td className="px-4 py-3 max-w-64">
                      <div className="text-gray-900 truncate">{p.manufacturer_name || p.payee}</div>
                      {!p.manufacturer_id && <div className="text-[12px] text-gray-500">Other payee</div>}
                    </td>
                    <td className="px-4 py-3 text-right"><Money v={p.amount} className="text-gray-900 font-medium" /></td>
                    <td className="px-4 py-3">
                      {p.invoice_nos.length ? (
                        <span className="inline-flex items-center gap-1.5 text-gray-700" title={p.invoice_nos.join(", ")}>
                          <Receipt className="size-3.5 text-gray-400" />
                          {p.invoice_nos.length === 1 ? p.invoice_nos[0] : `${p.invoice_nos.length} bills`}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[12px] text-amber-800 bg-amber-50 ring-1 ring-inset ring-amber-200 px-2 py-0.5 rounded-full font-medium">
                          <Unlink className="size-3" /> Not linked
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center gap-1.5">
                        <StatusBadge s={p.status} method={p.method} size="sm" />
                        {next && (
                          <button type="button" onClick={() => step(p, next)} disabled={stepping === p.id}
                            title={`Mark ${nextLabel?.toLowerCase()}`}
                            className="inline-flex items-center gap-1 h-6 px-2 rounded-full text-[12px] font-medium text-gray-500 border border-dashed border-gray-300 opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-gray-900 hover:border-gray-500 transition-opacity disabled:opacity-40">
                            <ArrowRight className="size-3" /> {nextLabel}
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="px-2 py-3 text-center">
                      {p.last_remark && (
                        <span title={p.last_remark} className="inline-flex text-gray-400 hover:text-gray-700">
                          <MessageSquare className="size-4" />
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {data && (
        <div className="flex items-center justify-between px-4 py-3 border-t border-gray-100 text-[13px] text-gray-500">
          <span className="tabular-nums">{data.total} payment{data.total === 1 ? "" : "s"}</span>
          {pages > 1 && (
            <div className="flex items-center gap-2">
              <Btn size="sm" icon={ChevronLeft} disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Btn>
              <span className="tabular-nums">Page {page} of {pages}</span>
              <Btn size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next <ChevronRight className="size-4" /></Btn>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
