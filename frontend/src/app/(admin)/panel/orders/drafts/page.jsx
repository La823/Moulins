"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, FilePen, Play, Plus, RefreshCw, Trash2 } from "lucide-react";
import { apiFetch } from "@/lib/api";
import PageHeader, { bandBtn, bandGhostBtn } from "@/components/admin/ui/PageHeader";
import { Btn, Empty, IconBtn, SearchBox, cardCls, thCls } from "@/components/admin/ui/kit";

// Unfinished orders: staff orders being built on the new-order page that
// haven't been placed yet. The new-order page saves them as it goes and
// lists them too; this page is the same list on its own, for anyone to
// pick one up. Continue reopens it on the new-order page.

const when = (d) =>
  new Date(d).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

export default function OrderDraftsPage() {
  const router = useRouter();
  const [data, setData] = useState(null); // {list, at}
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let off = false;
    apiFetch("/admin/order-drafts")
      .then((d) => {
        if (off) return;
        setData({ list: d.drafts || [], at: Date.now() });
        setError("");
      })
      .catch((e) => !off && setError(e.message || "Could not load unfinished orders"));
    return () => {
      off = true;
    };
  }, [reload]);

  const ago = (d) => {
    const m = Math.round((data.at - new Date(d).getTime()) / 60000);
    if (m < 1) return "just now";
    if (m < 60) return `${m} min ago`;
    if (m < 24 * 60) return `${Math.round(m / 60)} h ago`;
    const days = Math.round(m / 1440);
    return `${days} day${days === 1 ? "" : "s"} ago`;
  };

  const discard = async (d) => {
    if (!window.confirm(`Discard the unfinished order for ${d.customer_name || d.customer_phone || "no customer"}?`)) return;
    try {
      await apiFetch(`/admin/order-drafts/${d.id}`, { method: "DELETE" });
      setReload((n) => n + 1);
    } catch (e) {
      setError(e.message || "Could not discard it");
    }
  };

  const needle = search.trim().toLowerCase();
  const list = (data?.list || []).filter(
    (d) => !needle || `${d.customer_name || ""} ${d.customer_phone || ""} ${d.created_by || ""} ${d.updated_by || ""}`.toLowerCase().includes(needle),
  );

  return (
    <>
      <PageHeader
        icon={FilePen}
        above={<Link href="/panel/orders" className="inline-flex items-center gap-1 text-[13px] text-white/60 hover:text-white"><ArrowLeft className="size-3.5" /> All orders</Link>}
        title="Unfinished orders"
        subtitle="Orders being built for customers that haven't been placed yet. They save themselves as they're built; placing one takes it off this list."
        actions={
          <>
            <button type="button" onClick={() => setReload((n) => n + 1)} className={bandGhostBtn(false)}>
              <RefreshCw className="size-4" /> Refresh
            </button>
            <button type="button" onClick={() => router.push("/panel/orders/new")} className={bandBtn(false)}>
              <Plus className="size-4" /> Create order
            </button>
          </>
        }
      />

      {error && <p className="mb-4 px-4 py-3 rounded-xl bg-red-50 ring-1 ring-inset ring-red-200 text-[14px] text-red-700">{error}</p>}

      <div className={cardCls}>
        <div className="px-4 py-3 border-b border-gray-100 flex flex-wrap items-center gap-2.5">
          <SearchBox value={search} onChange={setSearch} placeholder="Search customer, phone or staff name" className="w-full sm:w-96" />
          {data && <span className="ml-auto text-[13px] text-gray-500 tabular-nums">{data.list.length} unfinished</span>}
        </div>

        {!data ? (
          <div className="divide-y divide-gray-100">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="px-4 py-4 flex gap-6 animate-pulse">
                <div className="h-4 w-48 bg-gray-100 rounded" />
                <div className="h-4 w-24 bg-gray-100 rounded ml-auto" />
              </div>
            ))}
          </div>
        ) : list.length === 0 ? (
          <Empty icon={FilePen} title={data.list.length ? "No unfinished orders match" : "No unfinished orders"}>
            {data.list.length ? "Try another name." : "Every order started has been placed or discarded."}
          </Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-gray-50/80 border-b border-gray-100">
                <tr>
                  <th className={`${thCls} text-left`}>Customer</th>
                  <th className={`${thCls} text-right`}>Items</th>
                  <th className={`${thCls} text-left`}>Started</th>
                  <th className={`${thCls} text-left`}>Last changed</th>
                  <th className="w-40"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {list.map((d) => (
                  <tr key={d.id} className="hover:bg-gray-50/70">
                    <td className="px-4 py-3">
                      <div className="text-gray-900 font-medium">{d.customer_name || (d.customer_id ? "Unnamed" : "No customer yet")}</div>
                      {d.customer_phone && <div className="text-[12px] text-gray-500 tabular-nums">{d.customer_phone}</div>}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-gray-700">{d.item_count}</td>
                    <td className="px-4 py-3 text-gray-700" title={when(d.created_at)}>
                      {d.created_by || "staff"}
                    </td>
                    <td className="px-4 py-3 text-gray-700" title={when(d.updated_at)}>
                      {d.updated_by || d.created_by || "staff"} <span className="text-gray-500">· {ago(d.updated_at)}</span>
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <Btn size="sm" variant="primary" icon={Play} onClick={() => router.push(`/panel/orders/new?draft=${d.id}`)}>Continue</Btn>
                        <IconBtn icon={Trash2} tone="red" label="Discard this unfinished order" onClick={() => discard(d)} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
