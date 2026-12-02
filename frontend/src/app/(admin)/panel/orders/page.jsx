"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowDown, ArrowRight, ArrowUp, ChevronLeft, ChevronRight, CircleAlert, ClipboardList, FilePen, Headset, Hourglass, PackageOpen, Plus,
  Receipt, ShoppingCart, Sun, TriangleAlert, Users, X,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import PackerPicker from "@/components/admin/orders/PackerPicker";
import { NEXT_ORDER_STATUS, ORDER_STATUS, ORDER_STATUSES } from "@/components/admin/orders/status";
import PageHeader, { bandBtn, bandGhostBtn } from "@/components/admin/ui/PageHeader";
import { Btn, Chip, DateRangeButton, Empty, Money, SearchBox, Segmented, StatCard, StatusBadge, cardCls, thCls, useToast } from "@/components/admin/ui/kit";
import { ago, fmtWhen, inrShort, today } from "@/lib/format";

// All orders (staff): partners' orders from the app and ones staff placed for
// them. Tabs by status with counts, summary cards that filter (pending,
// rates missing, not in Marg, in packing, today), search by partner, phone,
// Marg order no. or order id, a date range, and the next status one click
// away on each row (sending to packing first asks who packs it).
// Backend: GET /admin/orders (+ ?from&to&flag) and /admin/orders/summary.

const LIMIT = 20;
const FLAGS = { rates_missing: "Rates missing", not_in_marg: "Not in Marg" };

// who placed it, when not the partner themselves
const PLACED_BY = {
  staff: { icon: Headset, label: "Placed by staff", cls: "bg-sky-50 text-sky-800 ring-sky-200" },
  team: { icon: Users, label: "Placed by a team member", cls: "bg-violet-50 text-violet-800 ring-violet-200" },
};

export default function AdminOrdersPage() {
  return (
    <Suspense fallback={null}>
      <OrdersPage />
    </Suspense>
  );
}

