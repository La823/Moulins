"use client";

// Marg Products (staff): Marg's product master as last synced (Marg syncs
// itself every 15 minutes; the header says when it last did), one row per
// product with its batches folded underneath. Opens on Moulins' own
// products; Others / Third party / All are one click away and the cards and
// tabs follow that choice. The whole master loads at once (GET
// /admin/marg-products?all=1), so search runs as you type and nothing
// reloads. Tabs: All · Not in catalogue · In catalogue. Cards that filter:
// in stock, in stock but not in the catalogue (to add), expiring within 6
// months, catalogue products out of stock. Names show in sentence case
// (Marg keeps them in capitals; the original is in the tooltip).

import { Fragment, Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowDown, ArrowRight, ArrowUp, ArrowUpDown, Boxes, Building2, CalendarClock, ChevronDown, ChevronLeft, ChevronRight, CircleCheck, Clock,
  FlaskConical, PackageX, Pill, Plus, RefreshCw, Warehouse,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import PageHeader, { bandGhostBtn } from "@/components/admin/ui/PageHeader";
import { Btn, Chip, Empty, InfoTip, Money, SearchBox, Segmented, StatCard, cardCls, useToast } from "@/components/admin/ui/kit";
import { fmtExp, monthsLeft } from "@/components/admin/products/ui";
import { ago } from "@/lib/format";
import MargSyncButton from "@/components/admin/MargSyncButton";
import CreateProductFromMargProductModal from "@/components/admin/CreateProductFromMargProductModal";

const PER_PAGE = 50;
const MOULINS = "MOULINS PHARMACEUTICALS PVT LTD";
// Marg's raw YYYYMMDD expiry → YYYY-MM-DD
const iso = (raw) => {
  const t = (raw || "").trim();
  return t.length === 8 ? `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}` : null;
};
const live = (p) => p.batches.filter((b) => !b.is_deleted);
// the earliest expiry among batches with stock
const nearestExp = (p) => live(p).filter((b) => Number(b.stock) > 0).map((b) => iso(b.exp)).filter(Boolean).sort()[0] || null;
const realSalt = (s) => {
  const t = (s || "").trim();
  return /^[A-Z0-9]{1,4}$/.test(t) ? "" : t;
};

// "COXCALM-90 TAB 10*10" → "Coxcalm-90 Tab 10*10"; "SYP 225 ML" → "Syp 225 ml".
// Short codes (LS, RD, ER…) and anything with a digit keep their capitals.
const UNITS = { ML: "ml", GM: "gm", MG: "mg", G: "g", KG: "kg", MCG: "mcg", LTR: "ltr" };
const nice = (name) =>
  (name || "")
    .split(" ")
    .map((w) =>
      w
        .split("-")
        .map((part) => {
          if (UNITS[part]) return UNITS[part];
          if (/\d/.test(part) || part.length <= 2 || /[^A-Z]/.test(part.replace(/[()[\]./*+&,']/g, ""))) return part;
          return part[0] + part.slice(1).toLowerCase();
        })
        .join("-"),
    )
    .join(" ");
const companyShort = (c) => {
  const s = (c || "").replace(/ PHARMACEUTICALS PVT LTD$/i, "").trim();
  return s ? s[0] + s.slice(1).toLowerCase() : "—";
};

const CARDS = {
  to_create: { label: "In stock, not in catalogue", icon: Plus, tone: "indigo", sub: "can be added", test: (p) => !p.linked_product_id && p.total_stock > 0 },
  expiring: { label: "Expiring within 6 months", icon: CalendarClock, tone: "amber", sub: "batches with stock", test: (p) => { const e = nearestExp(p); return e != null && monthsLeft(e) < 6; } },
  out: { label: "In catalogue, no stock", icon: PackageX, tone: "red", sub: "nothing left in Marg", test: (p) => p.linked_product_id && !(p.total_stock > 0) },
};
const SORTS = {
  name: (p) => p.name.toLowerCase(),
  mrp: (p) => p.mrp ?? -1,
  stock: (p) => p.total_stock ?? -1,
  expiry: (p) => nearestExp(p) || "9999",
};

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
  // Moulins' own products unless the address says otherwise ("all" = every company)
  const [company, setCompany] = useState(() => {
    const c = params.get("company");
    return c == null ? MOULINS : c === "all" ? "" : c;
  });
  const [stock, setStock] = useState(params.get("stock") || "");
  const [card, setCard] = useState(params.get("card") || "");
  const [showRemoved, setShowRemoved] = useState(false);
  const [sort, setSort] = useState({ key: "name", dir: 1 });
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(() => new Set());
  const [creating, setCreating] = useState(null);
  const [syncOpen, setSyncOpen] = useState(false);
  const [sync, setSync] = useState(null); // { at, running }
  const [now, setNow] = useState(() => Date.now());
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

  // when Marg last synced (it runs on its own every 15 minutes); the "x min
  // ago" refreshes each minute and the time itself every five
  useEffect(() => {
    const load = () =>
      apiFetch("/admin/marg-sync/status")
        .then((d) => {
          const last = (d.recent_runs || []).find((r) => r.status === "completed" && r.finished_at);
          setSync({ at: last?.finished_at || null, running: !!d.active_run, auto: last?.trigger_source === "scheduled" });
        })
        .catch(() => setSync({ at: null }));
    load();
    const a = setInterval(load, 5 * 60000), b = setInterval(() => setNow(Date.now()), 60000);
    return () => {
      clearInterval(a);
      clearInterval(b);
    };
  }, [reload]);

  useEffect(() => {
    const qs = new URLSearchParams();
    if (tab) qs.set("tab", tab);
    if (q) qs.set("q", q);
    if (company !== MOULINS) qs.set("company", company || "all");
    if (stock) qs.set("stock", stock);
    if (card) qs.set("card", card);
    const s = qs.toString();
    window.history.replaceState(null, "", s ? `?${s}` : window.location.pathname);
  }, [tab, q, company, stock, card]);

  const removedN = useMemo(() => (rows || []).filter((p) => p.is_deleted).length, [rows]);
  const companies = useMemo(() => {
    const n = {};
    for (const p of rows || []) if (!p.is_deleted && p.company) n[p.company] = (n[p.company] || 0) + 1;
    return Object.entries(n).sort((a, b) => b[1] - a[1]);
  }, [rows]);
  // the company scope: tabs, cards and the table all count within it
  const scope = useMemo(
    () => (rows || []).filter((p) => (showRemoved || !p.is_deleted) && (!company || p.company === company)),
    [rows, showRemoved, company],
  );
  const inTab = useMemo(() => scope.filter((p) => (tab === "new" ? !p.linked_product_id : tab === "linked" ? !!p.linked_product_id : true)), [scope, tab]);
  const shown = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const out = inTab.filter((p) => {
      if (words.length) {
        const hay = `${p.name} ${p.base_code} ${p.salt || ""} ${p.batches.map((b) => b.curbatch).join(" ")}`.toLowerCase();
        if (!words.every((w) => hay.includes(w))) return false;
      }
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
  }, [inTab, q, stock, card, sort]);

  const pages = Math.max(1, Math.ceil(shown.length / PER_PAGE));
  const pg = Math.min(page, pages);
  const pageRows = shown.slice((pg - 1) * PER_PAGE, pg * PER_PAGE);
  const anyFilter = !!(q || stock || card);
  const clearAll = () => {
    setQ("");
    setStock("");
    setCard("");
    setPage(1);
  };
  const reset = (fn) => (v) => {
    fn(v);
    setPage(1);
  };
  const sortBy = (key) => setSort((s) => ({ key, dir: s.key === key ? -s.dir : key === "stock" || key === "mrp" ? -1 : 1 }));
  const toggle = (id) =>
    setOpen((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
  const linkedN = scope.filter((p) => p.linked_product_id).length;

  return (
    <>
      <PageHeader
        icon={Warehouse}
        title="Marg products"
        subtitle="Everything Marg sells, with its batches and stock. Add a product to the app's catalogue from here."
        actions={
          <>
            <button type="button" onClick={() => setSyncOpen((o) => !o)} className={bandGhostBtn(syncOpen)}>
              <RefreshCw className="size-4" /> Sync now
            </button>
            <button type="button" onClick={() => router.push("/panel/products")} className={bandGhostBtn(false)}>
              Catalogue <ArrowRight className="size-4" />
            </button>
          </>
        }
        tabs={[
          { k: "", label: "All", count: scope.length },
          { k: "new", label: "Not in catalogue", icon: Plus, count: scope.length - linkedN },
          { k: "linked", label: "In catalogue", icon: CircleCheck, count: linkedN },
        ]}
        active={tab}
        onTab={reset(setTab)}
        aside={<SyncStamp sync={sync} now={now} />}
      />

      {syncOpen && (
        <div className={`${cardCls} p-4 mb-5`}>
          <p className="text-[13px] text-gray-600 mb-3">Marg syncs on its own every 15 minutes. Sync now only if you need a change from Marg this minute.</p>
          <MargSyncButton onDone={() => setReload((n) => n + 1)} />
        </div>
      )}

      {/* the company scope */}
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <span className="inline-flex items-center gap-1.5 text-[14px] font-medium text-gray-600"><Building2 className="size-4 text-gray-400" /> Company</span>
        <Segmented value={company} onChange={(v) => { setCompany(v); setPage(1); }}
          options={[...companies.map(([c, n]) => [c, companyShort(c), n]), ["", "All", (rows || []).filter((p) => !p.is_deleted).length]]} />
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        <StatCard icon={Boxes} label="In stock in Marg" value={rows ? scope.filter((p) => p.total_stock > 0).length : "…"} sub={rows ? `of ${scope.length} products` : ""} tone="sky"
          onClick={() => { setCard(""); setStock(stock === "in" ? "" : "in"); setPage(1); }} active={stock === "in" && !card} />
        {Object.entries(CARDS).map(([k, c]) => (
          <StatCard key={k} icon={c.icon} label={c.label} value={rows ? scope.filter(c.test).length : "…"} sub={c.sub} tone={c.tone}
            onClick={() => { setCard(card === k ? "" : k); setPage(1); }} active={card === k} />
        ))}
      </div>

      <div className={cardCls}>
        <div className="px-5 py-3.5 border-b border-gray-100 flex flex-wrap items-center gap-3">
          <SearchBox value={q} onChange={reset(setQ)} placeholder="Search a name, salt, Marg code or batch" className="flex-1 min-w-64" />
          <Segmented size="sm" value={stock} onChange={reset(setStock)} options={[["", "Any stock"], ["in", "In stock"], ["out", "No stock"]]} />
          {removedN > 0 && (
            <span className="inline-flex items-center gap-1.5 text-[13px] text-gray-600">
              <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                <input type="checkbox" checked={showRemoved} onChange={(e) => setShowRemoved(e.target.checked)} className="size-4 accent-navy-900" />
                Show {removedN} removed in Marg
              </label>
              <InfoTip align="right">
                Products someone has deleted or discontinued in Marg: promotional items (pens, umbrellas, catalogues), old packs and duplicates. Marg keeps them for its records, but they have no stock and can&apos;t be billed, so they&apos;re hidden here unless you tick this.
              </InfoTip>
            </span>
          )}
          <span className="ml-auto text-[13px] text-gray-500 tabular-nums">{rows ? `${shown.length} shown` : ""}</span>
        </div>

        {anyFilter && (
          <div className="px-5 py-2.5 border-b border-gray-100 flex flex-wrap items-center gap-2 bg-gray-50/60">
            {card && <Chip onRemove={() => setCard("")}>{CARDS[card].label}</Chip>}
            {stock && <Chip onRemove={() => setStock("")}>{stock === "in" ? "In stock" : "No stock"}</Chip>}
            {q && <Chip onRemove={() => setQ("")}>“{q}”</Chip>}
            <button type="button" onClick={clearAll} className="text-[13px] font-medium text-gray-600 hover:text-gray-900 ml-1">Clear all</button>
          </div>
        )}

        {failed ? (
          <Empty icon={Warehouse} title="Could not load the Marg products">{failed}</Empty>
        ) : !rows ? (
          <Skeleton />
        ) : shown.length === 0 ? (
          <Empty icon={Warehouse} title={anyFilter ? "No product matches" : "Nothing here"}>
            {anyFilter && <button type="button" onClick={clearAll} className="text-indigo-700 font-medium">Clear the search and filters</button>}
          </Empty>
        ) : (
          <table className="w-full text-[15px]">
            <thead className="border-b border-gray-200">
              <tr>
                <th className="w-10" />
                <SortTh k="name" sort={sort} onSort={sortBy}>Product</SortTh>
                <SortTh k="mrp" sort={sort} onSort={sortBy} right>MRP</SortTh>
                <SortTh k="stock" sort={sort} onSort={sortBy} right>In stock</SortTh>
                <SortTh k="expiry" sort={sort} onSort={sortBy}>Next expiry</SortTh>
                <th className="px-4 py-3 text-[13px] font-medium text-gray-500 text-left whitespace-nowrap">In the app</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {pageRows.map((p) => (
                <Row key={p.id} p={p} showCompany={!company} open={open.has(p.id)} onToggle={() => toggle(p.id)} onCreate={() => setCreating(p)} />
              ))}
            </tbody>
          </table>
        )}

        {rows && shown.length > PER_PAGE && (
          <div className="px-5 py-3 border-t border-gray-100 flex items-center justify-between text-[13px] text-gray-600">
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
            const name = nice(creating.name) || creating.base_code;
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

// "Synced 10:48 am · 4 min ago" with a green dot (amber when over an hour old)
function SyncStamp({ sync, now }) {
  if (!sync) return null;
  if (sync.running) return <span className="inline-flex items-center gap-2 text-[13px] text-white/80"><RefreshCw className="size-3.5 animate-spin" /> Syncing with Marg…</span>;
  if (!sync.at) return <span className="text-[13px] text-white/60">Not synced yet</span>;
  const d = new Date(sync.at);
  const stale = now - d.getTime() > 60 * 60000;
  const time = d.toLocaleString("en-IN", { hour: "numeric", minute: "2-digit", ...(d.toDateString() === new Date(now).toDateString() ? {} : { day: "numeric", month: "short" }) });
  return (
    <span className="inline-flex items-center gap-2 text-[13px] text-white/80" title={`Last sync finished ${d.toLocaleString("en-IN")}${sync.auto ? " (automatic)" : ""}. Marg syncs every 15 minutes.`}>
      <span className={`size-2 rounded-full ${stale ? "bg-amber-400" : "bg-emerald-400"}`} />
      <Clock className="size-3.5 opacity-70" />
      Synced {time} <span className="text-white/50">· {ago(sync.at, now)}</span>
    </span>
  );
}

function Row({ p, showCompany, open, onToggle, onCreate }) {
  const exp = nearestExp(p);
  const m = monthsLeft(exp);
  const batches = live(p);
  const salt = realSalt(p.salt);
  const st = Math.round(p.total_stock || 0);
  return (
    <Fragment>
      <tr onClick={onToggle} className={`cursor-pointer transition-colors hover:bg-stone-50 ${p.is_deleted ? "opacity-50" : ""} ${open ? "bg-stone-50" : ""}`}>
        <td className="pl-5 py-3.5 text-gray-400 align-top">
          <ChevronDown className={`size-4 mt-1 transition-transform ${open ? "" : "-rotate-90"}`} />
        </td>
        <td className="px-4 py-3.5 min-w-72">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 size-8 shrink-0 rounded-lg bg-navy-50 text-navy-700 flex items-center justify-center"><Pill className="size-4" /></span>
            <div className="min-w-0">
              <div className="font-medium text-gray-900 leading-snug" title={p.name}>{nice(p.name)}</div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[13px] text-gray-500">
                {salt && <span className="inline-flex items-center gap-1 max-w-md truncate"><FlaskConical className="size-3.5 shrink-0 text-gray-400" /><span className="truncate">{salt}</span></span>}
                <span className="tabular-nums text-gray-400" title="Marg base code">#{p.base_code}</span>
                {showCompany && <span className="text-gray-400">· {companyShort(p.company)}</span>}
                {p.is_deleted && <span className="text-gray-500">· removed in Marg</span>}
              </div>
            </div>
          </div>
        </td>
        <td className="px-4 py-3.5 text-right whitespace-nowrap align-top">
          {p.mrp != null ? <Money v={p.mrp} className="text-gray-900" /> : <span className="text-gray-400">—</span>}
          {p.rate > 0 && <div className="text-[13px] text-gray-500">rate <Money v={p.rate} /></div>}
        </td>
        <td className="px-4 py-3.5 text-right whitespace-nowrap align-top">
          {st > 0 ? <span className="tabular-nums font-medium text-gray-900">{st.toLocaleString("en-IN")}</span> : <span className="text-gray-400">None</span>}
          <div className="text-[13px] text-gray-500">{batches.length} batch{batches.length === 1 ? "" : "es"}</div>
        </td>
        <td className="px-4 py-3.5 whitespace-nowrap align-top">
          {exp ? (
            <span className={`inline-flex items-center gap-1.5 text-[14px] ${m < 6 ? "text-amber-800" : "text-gray-700"}`}>
              {m < 6 && <CalendarClock className="size-4 text-amber-600" />}
              {expWords(exp)}
            </span>
          ) : (
            <span className="text-gray-400">—</span>
          )}
          {exp && <div className="text-[13px] text-gray-500">{inMonths(m)}</div>}
        </td>
        <td className="px-4 py-3.5 whitespace-nowrap align-top" onClick={(e) => e.stopPropagation()}>
          {p.linked_product_id ? (
            <Link href={`/panel/products/${p.linked_product_id}`} className="inline-flex items-center gap-1.5 text-[14px] font-medium text-emerald-700 hover:text-emerald-900">
              <CircleCheck className="size-4" /> In catalogue <ArrowRight className="size-3.5 opacity-60" />
            </Link>
          ) : !p.is_deleted ? (
            <button type="button" onClick={onCreate}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-gray-300 bg-white text-[13px] font-medium text-gray-700 hover:border-navy-300 hover:bg-navy-50 hover:text-navy-900">
              <Plus className="size-4" /> Add to catalogue
            </button>
          ) : null}
        </td>
      </tr>
      {open && (
        <tr className="bg-stone-50">
          <td />
          <td colSpan={5} className="px-4 pb-5 pt-0">
            <div className="rounded-xl border border-stone-200 bg-white overflow-hidden">
              <table className="w-full text-[14px]">
                <thead className="bg-stone-50/80 border-b border-stone-200">
                  <tr className="text-[12px] font-medium text-gray-500">
                    <th className="text-left px-4 py-2">Batch</th>
                    <th className="text-left px-4 py-2">Expires</th>
                    <th className="text-right px-4 py-2">In stock</th>
                    <th className="text-right px-4 py-2">MRP</th>
                    <th className="text-right px-4 py-2">Rate</th>
                    <th className="text-right px-4 py-2">Bought at</th>
                    <th className="px-4 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {[...p.batches].sort((a, b) => (iso(a.exp) || "9999").localeCompare(iso(b.exp) || "9999")).map((b) => {
                    const bm = monthsLeft(iso(b.exp));
                    const bs = Number(b.stock || 0);
                    return (
                      <tr key={b.id} className={b.is_deleted ? "opacity-45" : b.is_current ? "bg-emerald-50/40" : bs <= 0 ? "text-gray-400" : ""}>
                        <td className="px-4 py-2.5 font-mono text-[13px] text-gray-800" title={`Marg code ${b.code}`}>{b.curbatch || "—"}</td>
                        <td className={`px-4 py-2.5 ${bm == null ? "" : bm < 0 ? "text-red-700" : bm < 6 ? "text-amber-800" : ""}`}>
                          {iso(b.exp) ? expWords(iso(b.exp)) : "—"}
                          {bm != null && <span className="text-[12px] text-gray-500"> · {bm < 0 ? "expired" : inMonths(bm)}</span>}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{bs > 0 ? Math.round(bs).toLocaleString("en-IN") : <span className="text-gray-400">0</span>}</td>
                        <td className="px-4 py-2.5 text-right">{b.mrp != null ? <Money v={b.mrp} /> : "—"}</td>
                        <td className="px-4 py-2.5 text-right">{b.rate != null ? <Money v={b.rate} /> : "—"}</td>
                        <td className="px-4 py-2.5 text-right text-gray-600">{b.prate != null ? <Money v={b.prate} /> : "—"}</td>
                        <td className="px-4 py-2.5 whitespace-nowrap text-right">
                          {b.is_deleted ? (
                            <span className="text-[12px] text-gray-500">Removed in Marg</span>
                          ) : b.is_current ? (
                            <span className="inline-flex items-center gap-1 text-[12px] font-medium text-emerald-700" title="The app's MRP follows this batch"><CircleCheck className="size-3.5" /> Current</span>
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

// "Jun 2028"
const expWords = (isoDate) => new Date(isoDate + "T00:00:00").toLocaleDateString("en-IN", { month: "short", year: "numeric" });
// "in 19 months" / "in 1 year 7 months" / "this month"
const inMonths = (m) => {
  if (m == null) return "";
  const n = Math.floor(m);
  if (n < 1) return "this month";
  if (n < 12) return `in ${n} month${n === 1 ? "" : "s"}`;
  const y = Math.floor(n / 12), r = n % 12;
  return `in ${y} year${y === 1 ? "" : "s"}${r ? ` ${r} mo` : ""}`;
};

function SortTh({ k, sort, onSort, right, children }) {
  const on = sort.key === k;
  const Icon = on ? (sort.dir > 0 ? ArrowUp : ArrowDown) : ArrowUpDown;
  return (
    <th className={`px-4 py-3 text-[13px] font-medium text-gray-500 whitespace-nowrap ${right ? "text-right" : "text-left"}`}>
      <button type="button" onClick={() => onSort(k)} className={`inline-flex items-center gap-1 hover:text-gray-900 ${on ? "text-gray-900" : ""}`}>
        {children} <Icon className={`size-3.5 ${on ? "" : "opacity-40"}`} />
      </button>
    </th>
  );
}

function Skeleton() {
  return (
    <div className="divide-y divide-gray-100 animate-pulse">
      {Array.from({ length: 8 }).map((_, i) => (
        <div key={i} className="flex items-center gap-4 px-5 py-4">
          <div className="size-8 rounded-lg bg-gray-100" />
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
