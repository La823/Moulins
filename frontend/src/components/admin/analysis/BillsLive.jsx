"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useAuth } from "@/context/AuthContext";
import { apiFetch } from "@/lib/api";
import Loader from "@/components/Loader";
import { ReceiptText } from "lucide-react";
import { Btn, DateRangeButton, Empty, SearchBox as KitSearch, cardCls, smallInputCls } from "@/components/admin/ui/kit";
import { KIND_LABELS } from "@/lib/margLedger";
import { BillRow, SortHeader, fmtMoney, fmtTime } from "@/components/admin/MargBills";
import { GSTToggle } from "@/components/admin/analysis/common";

// Analysis › Bills › This year (was /panel/marg-bills). Bills synced from Marg's Corporate EDE API every 15 minutes (backend
// internal/margede). Party names and groups come from the Marg ledger;
// product names from Marg's product list (incl. ### charge items).

const STATUS_OPTIONS = [
  { value: "", label: "All bills" },
  { value: "active", label: "Active only" },
  { value: "cancelled", label: "Cancelled only" },
  { value: "incomplete", label: "Lines don't match total" },
];

export default function BillsLive() {
  const [list, setList] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [type, setType] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [status, setStatus] = useState("");
  const [kind, setKind] = useState("");
  const [search, setSearch] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState({ key: "date", dir: "desc" });
  const [expanded, setExpanded] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [netOfCredit, setNetOfCredit] = useState(false);
  // Without GST: each bill's total less the GST on its lines (freight stays in).
  const [withGST, setWithGST] = useState(true);

  useEffect(() => {
    setLoading(true);
    setError("");
    const params = new URLSearchParams({ page: String(page), sort: sort.key, dir: sort.dir });
    if (type) params.set("type", type);
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    if (status) params.set("status", status);
    if (kind) params.set("kind", kind);
    if (search) params.set("search", search);
    if (!withGST) params.set("gst", "0"); // sorting by total uses the amount without GST
    apiFetch(`/admin/marg-bills?${params.toString()}`)
      .then(setList)
      .catch((e) => setError(e.message || "Could not load bills"))
      .finally(() => setLoading(false));
  }, [type, from, to, status, kind, search, page, sort, refreshKey, withGST]);

  // Click a header to sort by it; click again to flip the direction.
  const sortBy = (key) => {
    setPage(1);
    setExpanded(null);
    setSort((s) => (s.key === key ? { key, dir: s.dir === "desc" ? "asc" : "desc" } : { key, dir: key === "party" ? "asc" : "desc" }));
  };

  const resetPage = (setter) => (value) => {
    setPage(1);
    setExpanded(null);
    setter(value);
  };

  const handleSearch = (e) => {
    e.preventDefault();
    resetPage(setSearch)(searchInput.trim());
  };

  const clearFilters = () => {
    setPage(1);
    setExpanded(null);
    setType("");
    setFrom("");
    setTo("");
    setStatus("");
    setKind("");
    setSearch("");
    setSearchInput("");
  };

  const totalPages = list ? Math.max(1, Math.ceil(list.total / list.page_size)) : 1;
  const filtered = type || from || to || status || kind || search;
  // Sale invoices and credit notes under the current filters, whatever type
  // chip is picked (the type counts ignore it).
  const typeAmount = (code) => {
    const t = list?.types?.find((x) => x.code === code);
    return (withGST ? t?.amount : t?.amount_ex_gst) || 0;
  };
  const salesTotal = typeAmount("S");
  const creditTotal = typeAmount("R");

  return (
    <>
      <div className={`${cardCls} mb-4`}>
        <div className="px-4 pt-3 pb-3 border-b border-gray-100 flex flex-wrap items-center gap-1.5">
          <TypeChip active={type === ""} onClick={() => resetPage(setType)("")} label="All types" />
          {(list?.types || []).map((t) => (
            <TypeChip key={t.code} active={type === t.code} onClick={() => resetPage(setType)(t.code)} label={t.name || t.code} count={t.count} />
          ))}
          <div className="ml-auto"><SyncBar onSynced={() => setRefreshKey((k) => k + 1)} /></div>
        </div>
        <div className="px-4 py-3 flex flex-wrap items-center gap-2">
          <form onSubmit={handleSearch} className="flex-1 min-w-64">
            <KitSearch value={searchInput} onChange={(v) => { setSearchInput(v); if (!v) resetPage(setSearch)(""); }} placeholder="Bill no, party or product — press Enter" />
          </form>
          <DateRangeButton from={from} to={to} onChange={(a, b) => { setPage(1); setExpanded(null); setFrom(a || ""); setTo(b || ""); }} label="Dates" />
          <select value={status} onChange={(e) => resetPage(setStatus)(e.target.value)} aria-label="Status" className={`${smallInputCls} !h-10`}>
            {STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <select value={kind} onChange={(e) => resetPage(setKind)(e.target.value)} aria-label="Party kind" className={`${smallInputCls} !h-10`}>
            <option value="">All parties</option>
            {Object.entries(KIND_LABELS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
          {filtered && <Btn variant="ghost" onClick={clearFilters}>Clear all</Btn>}
        </div>
      </div>

      {list && (
        <div className="flex items-start justify-between gap-3 flex-wrap mb-3">
          <div className="text-[14px] text-gray-700">
            <span className="text-[20px] font-semibold text-gray-900 tabular-nums">{list.total.toLocaleString("en-IN")}</span> bill{list.total !== 1 ? "s" : ""}
            {list.cancelled > 0 && status !== "cancelled" && <span className="text-gray-500"> ({list.cancelled.toLocaleString("en-IN")} cancelled)</span>}
            {" · "}
            <span className="text-[20px] font-semibold text-gray-900 tabular-nums">{fmtMoney(withGST ? list.sum_total : list.sum_total_ex_gst)}</span> {withGST ? "incl. GST" : "without GST"}
            {list.cancelled > 0 && <span className="text-gray-500"> · cancelled left out</span>}
            {netOfCredit && (
              <div className="mt-1 text-[13px]">
                Sales {fmtMoney(salesTotal)} − credit notes {fmtMoney(creditTotal)} = <span className="font-semibold text-gray-900">{fmtMoney(salesTotal - creditTotal)}</span> net sales
                <span className="text-gray-500"> (sale invoices only, no challans)</span>
              </div>
            )}
          </div>
          <div className="flex items-center gap-3 flex-wrap">
            <label className="text-[13px] text-gray-700 flex items-center gap-1.5 cursor-pointer select-none">
              <input type="checkbox" checked={netOfCredit} onChange={(e) => setNetOfCredit(e.target.checked)} className="size-4 accent-navy-900" />
              Net of credit notes
            </label>
            <GSTToggle withGST={withGST} setWithGST={setWithGST} />
          </div>
        </div>
      )}

      {error ? (
        <div className="bg-red-50 ring-1 ring-inset ring-red-200 rounded-2xl p-4 text-[14px] text-red-700">{error}</div>
      ) : loading && !list ? (
        <Loader />
      ) : !list || list.bills.length === 0 ? (
        <div className={cardCls}><Empty icon={ReceiptText} title="No bills match">Try clearing a filter.</Empty></div>
      ) : (
        <>
          <div className={`${cardCls} overflow-x-auto ${loading ? "opacity-60" : ""}`}>
            <table className="w-full text-sm">
              <thead className="bg-gray-50/80 border-b border-gray-200 text-left text-[12px] font-semibold text-gray-500 uppercase tracking-wide">
                <tr>
                  <th className="px-4 py-3 w-8"></th>
                  <SortHeader label="Date" k="date" sort={sort} onSort={sortBy} />
                  <SortHeader label="Bill no" k="bill_no" sort={sort} onSort={sortBy} />
                  <th className="px-4 py-3">Type</th>
                  <SortHeader label="Party" k="party" sort={sort} onSort={sortBy} />
                  <th className="px-4 py-3 text-right">Lines</th>
                  <SortHeader label={withGST ? "Total" : "Total excl. GST"} k="total" sort={sort} onSort={sortBy} align="right" />
                  <th className="px-4 py-3"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {list.bills.map((b) => (
                  <BillRow
                    key={b.voucher}
                    b={b}
                    open={expanded === b.voucher}
                    onToggle={() => setExpanded((v) => (v === b.voucher ? null : b.voucher))}
                    withGST={withGST}
                  />
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between mt-4">
            <p className="text-[13px] text-gray-600 tabular-nums">
              Page {page} of {totalPages}
            </p>
            <div className="flex gap-2">
              <button
                onClick={() => { setExpanded(null); setPage((p) => Math.max(1, p - 1)); }}
                disabled={page <= 1}
                className="h-8 px-3 text-[13px] font-medium text-gray-800 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Previous
              </button>
              <button
                onClick={() => { setExpanded(null); setPage((p) => Math.min(totalPages, p + 1)); }}
                disabled={page >= totalPages}
                className="h-8 px-3 text-[13px] font-medium text-gray-800 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Next
              </button>
            </div>
          </div>
        </>
      )}
    </>
  );
}

function TypeChip({ active, onClick, label, count }) {
  return (
    <button
      onClick={onClick}
      className={`h-8 px-3 rounded-full text-[13px] font-medium border transition-colors ${
        active ? "bg-navy-900 text-white border-navy-900" : "bg-white text-gray-700 border-gray-200 hover:border-gray-400"
      }`}
    >
      {label}
      {count != null && <span className={`tabular-nums ${active ? "text-white/70" : "text-gray-500"}`}> {count.toLocaleString("en-IN")}</span>}
    </button>
  );
}

// Sync status + "Sync now". The backend syncs on its own every 15 minutes;
// this shows when it last did and lets an admin run one immediately.
function SyncBar({ onSynced }) {
  const { user } = useAuth();
  const [overview, setOverview] = useState(null);
  const [starting, setStarting] = useState(false);
  const [message, setMessage] = useState(null); // { type, text }
  const [showRuns, setShowRuns] = useState(false);
  const lastSuccessId = useRef(null);
  const syncedRef = useRef(onSynced);
  useEffect(() => {
    syncedRef.current = onSynced;
  }, [onSynced]);

  const load = useCallback(async () => {
    try {
      const o = await apiFetch("/admin/marg-bills-sync/status");
      setOverview(o);
      // A run finished since the last poll (ours or the schedule's) —
      // refresh the list so new bills appear.
      const id = o.last_success?.id ?? null;
      if (lastSuccessId.current !== null && id !== lastSuccessId.current) syncedRef.current?.();
      lastSuccessId.current = id;
      return o;
    } catch {
      return null;
    }
  }, []);

  // Poll fast while a run is in flight, slowly otherwise (so the page picks
  // up the scheduled sync without a reload).
  const running = !!overview?.active_run;
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    const t = setInterval(load, running ? 2000 : 60000);
    return () => clearInterval(t);
  }, [load, running]);

  const syncNow = async () => {
    setStarting(true);
    setMessage(null);
    try {
      await apiFetch("/admin/marg-bills-sync/trigger", { method: "POST", body: "{}" });
    } catch (err) {
      let alreadyRunning = false;
      try {
        alreadyRunning = !!JSON.parse(err.message)?.already_running;
      } catch {
        /* not a JSON conflict body */
      }
      if (!alreadyRunning) setMessage({ type: "error", text: err.message || "Could not start sync" });
    } finally {
      await load();
      setStarting(false);
    }
  };

  const last = overview?.last_success;
  const lastRun = overview?.recent_runs?.[0];
  const lastFailed = lastRun && lastRun.status === "failed";

  return (
    <div className="flex flex-col items-end gap-1.5 text-right">
      <div className="flex items-center gap-3">
        <div className="text-[12px] text-gray-600 leading-snug">
          {running ? (
            <span className="text-gray-800 font-medium">Syncing from Marg...</span>
          ) : last ? (
            <>
              Last synced <span className="text-gray-800 font-medium">{fmtTime(last.finished_at)}</span>
              {(last.bills_new > 0 || last.bills_changed > 0 || last.items_deleted > 0) && (
                <span className="text-gray-400">
                  {" "}({[
                    last.bills_new > 0 && `${last.bills_new} new`,
                    last.bills_changed > 0 && `${last.bills_changed} changed`,
                    last.bills_deleted > 0 && `${last.bills_deleted} removed`,
                  ].filter(Boolean).join(", ") || "lines updated"})
                </span>
              )}
            </>
          ) : (
            "Never synced"
          )}
          <div className="text-gray-500">
            {overview?.schedule_enabled
              ? `Auto-sync every ${overview.interval_minutes} min · next ${new Date(overview.next_run_at).toLocaleTimeString("en-IN", { timeStyle: "short", timeZone: "Asia/Kolkata" })}`
              : "Auto-sync is off on this server"}
            {overview && ` · ${overview.bills.toLocaleString("en-IN")} bills, ${overview.items.toLocaleString("en-IN")} lines`}
          </div>
        </div>
        {(user?.role === "admin" || (user?.permissions || []).includes("marg_bills_sync")) && (
          <button
            onClick={syncNow}
            disabled={running || starting}
            className="h-8 flex items-center gap-1.5 px-3 bg-white border border-gray-300 text-gray-800 rounded-lg text-[13px] font-medium hover:bg-gray-50 disabled:opacity-60 disabled:cursor-not-allowed"
          >
            <svg className={`w-4 h-4 ${running || starting ? "animate-spin" : ""}`} fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99" />
            </svg>
            {running || starting ? "Syncing..." : "Sync now"}
          </button>
        )}
      </div>
      {lastFailed && !running && (
        <p className="text-xs text-red-600 max-w-md">Last sync failed: {lastRun.error}</p>
      )}
      {message && <p className={`text-xs ${message.type === "error" ? "text-red-600" : "text-gray-600"}`}>{message.text}</p>}
      {overview?.recent_runs?.length > 0 && (
        <button onClick={() => setShowRuns((s) => !s)} className="text-xs text-gray-400 hover:text-gray-700 underline">
          {showRuns ? "Hide sync history" : "Sync history"}
        </button>
      )}
      {showRuns && (
        <div className="bg-white border border-gray-200 rounded-lg overflow-hidden text-xs text-left">
          <table>
            <thead className="bg-gray-50 text-gray-500">
              <tr>
                <th className="px-3 py-1.5">Started</th>
                <th className="px-3 py-1.5">By</th>
                <th className="px-3 py-1.5">Status</th>
                <th className="px-3 py-1.5 text-right">Bills new / changed / removed</th>
                <th className="px-3 py-1.5 text-right">Lines new / changed / removed</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {overview.recent_runs.map((r) => (
                <tr key={r.id} title={r.error || r.warning || ""}>
                  <td className="px-3 py-1.5 text-gray-700 whitespace-nowrap">{fmtTime(r.started_at)}</td>
                  <td className="px-3 py-1.5 text-gray-500 whitespace-nowrap" title={r.datetime_from ? `Changes since ${r.datetime_from}` : "The whole year"}>
                    {r.trigger_source} · {r.datetime_from ? "quick" : "full"}
                  </td>
                  <td className={`px-3 py-1.5 ${r.status === "failed" ? "text-red-600" : r.status === "running" ? "text-blue-600" : "text-green-700"}`}>
                    {r.status}
                  </td>
                  <td className="px-3 py-1.5 text-right text-gray-600">{r.bills_new} / {r.bills_changed} / {r.bills_deleted}</td>
                  <td className="px-3 py-1.5 text-right text-gray-600">{r.items_new} / {r.items_changed} / {r.items_deleted}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