function OrdersPage() {
  const router = useRouter();
  const { user } = useAuth();
  const canPack = user?.role === "admin" || (user?.permissions || []).includes("packing_edit");
  const params = useSearchParams();
  // filters start from the address, so links like the dashboard's "View all"
  // land pre-filtered (?status=pending, ?flag=not_in_marg)
  const [status, setStatus] = useState(params.get("status") || "");
  const [flag, setFlag] = useState(FLAGS[params.get("flag")] ? params.get("flag") : "");
  const [range, setRange] = useState({ from: "", to: "" });
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("newest");
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null); // { orders, total, total_pages }
  const [summary, setSummary] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [packingFor, setPackingFor] = useState(null); // order waiting for a packer
  const [reload, setReload] = useState(0);
  const [toast, say] = useToast();

  // search as you type
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  // a new filter starts again from page 1
  const filter = (fn) => {
    fn();
    setPage(1);
  };

  useEffect(() => {
    let off = false;
    const qs = new URLSearchParams({ page: String(page), limit: String(LIMIT), sort });
    if (status) qs.set("status", status);
    if (search) qs.set("search", search);
    if (flag) qs.set("flag", flag);
    if (range.from) qs.set("from", range.from);
    if (range.to) qs.set("to", range.to);
    apiFetch(`/admin/orders?${qs}`)
      .then((d) => !off && setData(d))
      .catch((e) => !off && say(e.message || "Could not load orders", true));
    return () => {
      off = true;
    };
  }, [page, status, search, flag, range, sort, reload, say]);

  useEffect(() => {
    apiFetch("/admin/orders/summary").then(setSummary).catch(() => {});
  }, [reload]);

  // Moves an order on; sending to packing first asks who packs it.
  const setOrderStatus = async (o, next, packer) => {
    if (next === "packing" && o.status !== "packing" && packer === undefined) return setPackingFor(o);
    setBusyId(o.id);
    try {
      await apiFetch(`/admin/orders/${o.id}/status`, {
        method: "PUT",
        body: JSON.stringify({ status: next, ...(packer ? { packing_assignee: packer } : {}) }),
      });
      setPackingFor(null);
      say(`${o.user_name || "Order"} → ${ORDER_STATUS[next].label}. The partner is told.`);
      setReload((n) => n + 1);
    } catch (e) {
      say(`Could not change the status: ${e.message || "error"}`, true);
    } finally {
      setBusyId(null);
    }
  };

  const counts = summary?.status_counts || {};
  const orders = data?.orders || [];
  const total = data?.total || 0;
  const pages = data?.total_pages || 1;
  const filtered = !!(status || search || flag || range.from || range.to);
  const isToday = range.from === today() && range.to === today();
  const clearAll = () => filter(() => {
    setStatus("");
    setFlag("");
    setRange({ from: "", to: "" });
    setSearchInput("");
    setSearch("");
  });

  return (
    <>
      <PageHeader
        icon={ShoppingCart}
        title="Orders"
        subtitle="Partners' orders from the app and the ones staff place for them, from pending to delivered."
        actions={
          <>
            {canPack && (
              <button type="button" onClick={() => router.push("/panel/packing")} className={bandGhostBtn(false)}>
                <PackageOpen className="size-4" /> Packing
              </button>
            )}
            <button type="button" onClick={() => router.push("/panel/orders/drafts")} className={bandGhostBtn(false)}>
              <FilePen className="size-4" /> Unfinished orders
            </button>
            <button type="button" onClick={() => router.push("/panel/orders/new")} className={bandBtn(false)}>
              <Plus className="size-4" /> Create order
            </button>
          </>
        }
        tabs={[
          { k: "", label: "All", count: summary?.total },
          ...ORDER_STATUSES.map((k) => ({ k, label: ORDER_STATUS[k].label, icon: ORDER_STATUS[k].icon, count: counts[k] })),
        ]}
        active={status}
        onTab={(k) => filter(() => setStatus(k))}
      />

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-5">
        <StatCard icon={Hourglass} tone="amber" label="To confirm" value={summary ? String(counts.pending || 0) : "…"} sub="pending orders"
          onClick={() => filter(() => { setStatus("pending"); setFlag(""); })} active={status === "pending" && !flag} />
        <StatCard icon={CircleAlert} tone="red" label="Rates missing" value={summary ? String(summary.rates_missing) : "…"} sub="open orders with an unpriced line"
          onClick={() => filter(() => { setFlag("rates_missing"); setStatus(""); })} active={flag === "rates_missing"} />
        <StatCard icon={Receipt} tone="indigo" label="Not in Marg" value={summary ? String(summary.not_in_marg) : "…"} sub="confirmed to packed, not sent"
          onClick={() => filter(() => { setFlag("not_in_marg"); setStatus(""); })} active={flag === "not_in_marg"} />
        <StatCard icon={PackageOpen} tone="sky" label="In packing" value={summary ? String(counts.packing || 0) : "…"} sub="sent to packing"
          onClick={() => filter(() => { setStatus("packing"); setFlag(""); })} active={status === "packing" && !flag} />
        <StatCard icon={Sun} tone="gray" label="Today" value={summary ? String(summary.today_count) : "…"} sub={summary && `${inrShort(summary.today_total)} priced so far`}
          onClick={() => filter(() => setRange(isToday ? { from: "", to: "" } : { from: today(), to: today() }))} active={isToday} />
      </div>

      <div className={cardCls}>
        <div className="px-4 py-3 border-b border-gray-100 flex flex-wrap items-center gap-2.5">
          <SearchBox value={searchInput} onChange={setSearchInput} placeholder="Search partner, phone, Marg no. or order ID" className="w-full sm:w-96" />
          <DateRangeButton label="Placed" from={range.from} to={range.to} onChange={(a, b) => filter(() => setRange({ from: a, to: b }))} />
          <Segmented size="sm" value={sort} onChange={(v) => filter(() => setSort(v))}
            options={[["newest", "Newest", null, ArrowDown], ["oldest", "Oldest", null, ArrowUp]]} />
          {flag && <Chip onRemove={() => filter(() => setFlag(""))}>{FLAGS[flag]}</Chip>}
          {filtered && (
            <button type="button" onClick={clearAll} className="text-[13px] text-gray-500 hover:text-gray-900 inline-flex items-center gap-1">
              <X className="size-3.5" /> Clear all
            </button>
          )}
          {data && <span className="ml-auto text-[13px] text-gray-500 tabular-nums">{total} order{total === 1 ? "" : "s"}</span>}
        </div>

        {!data ? (
          <div className="divide-y divide-gray-100">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="px-4 py-4 flex gap-6 animate-pulse">
                <div className="h-4 w-20 bg-gray-100 rounded" />
                <div className="h-4 w-48 bg-gray-100 rounded" />
                <div className="h-4 w-16 bg-gray-100 rounded ml-auto" />
              </div>
            ))}
          </div>
        ) : orders.length === 0 ? (
          <Empty icon={ClipboardList} title={filtered ? "No orders match" : "No orders yet"}>
            {filtered && (
              <button type="button" onClick={clearAll} className="underline underline-offset-2 hover:text-gray-900">Clear the filters</button>
            )}
          </Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-gray-50/80 border-b border-gray-100">
                <tr>
                  <th className={`${thCls} text-left`}>Order</th>
                  <th className={`${thCls} text-left`}>Partner</th>
                  <th className={`${thCls} text-left`}>Items</th>
                  <th className={`${thCls} text-right`}>Total</th>
                  <th className={`${thCls} text-left`}>Placed</th>
                  <th className={`${thCls} text-left`}>Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {orders.map((o) => (
                  <OrderRow key={o.id} o={o} busy={busyId === o.id} onOpen={() => router.push(`/panel/orders/${o.id}`)} onStatus={(s) => setOrderStatus(o, s)} />
                ))}
              </tbody>
            </table>
          </div>
        )}

        {data && pages > 1 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-gray-100 text-[13px] text-gray-500">
            <span className="tabular-nums">{(page - 1) * LIMIT + 1}–{Math.min(page * LIMIT, total)} of {total}</span>
            <div className="flex items-center gap-2">
              <Btn size="sm" icon={ChevronLeft} disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Btn>
              <span className="tabular-nums">Page {page} of {pages}</span>
              <Btn size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next <ChevronRight className="size-4" /></Btn>
            </div>
          </div>
        )}
      </div>

      {packingFor && (
        <PackerPicker
          busy={busyId === packingFor.id}
          onCancel={() => setPackingFor(null)}
          onConfirm={(packer) => setOrderStatus(packingFor, "packing", packer)}
        />
      )}
      {toast}
    </>
  );
}

