"use client";

// Which products one partner sees, and changing it: hide a normal product from
// them, or give them an exclusive product (a product is made exclusive on its
// own page). Used on Products › Visibility and on the partner's Products tab.
// Every rule is stored by partner id and product id, so renaming either never
// changes who sees what. Backend: GET/PUT/DELETE
// /admin/partners/{id}/product-access[/{productId}], product search on
// GET /admin/products.

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ChevronDown, Eye, EyeOff, Lock, Plus, Search, Undo2, X } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Btn, cardCls } from "@/components/admin/ui/kit";

export default function PartnerVisibility({ partnerId, partnerName, say, onChanged }) {
  const { user } = useAuth();
  const canEdit = user?.role === "admin" || (user?.permissions || []).includes("products_edit");
  const [rules, setRules] = useState(null);
  const [failed, setFailed] = useState("");
  const [busy, setBusy] = useState(null);
  const [q, setQ] = useState("");
  const [found, setFound] = useState(null);
  const [showOld, setShowOld] = useState(false);
  const who = partnerName || "this partner";

  const load = useCallback(
    () =>
      apiFetch(`/admin/partners/${partnerId}/product-access`)
        .then((d) => setRules(Array.isArray(d) ? d : []))
        .catch((e) => setFailed(e.message || "Could not load")),
    [partnerId],
  );
  useEffect(() => {
    load();
  }, [load]);

  // product search, for adding
  useEffect(() => {
    const s = q.trim();
    if (!s) return;
    let off = false;
    const t = setTimeout(() => {
      apiFetch(`/admin/products?search=${encodeURIComponent(s)}&limit=10&name_only=true`)
        .then((d) => !off && setFound(d?.products || []))
        .catch(() => !off && setFound([]));
    }, 250);
    return () => {
      off = true;
      clearTimeout(t);
    };
  }, [q]);

  const change = async (productId, access, msg) => {
    setBusy(productId);
    try {
      await apiFetch(`/admin/partners/${partnerId}/product-access/${productId}`, {
        method: access ? "PUT" : "DELETE",
        ...(access && { body: JSON.stringify({ access }) }),
      });
      await load();
      onChanged?.();
      say?.(msg);
    } catch (e) {
      say?.(e.message || "Could not save it", true);
    } finally {
      setBusy(null);
    }
  };

  const ruleFor = useMemo(() => new Map((rules || []).map((r) => [r.product_id, r])), [rules]);
  const hidden = (rules || []).filter((r) => !r.exclusive && r.access === "hidden");
  const exclusive = (rules || []).filter((r) => r.exclusive && r.access === "allowed");
  // left over from a product switching between normal and exclusive
  const noEffect = (rules || []).filter((r) => (r.exclusive && r.access === "hidden") || (!r.exclusive && r.access === "allowed"));

  if (failed) return <div className={`${cardCls} p-5 text-[14px] text-red-600`}>{failed}</div>;

  return (
    <div className="space-y-4">
      {canEdit && (
        <section className={`${cardCls} p-4`}>
          <div className="relative">
            <Search className="size-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input value={q} onChange={(e) => { setQ(e.target.value); if (!e.target.value.trim()) setFound(null); }}
              placeholder={`Find a product to hide from ${who}, or to give them`}
              className="h-11 w-full pl-9 pr-9 rounded-xl border border-gray-300 bg-white text-[14px] focus:outline-none focus:ring-4 focus:ring-indigo-100 focus:border-indigo-500" />
            {q && <button type="button" onClick={() => { setQ(""); setFound(null); }} className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-gray-700" aria-label="Clear"><X className="size-4" /></button>}
          </div>
          {found && q.trim() && (
            found.length === 0 ? (
              <p className="mt-3 text-[13px] text-gray-500">No product matches.</p>
            ) : (
              <ul className="mt-2 divide-y divide-gray-100">
                {found.map((p) => {
                  const r = ruleFor.get(p.id);
                  const isHidden = !p.exclusive && r?.access === "hidden";
                  const isGiven = p.exclusive && r?.access === "allowed";
                  return (
                    <li key={p.id} className="flex items-center gap-3 py-2">
                      <span className="flex-1 min-w-0 text-[14px] text-gray-900 truncate">{p.name}</span>
                      {p.exclusive && <ExclusiveTag />}
                      {isHidden ? (
                        <span className="text-[13px] text-red-700 inline-flex items-center gap-1"><EyeOff className="size-3.5" /> Hidden from them</span>
                      ) : isGiven ? (
                        <span className="text-[13px] text-emerald-700 inline-flex items-center gap-1"><Eye className="size-3.5" /> They see it</span>
                      ) : p.exclusive ? (
                        <Btn size="sm" variant="primary" icon={Plus} busy={busy === p.id} onClick={() => change(p.id, "allowed", `${p.name}: ${who} can see it now.`)}>Give them</Btn>
                      ) : (
                        <Btn size="sm" variant="danger" icon={EyeOff} busy={busy === p.id} onClick={() => change(p.id, "hidden", `${p.name} is hidden from ${who}.`)}>Hide from them</Btn>
                      )}
                    </li>
                  );
                })}
              </ul>
            )
          )}
          {!q && <p className="mt-2 text-[12px] text-gray-500">Normal products can be hidden from them. Exclusive products (set on the product&apos;s own page) can be given to them.</p>}
        </section>
      )}

      <div className="grid gap-4 md:grid-cols-2 items-start">
        <RuleList title="Hidden from them" icon={EyeOff} tone="text-red-700" rows={hidden} loading={!rules}
          empty="Nothing hidden: they see the whole catalogue." canEdit={canEdit} busy={busy}
          action={{ label: "Show again", icon: Undo2, run: (r) => change(r.product_id, null, `${r.name} shows for ${who} again.`) }} />
        <RuleList title="Exclusive to them" icon={Lock} tone="text-emerald-700" rows={exclusive} loading={!rules}
          empty="No exclusive products." canEdit={canEdit} busy={busy}
          action={{ label: "Take away", icon: X, run: (r) => change(r.product_id, null, `${r.name} no longer shows for ${who}.`) }} />
      </div>

      {noEffect.length > 0 && (
        <section className={`${cardCls} px-5 py-3`}>
          <button type="button" onClick={() => setShowOld(!showOld)} className="w-full flex items-center justify-between text-left">
            <span className="text-[14px] font-medium text-gray-700">{noEffect.length} old rule{noEffect.length === 1 ? "" : "s"} with no effect</span>
            <ChevronDown className={`size-4 text-gray-400 transition-transform ${showOld ? "rotate-180" : ""}`} />
          </button>
          {showOld && (
            <>
              <p className="mt-1 text-[12px] text-gray-500">Left from a product switched between normal and exclusive. They change nothing now, and work again if it&apos;s switched back.</p>
              <ul className="mt-2 divide-y divide-gray-100">
                {noEffect.map((r) => (
                  <li key={r.product_id} className="flex items-center gap-3 py-2">
                    <Link href={`/panel/products/${r.product_id}`} className="flex-1 min-w-0 truncate text-[14px] text-gray-600 hover:text-indigo-700">{r.name}</Link>
                    {canEdit && <Btn size="sm" variant="ghost" busy={busy === r.product_id} onClick={() => change(r.product_id, null, "Old rule removed.")}>Remove</Btn>}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}
    </div>
  );
}

function RuleList({ title, icon: Icon, tone, rows, loading, empty, canEdit, busy, action }) {
  return (
    <section className={cardCls}>
      <header className="px-5 pt-4 pb-2 flex items-center gap-2">
        <Icon className={`size-4 ${tone}`} />
        <h3 className="text-[15px] font-semibold text-gray-900">{title}</h3>
        {!loading && <span className="ml-auto text-[13px] text-gray-500 tabular-nums">{rows.length}</span>}
      </header>
      {loading ? (
        <div className="mx-5 mb-5 h-16 rounded-lg bg-gray-50 animate-pulse" />
      ) : rows.length === 0 ? (
        <p className="px-5 pb-5 text-[13px] text-gray-500">{empty}</p>
      ) : (
        <ul className="divide-y divide-gray-100 border-t border-gray-100">
          {rows.map((r) => (
            <li key={r.product_id} className="group flex items-center gap-3 px-5 py-2.5">
              <Link href={`/panel/products/${r.product_id}`} className="flex-1 min-w-0 truncate text-[14px] text-gray-900 hover:text-indigo-700">{r.name}</Link>
              {canEdit && (
                <Btn size="sm" variant="ghost" icon={action.icon} busy={busy === r.product_id} onClick={() => action.run(r)}
                  className="sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100">{action.label}</Btn>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ExclusiveTag() {
  return <span className="shrink-0 inline-flex items-center gap-0.5 h-5 px-1.5 rounded-full bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200 text-[11px] font-semibold"><Lock className="size-3" /> Exclusive</span>;
}
