"use client";

// Marg Products (staff): Marg's product master as last synced, one row per
// product with its batches folded underneath. The whole master loads at once
// (GET /admin/marg-products?all=1, about a thousand products), so search runs
// as you type and the tabs, cards and filters need no reloads. Tabs: All ·
// Not in catalogue · In catalogue. Cards that filter: in stock but not in the
// catalogue (products to create), batches expiring within 6 months with
// stock, catalogue products out of stock. Each row says whether it is in
// the catalogue (open it) or offers Create product.

import { Fragment, Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowDown, ArrowRight, ArrowUp, ArrowUpDown, Boxes, CalendarClock, ChevronDown, ChevronLeft, ChevronRight, CircleCheck, PackageX, Plus,
  RefreshCw, Warehouse,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import PageHeader, { bandGhostBtn } from "@/components/admin/ui/PageHeader";
import { Btn, Chip, Empty, Money, SearchBox, Segmented, StatCard, cardCls, thCls, useToast } from "@/components/admin/ui/kit";
import { fmtExp, monthsLeft } from "@/components/admin/products/ui";
import MargSyncButton from "@/components/admin/MargSyncButton";
import CreateProductFromMargProductModal from "@/components/admin/CreateProductFromMargProductModal";

const PER_PAGE = 50;
// Marg's raw YYYYMMDD expiry → YYYY-MM-DD
const iso = (raw) => {
  const t = (raw || "").trim();
  return t.length === 8 ? `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}` : null;
};
const live = (p) => p.batches.filter((b) => !b.is_deleted);
// the earliest expiry among batches with stock
const nearestExp = (p) => live(p).filter((b) => Number(b.stock) > 0).map((b) => iso(b.exp)).filter(Boolean).sort()[0] || null;

const CARDS = {
  to_create: { label: "In stock, not in catalogue", icon: Plus, tone: "indigo", sub: "products to create", test: (p) => !p.linked_product_id && p.total_stock > 0 },
  expiring: { label: "Expiring < 6 months", icon: CalendarClock, tone: "red", sub: "with stock", test: (p) => { const e = nearestExp(p); return e != null && monthsLeft(e) < 6; } },
  out: { label: "Catalogue, out of stock", icon: PackageX, tone: "amber", sub: "no stock in Marg", test: (p) => p.linked_product_id && !(p.total_stock > 0) },
};
const SORTS = {
  name: (p) => p.name.toLowerCase(),
  base_code: (p) => p.base_code,
  mrp: (p) => p.mrp ?? -1,
  stock: (p) => p.total_stock ?? -1,
  expiry: (p) => nearestExp(p) || "9999",
};
const companyShort = (c) => (c || "").replace(/ PHARMACEUTICALS PVT LTD$/i, "").trim() || "—";

export default function MargProductsPage() {
  return (
    <Suspense fallback={null}>
      <MargProducts />
    </Suspense>
  );
}

function MargProducts() {
  const router = useRouter();
  const params = useSearchParams();
  const [rows, setRows] = useState(null);
  const [failed, setFailed] = useState("");
  const [reload, setReload] = useState(0);
  const [tab, setTab] = useState(params.get("tab") || "");
  const [q, setQ] = useState(params.get("q") || "");
  const [company, setCompany] = useState(params.get("company") || "");
  const [stock, setStock] = useState(params.get("stock") || "");
  const [card, setCard] = useState(params.get("card") || "");
  const [showDeleted, setShowDeleted] = useState(false);
  const [sort, setSort] = useState({ key: "name", dir: 1 });
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(() => new Set());
  const [creating, setCreating] = useState(null);
  const [syncOpen, setSyncOpen] = useState(false);
  const [toast, say] = useToast();

  useEffect(() => {
    let off = false;
    apiFetch("/admin/marg-products?all=1")
      .then((d) => !off && setRows(d.products || []))
      .catch((e) => !off && setFailed(e.message || "Could not load the Marg products"));
    return () => {
      off = true;
    };
  }, [reload]);

  useEffect(() => {
    const qs = new URLSearchParams();
    if (tab) qs.set("tab", tab);
    if (q) qs.set("q", q);
    if (company) qs.set("company", company);
    if (stock) qs.set("stock", stock);
    if (card) qs.set("card", card);
    const s = qs.toString();
    window.history.replaceState(null, "", s ? `?${s}` : window.location.pathname);
  }, [tab, q, company, stock, card]);

  const all = useMemo(() => (rows || []).filter((p) => showDeleted || !p.is_deleted), [rows, showDeleted]);
  const companies = useMemo(() => {
    const n = {};
    for (const p of all) n[p.company || ""] = (n[p.company || ""] || 0) + 1;
    return Object.entries(n).filter(([c]) => c).sort((a, b) => b[1] - a[1]);
  }, [all]);
  const inTab = useMemo(() => all.filter((p) => (tab === "new" ? !p.linked_product_id : tab === "linked" ? !!p.linked_product_id : true)), [all, tab]);
  const shown = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const out = inTab.filter((p) => {
      if (words.length) {
        const hay = `${p.name} ${p.base_code} ${p.salt || ""} ${p.batches.map((b) => b.curbatch).join(" ")}`.toLowerCase();
        if (!words.every((w) => hay.includes(w))) return false;
      }
      if (company && p.company !== company) return false;
      if (stock === "in" && !(p.total_stock > 0)) return false;
      if (stock === "out" && p.total_stock > 0) return false;
      if (card && !CARDS[card].test(p)) return false;
      return true;
    });
    const key = SORTS[sort.key];
    return out.sort((a, b) => {
      const x = key(a), y = key(b);
      return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
    });
  }, [inTab, q, company, stock, card, sort]);

  const pages = Math.max(1, Math.ceil(shown.length / PER_PAGE));
  const pg = Math.min(page, pages);
  const pageRows = shown.slice((pg - 1) * PER_PAGE, pg * PER_PAGE);
  const anyFilter = !!(q || company || stock || card);
  const clearAll = () => {
    setQ("");
    setCompany("");
    setStock("");
    setCard("");
    setPage(1);
  };
  const reset = (fn) => (v) => {
    fn(v);
    setPage(1);
  };
  const sortBy = (key) => setSort((s) => ({ key, dir: s.key === key ? -s.dir : key === "stock" || key === "mrp" ? -1 : 1 }));
  const toggle = (id) => setOpen((s) => {
    const n = new Set(s);
    n.has(id) ? n.delete(id) : n.add(id);
    return n;
  });
  const linkedN = all.filter((p) => p.linked_product_id).length;

  return (
    <>
      <PageHeader
        icon={Warehouse}
        title="Marg products"
        subtitle="Marg's product master as last synced, batches folded under each. Create catalogue products from here."
        actions={
          <>
            <button type="button" onClick={() => setSyncOpen((o) => !o)} className={bandGhostBtn(syncOpen)}>
              <RefreshCw className="size-4" /> Sync from Marg
            </button>
            <button type="button" onClick={() => router.push("/panel/products")} className={bandGhostBtn(false)}>
              Catalogue <ArrowRight className="size-4" />
            </button>
          </>
        }
        tabs={[
          { k: "", label: "All", count: all.length },
          { k: "new", label: "Not in catalogue", icon: Plus, count: all.length - linkedN },
          { k: "linked", label: "In catalogue", icon: CircleCheck, count: linkedN },
        ]}
        active={tab}
        onTab={reset(setTab)}
      />

      {syncOpen && (
        <div className={`${cardCls} p-4 mb-5`}>
          <MargSyncButton onDone={() => setReload((n) => n + 1)} />
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        <StatCard icon={Boxes} label="In stock in Marg" value={rows ? all.filter((p) => p.total_stock > 0).length : "…"} sub={rows ? `of ${all.length} products` : ""} tone="sky"
          onClick={() => { setCard(""); setStock(stock === "in" ? "" : "in"); setPage(1); }} active={stock === "in" && !card} />
        {Object.entries(CARDS).map(([k, c]) => (
          <StatCard key={k} icon={c.icon} label={c.label} value={rows ? all.filter(c.test).length : "…"} sub={c.sub} tone={c.tone}
            onClick={() => { setCard(card === k ? "" : k); setPage(1); }} active={card === k} />
        ))}
      </div>

      <div className={cardCls}>
        <div className="px-4 py-3 border-b border-gray-100 flex flex-wrap items-center gap-2">
          <SearchBox value={q} onChange={reset(setQ)} placeholder="Name, base code, salt or batch" className="flex-1 min-w-64" />
          <Segmented size="sm" value={company} onChange={reset(setCompany)}
            options={[["", "All companies"], ...companies.map(([c, n]) => [c, companyShort(c), n])]} />
          <Segmented size="sm" value={stock} onChange={reset(setStock)} options={[["", "Any stock"], ["in", "In stock"], ["out", "Out of stock"]]} />
          <label className="ml-auto inline-flex items-center gap-1.5 text-[13px] text-gray-600 cursor-pointer">
            <input type="checkbox" checked={showDeleted} onChange={(e) => setShowDeleted(e.target.checked)} className="rounded" />
            Deleted in Marg
          </label>
          <span className="text-[13px] text-gray-500 tabular-nums">{rows ? `${shown.length} of ${inTab.length}` : ""}</span>
        </div>

        {anyFilter && (
          <div className="px-4 py-2.5 border-b border-gray-100 flex flex-wrap items-center gap-2 bg-gray-50/60">
            {card && <Chip onRemove={() => setCard("")}>{CARDS[card].label}</Chip>}
            {company && <Chip onRemove={() => setCompany("")}>{companyShort(company)}</Chip>}
            {stock && <Chip onRemove={() => setStock("")}>{stock === "in" ? "In stock" : "Out of stock"}</Chip>}
            {q && <Chip onRemove={() => setQ("")}>“{q}”</Chip>}
            <button type="button" onClick={clearAll} className="text-[13px] font-medium text-gray-600 hover:text-gray-900 ml-1">Clear all</button>
          </div>
        )}

        {failed ? (
          <Empty icon={Warehouse} title="Could not load the Marg products">{failed}</Empty>
        ) : !rows ? (
          <Skeleton />
        ) : shown.length === 0 ? (
          <Empty icon={Warehouse} title={anyFilter ? "No Marg product matches" : "Nothing here"}>
            {anyFilter && <button type="button" onClick={clearAll} className="text-indigo-700 font-medium">Clear the search and filters</button>}
          </Empty>
        ) : (
          <table className="w-full text-[14px]">
            <thead className="bg-gray-50/80 border-b border-gray-200">
              <tr>
                <th className={`${thCls} w-10`} />
                <SortTh k="name" sort={sort} onSort={sortBy}>Product</SortTh>
                <SortTh k="base_code" sort={sort} onSort={sortBy}>Base code</SortTh>
                <th className={`${thCls} text-left`}>Company</th>
                <SortTh k="mrp" sort={sort} onSort={sortBy} right>MRP / rate</SortTh>
                <SortTh k="stock" sort={sort} onSort={sortBy} right>Stock</SortTh>
                <SortTh k="expiry" sort={sort} onSort={sortBy}>Nearest expiry</SortTh>
                <th className={`${thCls} text-left`}>Catalogue</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {pageRows.map((p) => (
                <Row key={p.id} p={p} open={open.has(p.id)} onToggle={() => toggle(p.id)} onCreate={() => setCreating(p)} />
              ))}
            </tbody>
          </table>
        )}

        {rows && shown.length > PER_PAGE && (
          <div className="px-4 py-3 border-t border-gray-100 flex items-center justify-between text-[13px] text-gray-600">
            <span className="tabular-nums">{(pg - 1) * PER_PAGE + 1}–{Math.min(pg * PER_PAGE, shown.length)} of {shown.length}</span>
            <div className="flex items-center gap-2">
              <Btn size="sm" icon={ChevronLeft} disabled={pg <= 1} onClick={() => setPage(pg - 1)}>Previous</Btn>
              <span className="tabular-nums">Page {pg} of {pages}</span>
              <Btn size="sm" disabled={pg >= pages} onClick={() => setPage(pg + 1)}>Next <ChevronRight className="size-4" /></Btn>
            </div>
          </div>
        )}
      </div>

      {creating && (
        <CreateProductFromMargProductModal
          product={creating}
          onClose={() => setCreating(null)}
          onCreated={(id) => {
            const name = creating.name || creating.base_code;
            setRows((rs) => rs.map((x) => (x.id === creating.id ? { ...x, linked_product_id: id || "x" } : x)));
            setCreating(null);
            say(`${name} is in the catalogue.`, false, id ? { label: "Open it", run: () => router.push(`/panel/products/${id}?new=1`) } : null);
          }}
        />
      )}
      {toast}
    </>
  );
}

function Row({ p, open, onToggle, onCreate }) {
  const exp = nearestExp(p);
  const m = monthsLeft(exp);
  const batches = live(p);
  return (
    <Fragment>
      <tr onClick={onToggle} className={`cursor-pointer hover:bg-gray-50/70 ${p.is_deleted ? "opacity-50" : ""} ${open ? "bg-gray-50/70" : ""}`}>
        <td className="pl-4 py-2.5 text-gray-400">
          <ChevronDown className={`size-4 transition-transform ${open ? "" : "-rotate-90"}`} />
        </td>
        <td className="px-4 py-2.5 min-w-72">
          <div className="font-medium text-gray-900">{p.name}</div>
          <div className="text-[12px] text-gray-500 truncate max-w-md">
            {p.salt?.trim() && !/^[A-Z0-9]{1,4}$/.test(p.salt.trim()) ? p.salt.trim() : <span className="text-gray-400">no salt in Marg</span>}
            {p.is_deleted && <span className="ml-2 text-red-600">· deleted in Marg</span>}
          </div>
        </td>
        <td className="px-4 py-2.5 font-mono text-[13px] text-gray-700">{p.base_code}</td>
        <td className="px-4 py-2.5 text-[13px] text-gray-600 whitespace-nowrap">{companyShort(p.company)}</td>
        <td className="px-4 py-2.5 text-right whitespace-nowrap">
          {p.mrp != null ? <Money v={p.mrp} className="text-gray-900" /> : "—"}
          <div className="text-[12px] text-gray-500">{p.rate > 0 ? <>rate <Money v={p.rate} /></> : <span className="text-amber-700">no rate</span>}</div>
        </td>
        <td className="px-4 py-2.5 text-right whitespace-nowrap">
          <span className={`tabular-nums ${p.total_stock > 0 ? "text-gray-900 font-medium" : "text-gray-400"}`}>{Math.round(p.total_stock || 0).toLocaleString("en-IN")}</span>
          <div className="text-[12px] text-gray-500">{batches.length} batch{batches.length === 1 ? "" : "es"}</div>
        </td>
        <td className={`px-4 py-2.5 whitespace-nowrap tabular-nums text-[13px] ${m == null ? "text-gray-400" : m < 6 ? "text-red-600 font-medium" : m < 9 ? "text-amber-700" : "text-gray-700"}`}>
          {exp ? fmtExp(exp) : "—"}
        </td>
        <td className="px-4 py-2.5 whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
          {p.linked_product_id ? (
            <Link href={`/panel/products/${p.linked_product_id}`} className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200 text-[12px] font-medium hover:bg-emerald-100">
              <CircleCheck className="size-3.5" /> In catalogue <ArrowRight className="size-3" />
            </Link>
          ) : !p.is_deleted ? (
            <Btn size="sm" variant="primary" icon={Plus} onClick={onCreate}>Create product</Btn>
          ) : null}
        </td>
      </tr>
      {open && (
        <tr className="bg-gray-50/70">
          <td />
          <td colSpan={7} className="px-4 pb-4 pt-1">
            <div className="rounded-xl border border-gray-200 bg-white overflow-hidden">
              <table className="w-full text-[13px]">
                <thead className="bg-gray-50 text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                  <tr>
                    <th className="text-left px-3 py-2">Batch</th>
                    <th className="text-left px-3 py-2">Marg code</th>
                    <th className="text-left px-3 py-2">Expiry</th>
                    <th className="text-right px-3 py-2">Stock</th>
                    <th className="text-right px-3 py-2">MRP</th>
                    <th className="text-right px-3 py-2">Rate</th>
                    <th className="text-right px-3 py-2">Purchase rate</th>
                    <th className="text-left px-3 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {[...p.batches].sort((a, b) => (iso(a.exp) || "9999").localeCompare(iso(b.exp) || "9999")).map((b) => {
                    const bm = monthsLeft(iso(b.exp));
                    const st = Number(b.stock || 0);
                    return (
                      <tr key={b.id} className={b.is_deleted ? "opacity-45" : b.is_current ? "bg-emerald-50/50" : st <= 0 ? "text-gray-400" : ""}>
                        <td className="px-3 py-2 font-mono text-gray-800">{b.curbatch || "—"}</td>
                        <td className="px-3 py-2 font-mono text-gray-500">{b.code}</td>
                        <td className={`px-3 py-2 tabular-nums ${bm == null ? "" : bm < 0 ? "text-red-700 font-medium" : bm < 6 ? "text-red-600" : bm < 9 ? "text-amber-700" : ""}`}>
                          {fmtExp(iso(b.exp)) || "—"}{bm != null && bm < 0 && " · expired"}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{Math.round(st).toLocaleString("en-IN")}</td>
                        <td className="px-3 py-2 text-right">{b.mrp != null ? <Money v={b.mrp} /> : "—"}</td>
                        <td className="px-3 py-2 text-right">{b.rate != null ? <Money v={b.rate} /> : "—"}</td>
                        <td className="px-3 py-2 text-right">{b.prate != null ? <Money v={b.prate} /> : "—"}</td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          {b.is_deleted ? (
                            <span className="text-[12px] text-red-600">Deleted in Marg</span>
                          ) : b.is_current ? (
                            <span className="inline-flex items-center gap-1 text-[12px] font-medium text-emerald-700"><CircleCheck className="size-3.5" /> Current — MRP follows it</span>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </td>
        </tr>
      )}
    </Fragment>
  );
}

function SortTh({ k, sort, onSort, right, children }) {
  const on = sort.key === k;
  const Icon = on ? (sort.dir > 0 ? ArrowUp : ArrowDown) : ArrowUpDown;
  return (
    <th className={`${thCls} ${right ? "text-right" : "text-left"}`}>
      <button type="button" onClick={() => onSort(k)} className={`inline-flex items-center gap-1 uppercase tracking-wide hover:text-gray-900 ${on ? "text-gray-900" : ""}`}>
        {children} <Icon className={`size-3 ${on ? "" : "opacity-40"}`} />
      </button>
    </th>
  );
}

function Skeleton() {
  return (
    <div className="divide-y divide-gray-100 animate-pulse">
      {Array.from({ length: 8 }).map((_, i) => (
        <div key={i} className="flex items-center gap-4 px-4 py-3.5">
          <div className="size-4 rounded bg-gray-100" />
          <div className="flex-1 space-y-1.5">
            <div className="h-3.5 w-72 rounded bg-gray-100" />
            <div className="h-3 w-44 rounded bg-gray-100" />
          </div>
          <div className="h-3.5 w-20 rounded bg-gray-100" />
          <div className="h-3.5 w-24 rounded bg-gray-100" />
        </div>
      ))}
    </div>
  );
}