function OrderRow({ o, busy, onOpen, onStatus }) {
  const by = PLACED_BY[o.placed_by];
  const next = NEXT_ORDER_STATUS[o.status];
  const items = o.item_count || 0;
  const unpriced = items - (o.priced_count ?? 0);
  return (
    <tr onClick={onOpen} className="group cursor-pointer hover:bg-gray-50/70">
      <td className="px-4 py-3 whitespace-nowrap" title={`Order ID ${o.id}`}>
        {o.marg_order_no ? (
          <span className="inline-flex items-center gap-1.5 font-semibold text-gray-900 tabular-nums">
            #{o.marg_order_no}
            {o.marg_changed_at && (
              <span title="Changed after it was sent to Marg" className="text-amber-600"><TriangleAlert className="size-3.5" /></span>
            )}
          </span>
        ) : (
          <span className="text-[13px] text-gray-400">Not in Marg</span>
        )}
      </td>
      <td className="px-4 py-3 max-w-72">
        <div className="font-medium text-gray-900 truncate">{o.user_name || "No name"}</div>
        <div className="flex items-center gap-1.5 text-[12px] text-gray-500 tabular-nums">
          {o.user_phone}
          {by && (
            <span title={`${by.label}${o.placed_by_name ? `: ${o.placed_by_name}` : ""}`}
              className={`inline-flex items-center gap-1 px-1.5 py-px rounded-full ring-1 ring-inset text-[11px] font-medium ${by.cls}`}>
              <by.icon className="size-3" /> {o.placed_by_name || (o.placed_by === "staff" ? "Staff" : "Team")}
            </span>
          )}
        </div>
      </td>
      <td className="px-4 py-3 whitespace-nowrap">
        <span className="text-gray-700 tabular-nums">{items} item{items === 1 ? "" : "s"}</span>
        {items > 0 && unpriced > 0 && (
          <span title={`${o.priced_count ?? 0} of ${items} lines have a rate`}
            className={`ml-2 inline-flex items-center gap-1 text-[12px] font-medium ${unpriced === items ? "text-gray-400" : "text-amber-700"}`}>
            <CircleAlert className="size-3.5" /> {unpriced === items ? "no rates" : `${unpriced} unpriced`}
          </span>
        )}
      </td>
      <td className="px-4 py-3 text-right">
        {o.order_total != null ? <Money v={o.order_total} className="font-medium text-gray-900" /> : <span className="text-gray-300">—</span>}
      </td>
      <td className="px-4 py-3 whitespace-nowrap text-gray-600" title={fmtWhen(o.created_at)}>{ago(o.created_at)}</td>
      <td className="px-4 py-2.5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-1.5">
          <StatusBadge s={o.status} map={ORDER_STATUS} size="sm" />
          {next && (
            <button type="button" onClick={() => onStatus(next)} disabled={busy}
              title={next === "packing" ? "Send to packing (asks who packs it)" : `Mark ${ORDER_STATUS[next].label.toLowerCase()}`}
              className="inline-flex items-center gap-1 h-6 px-2 rounded-full text-[12px] font-medium text-gray-500 border border-dashed border-gray-300 opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-navy-900 hover:border-navy-700 transition-opacity disabled:opacity-40">
              <ArrowRight className="size-3" /> {ORDER_STATUS[next].label}
            </button>
          )}
        </div>
      </td>
    </tr>
  );
}
