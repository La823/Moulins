"use client";

// Activity: every action in the cheque register — cheques made, status
// changes, remarks, edits, debit notes, credit periods, Marg links, settings,
// queue removals — with who did it and when (India time), newest first.
// Filters: person, kind of action, date range, search. A row about a cheque
// opens it. Backend: GET /admin/cheques/activity (internal/cheques/activity.go).

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, History } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { DateRangeButton, Empty, Money, SearchBox, cardCls, inputCls, thCls } from "@/components/admin/cheques/ui";
import Loader from "@/components/Loader";

const KINDS = [
  ["", "Everything"],
  ["payment_", "Cheques"],
  ["note_", "Debit notes"],
  ["bill_remark", "Bill remarks"],
  ["credit_days", "Credit periods"],
  ["marg_link", "Marg links"],
  ["settings", "Settings"],
];

const LABEL = {
  payment_created: ["Cheque made", "bg-emerald-50 text-emerald-700"],
  payment_status: ["Status", "bg-sky-50 text-sky-700"],
  payment_remark: ["Remark", "bg-amber-50 text-amber-700"],
  payment_edited: ["Edited", "bg-gray-100 text-gray-700"],
  payment_removed: ["Out of queue", "bg-red-50 text-red-700"],
  note_made: ["Debit note", "bg-emerald-50 text-emerald-700"],
  note_cancelled: ["Note cancelled", "bg-red-50 text-red-700"],
  note_linked: ["Note linked", "bg-indigo-50 text-indigo-700"],
  bill_remark: ["Bill remark", "bg-amber-50 text-amber-700"],
  credit_days: ["Credit period", "bg-violet-50 text-violet-700"],
  marg_link: ["Marg link", "bg-indigo-50 text-indigo-700"],
  settings: ["Settings", "bg-gray-100 text-gray-700"],
};

function actionLabel(a) {
  if (LABEL[a]) return LABEL[a];
  if (a.startsWith("payment_")) return [a.slice(8).replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()), "bg-gray-100 text-gray-700"];
  return [a.replace(/_/g, " "), "bg-gray-100 text-gray-700"];
}

const fmtWhen = (iso) => {
  const d = new Date(iso);
  return {
    date: d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }),
    time: d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }),
  };
};

export default function ActivityTab({ say, refresh, onOpen }) {
  const [actor, setActor] = useState("");
  const [action, setAction] = useState("");
  const [range, setRange] = useState({ from: "", to: "" });
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [people, setPeople] = useState([]);

  // search waits for typing to stop
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(q.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    let off = false;
    const p = new URLSearchParams({ actor, action, from: range.from, to: range.to, search, page: String(page) });
    apiFetch(`/admin/cheques/activity?${p}`)
      .then((d) => {
        if (off) return;
        setData(d);
        if (d.people?.length) setPeople(d.people);
      })
      .catch((e) => !off && say(e.message || "Could not load the activity", true));
    return () => {
      off = true;
    };
  }, [actor, action, range.from, range.to, search, page, refresh, say]);

  const pick = (fn) => (v) => {
    fn(v);
    setPage(1);
  };
  const list = data?.activity || [];
  const pages = data ? Math.max(1, Math.ceil(data.total / data.page_size)) : 1;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2.5">
        <select value={actor} onChange={(e) => pick(setActor)(e.target.value)} className={`${inputCls} !w-auto`} aria-label="Who">
          <option value="">Everyone</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>{p.name} ({p.n})</option>
          ))}
        </select>
        <select value={action} onChange={(e) => pick(setAction)(e.target.value)} className={`${inputCls} !w-auto`} aria-label="What">
          {KINDS.map(([k, l]) => (
            <option key={k} value={k}>{l}</option>
          ))}
        </select>
        <DateRangeButton label="When" from={range.from} to={range.to} onChange={(from, to) => pick(setRange)({ from, to })} />
        <SearchBox value={q} onChange={setQ} placeholder="Supplier, cheque no., text…" className="w-72" />
        {data && <span className="ml-auto text-[13px] text-gray-500">{data.total} entr{data.total === 1 ? "y" : "ies"}</span>}
      </div>

      <div className={`${cardCls} overflow-hidden`}>
        {!data ? (
          <div className="py-16"><Loader /></div>
        ) : !list.length ? (
          <Empty icon={History} title="Nothing here">No actions match these filters.</Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead className="bg-stone-50 border-b border-stone-200 text-left">
                <tr>
                  <th className={thCls}>When</th>
                  <th className={thCls}>Who</th>
                  <th className={thCls}>What</th>
                  <th className={thCls}>Supplier</th>
                  <th className={thCls}>Cheque</th>
                  <th className={`${thCls} text-right`}>Amount</th>
                  <th className={thCls}>Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {list.map((a) => {
                  const w = fmtWhen(a.at);
                  const [label, tone] = actionLabel(a.action);
                  const open = a.payment_id && onOpen ? () => onOpen(a.payment_id) : null;
                  return (
                    <tr key={a.id} onClick={open || undefined} className={open ? "cursor-pointer hover:bg-stone-50" : ""}>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <div className="text-gray-900">{w.date}</div>
                        <div className="text-[12px] text-gray-500">{w.time}</div>
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap font-medium text-gray-800">{a.actor}</td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <span className={`inline-block rounded-md px-2 py-0.5 text-[12px] font-medium ${tone}`}>{label}</span>
                      </td>
                      <td className="px-4 py-2.5 text-gray-800 max-w-[220px] truncate" title={a.supplier_name || ""}>{a.supplier_name || <span className="text-gray-400">—</span>}</td>
                      <td className="px-4 py-2.5 whitespace-nowrap text-gray-700">
                        {a.cheque_no ? (
                          <>
                            <span className="tabular-nums">#{a.cheque_no}</span>
                            {a.bank && <span className="text-gray-400"> · {a.bank}</span>}
                          </>
                        ) : (
                          <span className="text-gray-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">{a.amount != null ? <Money v={a.amount} /> : <span className="text-gray-400">—</span>}</td>
                      <td className="px-4 py-2.5 text-gray-700 min-w-[260px]">{a.summary}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {pages > 1 && (
        <div className="flex items-center justify-end gap-2 text-[13px] text-gray-600">
          <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="inline-flex items-center gap-1 rounded-md px-2 py-1 hover:bg-gray-100 disabled:opacity-40">
            <ChevronLeft className="size-4" /> Newer
          </button>
          <span>Page {page} of {pages}</span>
          <button type="button" disabled={page >= pages} onClick={() => setPage((p) => p + 1)} className="inline-flex items-center gap-1 rounded-md px-2 py-1 hover:bg-gray-100 disabled:opacity-40">
            Older <ChevronRight className="size-4" />
          </button>
        </div>
      )}
    </div>
  );
}
