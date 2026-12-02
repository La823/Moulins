"use client";

// Products › Licence types: the licence each product is sold under (Drug,
// Food, Cosmetic…) — how many products have each, with a link to them, and
// the list to add to, rename or remove from. A product's licence is set on
// its own page. Was /panel/licence-types. Backend:
// /admin/product-licence-types (+ /breakdown).

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, CircleAlert, Pencil, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { apiFetch } from "@/lib/api";
import PageHeader from "@/components/admin/ui/PageHeader";
import ProductsSections from "@/components/admin/products/ProductsSections";
import { ConfirmDialog } from "@/components/admin/products/ui";
import { Btn, Empty, IconBtn, cardCls, inputCls, useToast } from "@/components/admin/ui/kit";

const BAR = ["bg-sky-500", "bg-emerald-500", "bg-violet-500", "bg-rose-400", "bg-indigo-500"];

export default function LicenceTypes() {
  const [types, setTypes] = useState(null);
  const [breakdown, setBreakdown] = useState([]);
  const [failed, setFailed] = useState("");
  const [editing, setEditing] = useState(null); // id, or "new"
  const [ask, setAsk] = useState(null);
  const [toast, say] = useToast();

  const load = useCallback(
    () =>
      Promise.all([apiFetch("/admin/product-licence-types"), apiFetch("/admin/product-licence-types/breakdown").catch(() => [])])
        .then(([t, b]) => {
          setTypes(t || []);
          setBreakdown(b || []);
        })
        .catch((e) => setFailed(e.message || "Could not load the licence types")),
    [],
  );
  useEffect(() => {
    load();
  }, [load]);

  const save = async (t, d) => {
    const body = { name: d.name.trim(), description: d.description.trim() || null };
    try {
      if (t) await apiFetch(`/admin/product-licence-types/${t.id}`, { method: "PUT", body: JSON.stringify(body) });
      else await apiFetch("/admin/product-licence-types", { method: "POST", body: JSON.stringify(body) });
      setEditing(null);
      say(t ? `${body.name} saved.` : `${body.name} added.`);
      load();
    } catch (e) {
      say(e.message || "Could not save it", true);
    }
  };
  const askDelete = (t) =>
    setAsk({
      tone: "danger",
      title: `Delete ${t.name}?`,
      body: t.product_count
        ? `${t.product_count} product${t.product_count === 1 ? "" : "s"} will have no licence type. The products themselves are not deleted.`
        : "No product uses it.",
      confirm: "Delete",
      run: async () => {
        try {
          await apiFetch(`/admin/product-licence-types/${t.id}`, { method: "DELETE" });
          say(`${t.name} deleted.`);
          load();
        } catch (e) {
          say(e.message || "Could not delete it", true);
        }
      },
    });

  const total = breakdown.reduce((n, b) => n + b.product_count, 0);
  const none = breakdown.find((b) => b.id === null);
  const byId = Object.fromEntries(breakdown.filter((b) => b.id !== null).map((b) => [b.id, b]));

  return (
    <>
      <PageHeader
        above={<ProductsSections here="/panel/products/licences" />}
        icon={ShieldCheck}
        title="Licence types"
        subtitle="The licence each product is sold under. Set a product's licence on its own page."
      />

      {failed ? (
        <div className={cardCls}><Empty icon={CircleAlert} title="Couldn't load this">{failed}</Empty></div>
      ) : !types ? (
        <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3 animate-pulse">{[0, 1, 2].map((i) => <div key={i} className={`${cardCls} h-36`} />)}</div>
      ) : (
        <div className="max-w-5xl space-y-5">
          {/* the share bar */}
          {total > 0 && (
            <div className={`${cardCls} p-4`}>
              <div className="flex items-baseline justify-between mb-2">
                <span className="text-[13px] font-medium text-gray-500">All {total.toLocaleString("en-IN")} products</span>
                {none?.product_count > 0 && (
                  <Link href="/panel/products?licence_type=none" className="text-[13px] font-medium text-amber-700 hover:underline">
                    {none.product_count} without a licence type →
                  </Link>
                )}
              </div>
              <div className="flex h-3 rounded-full overflow-hidden bg-gray-100">
                {types.map((t, i) => {
                  const n = byId[t.id]?.product_count || 0;
                  return n ? <div key={t.id} className={BAR[i % BAR.length]} style={{ width: `${(n / total) * 100}%` }} title={`${t.name}: ${n}`} /> : null;
                })}
                {none?.product_count > 0 && <div className="bg-amber-300" style={{ width: `${(none.product_count / total) * 100}%` }} title={`No licence type: ${none.product_count}`} />}
              </div>
            </div>
          )}

          <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
            {types.map((t, i) => {
              const b = byId[t.id];
              const n = b?.product_count ?? t.product_count ?? 0;
              if (editing === t.id) return <TypeForm key={t.id} type={t} onSave={(d) => save(t, d)} onCancel={() => setEditing(null)} />;
              return (
                <div key={t.id} className={`${cardCls} p-4 flex flex-col`}>
                  <div className="flex items-start gap-2">
                    <span className={`mt-1.5 size-2.5 rounded-full shrink-0 ${BAR[i % BAR.length]}`} />
                    <div className="min-w-0 flex-1">
                      <div className="text-[16px] font-semibold text-gray-900">{t.name}</div>
                      {t.description && <p className="text-[13px] text-gray-600 leading-snug mt-0.5">{t.description}</p>}
                    </div>
                    <div className="flex -mr-1.5 -mt-1">
                      <IconBtn icon={Pencil} label={`Rename ${t.name}`} onClick={() => setEditing(t.id)} />
                      <IconBtn icon={Trash2} tone="red" label={`Delete ${t.name}`} onClick={() => askDelete(t)} />
                    </div>
                  </div>
                  <div className="mt-auto pt-4 flex items-end justify-between gap-2">
                    <div>
                      <div className="text-[26px] leading-none font-semibold tabular-nums text-gray-900">{n.toLocaleString("en-IN")}</div>
                      <div className="text-[12px] text-gray-500 mt-1">
                        products{total ? ` · ${Math.round((n / total) * 100)}%` : ""}
                        {b && b.active_count !== n && ` · ${b.active_count} active`}
                      </div>
                    </div>
                    {n > 0 && (
                      <Link href={`/panel/products?licence_type=${t.id}`} className="inline-flex items-center gap-1 text-[13px] font-medium text-indigo-700 hover:underline">
                        See them <ArrowRight className="size-3.5" />
                      </Link>
                    )}
                  </div>
                </div>
              );
            })}
            {editing === "new" ? (
              <TypeForm onSave={(d) => save(null, d)} onCancel={() => setEditing(null)} />
            ) : (
              <button type="button" onClick={() => setEditing("new")}
                className="rounded-2xl border-2 border-dashed border-stone-300 text-gray-500 hover:text-gray-800 hover:border-gray-400 hover:bg-white/60 flex items-center justify-center gap-2 min-h-36 text-[14px] font-medium transition-colors">
                <Plus className="size-4" /> Add a licence type
              </button>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog ask={ask} onClose={() => setAsk(null)} />
      {toast}
    </>
  );
}

function TypeForm({ type, onSave, onCancel }) {
  const [d, setD] = useState({ name: type?.name || "", description: type?.description || "" });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    await onSave(d);
    setBusy(false);
  };
  return (
    <div className={`${cardCls} p-4 space-y-2.5 ring-2 ring-indigo-200`}>
      <input value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder="e.g. Medical Device" aria-label="Name" autoFocus className={inputCls}
        onKeyDown={(e) => e.key === "Enter" && d.name.trim() && save()} />
      <textarea value={d.description} onChange={(e) => setD({ ...d, description: e.target.value })} rows={2} placeholder="What it covers (optional)" aria-label="Description"
        className={`${inputCls} h-auto py-2 text-[13px]`} />
      <div className="flex justify-end gap-2 pt-1">
        <Btn size="sm" onClick={onCancel}>Cancel</Btn>
        <Btn size="sm" variant="primary" busy={busy} disabled={!d.name.trim()} onClick={save}>{type ? "Save" : "Add"}</Btn>
      </div>
    </div>
  );
}
