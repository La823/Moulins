"use client";

// Products › Visibility (was /panel/product-visibility): which products each
// partner sees. Partners on the left (search, "with changes" first), the chosen
// one's hidden and exclusive products on the right, changed in place.
// ?partner=<id> opens one. Backend: GET /admin/product-access/partners.

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowRight, Eye, MousePointerClick } from "lucide-react";
import { apiFetch } from "@/lib/api";
import PageHeader from "@/components/admin/ui/PageHeader";
import ProductsSections from "@/components/admin/products/ProductsSections";
import PartnerVisibility from "@/components/admin/partners/PartnerVisibility";
import { Empty, SearchBox, Segmented, cardCls, useToast } from "@/components/admin/ui/kit";

const nice = (s) => (!s || s !== s.toUpperCase() ? s : s.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase()));

export default function Page() {
  return (
    <Suspense fallback={null}>
      <Visibility />
    </Suspense>
  );
}

function Visibility() {
  const params = useSearchParams();
  const [partners, setPartners] = useState(null);
  const [failed, setFailed] = useState("");
  const [q, setQ] = useState("");
  const [only, setOnly] = useState("all");
  const [picked, setPicked] = useState(params.get("partner"));
  const [toast, say] = useToast();

  const load = useCallback(
    () =>
      apiFetch("/admin/product-access/partners")
        .then((d) => setPartners(Array.isArray(d) ? d : []))
        .catch((e) => setFailed(e.message || "Could not load the partners")),
    [],
  );
  useEffect(() => {
    load();
  }, [load]);

  const pick = (id) => {
    setPicked(id);
    const u = new URL(window.location.href);
    u.searchParams.set("partner", id);
    window.history.replaceState(window.history.state, "", u);
  };

  const changed = (p) => p.hidden_count + p.allowed_count > 0;
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (partners || [])
      .filter((p) => only === "all" || changed(p))
      .filter((p) => !s || p.name.toLowerCase().includes(s) || (p.phone_number || "").includes(s))
      .sort((a, b) => Number(changed(b)) - Number(changed(a)) || a.name.localeCompare(b.name));
  }, [partners, q, only]);
  const withChanges = (partners || []).filter(changed).length;
  const sel = (partners || []).find((p) => p.partner_id === picked) || null;

  return (
    <>
      <PageHeader
        above={<ProductsSections here="/panel/products/visibility" />}
        icon={Eye}
        title="Visibility"
        subtitle="Hide products from a partner, or give a partner products nobody else sees."
      />

      {failed ? (
        <div className={cardCls}><Empty icon={Eye} title="Couldn't load this">{failed}</Empty></div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[21rem_minmax(0,1fr)] items-start">
          <aside className={`${cardCls} overflow-hidden lg:sticky lg:top-4`}>
            <div className="p-3 border-b border-gray-100 space-y-2">
              <SearchBox value={q} onChange={setQ} placeholder="Find a partner" />
              <Segmented size="sm" value={only} onChange={setOnly}
                options={[["all", "All", partners?.length], ["changed", "With changes", withChanges]]} />
            </div>
            <ul className="max-h-[66vh] overflow-y-auto divide-y divide-gray-50">
              {!partners ? (
                Array.from({ length: 8 }).map((_, i) => <li key={i} className="h-12 mx-3 my-1 rounded bg-gray-50 animate-pulse" />)
              ) : shown.length === 0 ? (
                <li className="p-4 text-[13px] text-gray-500">No partner matches.</li>
              ) : (
                shown.map((p) => {
                  const on = p.partner_id === picked;
                  return (
                    <li key={p.partner_id}>
                      <button type="button" onClick={() => pick(p.partner_id)}
                        className={`w-full text-left px-4 py-2.5 flex items-center gap-2 transition-colors ${on ? "bg-navy-900 text-white" : "hover:bg-gray-50"}`}>
                        <span className="flex-1 min-w-0">
                          <span className={`block text-[14px] truncate ${on ? "font-medium" : "text-gray-900"}`}>{nice(p.name)}</span>
                          <span className={`block text-[12px] tabular-nums ${on ? "text-white/60" : "text-gray-500"}`}>{p.phone_number}</span>
                        </span>
                        {p.hidden_count > 0 && <Count n={p.hidden_count} word="hidden" on={on} tone="bg-red-50 text-red-700 ring-red-200" />}
                        {p.allowed_count > 0 && <Count n={p.allowed_count} word="exclusive" on={on} tone="bg-emerald-50 text-emerald-700 ring-emerald-200" />}
                      </button>
                    </li>
                  );
                })
              )}
            </ul>
          </aside>

          {sel ? (
            <div className="space-y-4">
              <div className={`${cardCls} px-5 py-4 flex flex-wrap items-center justify-between gap-3`}>
                <div className="min-w-0">
                  <h3 className="text-[18px] font-semibold text-gray-900 truncate">{nice(sel.name)}</h3>
                  <p className="text-[13px] text-gray-500 tabular-nums">{sel.phone_number}</p>
                </div>
                <Link href={`/panel/users/${sel.partner_id}`} className="inline-flex items-center gap-1 text-[14px] font-medium text-indigo-700 hover:underline">
                  Partner page <ArrowRight className="size-4" />
                </Link>
              </div>
              <PartnerVisibility key={sel.partner_id} partnerId={sel.partner_id} partnerName={nice(sel.name)} say={say} onChanged={load} />
            </div>
          ) : (
            <div className="rounded-2xl border-2 border-dashed border-stone-300 py-16 px-6 text-center">
              <MousePointerClick className="size-6 mx-auto text-gray-400" />
              <p className="mt-2 text-[15px] font-medium text-gray-800">Pick a partner</p>
              <p className="text-[13px] text-gray-500">See which products are hidden from them or exclusive to them, and change it.</p>
            </div>
          )}
        </div>
      )}
      {toast}
    </>
  );
}

function Count({ n, word, on, tone }) {
  return (
    <span className={`shrink-0 h-5 px-1.5 inline-flex items-center rounded-full text-[11px] font-semibold tabular-nums ${on ? "bg-white/15 text-white" : `ring-1 ring-inset ${tone}`}`} title={`${n} ${word}`}>
      {n} {word}
    </span>
  );
}
