"use client";

// Products (staff): the whole catalogue in one compact table. Every product
// loads at once (GET /admin/products/table — a few hundred lean rows), so
// search runs as you type and filters, sorting and the summary cards work
// with no reloads. Tabs: All · Needs content (missing images, directions,
// safety or e-detailing — what the app shows) · Hidden. Rows show what staff
// open a product to check: price against MRP, the current Marg batch with
// expiry and stock, licence, inventory code and how complete the content is.
// Categories are set in place; hiding asks first; the rest is on the
// product page.

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowDown, ArrowUp, ArrowUpDown, BookOpen, CalendarClock, ChevronLeft, ChevronRight, CircleCheck, EyeOff, Filter, ImageOff, MoreHorizontal,
  Package, Pencil, Plus, Tag, Trash2, Warehouse,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { fmtDate, today } from "@/lib/format";
import PageHeader, { bandBtn, bandGhostBtn } from "@/components/admin/ui/PageHeader";
import { Btn, Chip, DateField, Empty, Money, Popover, SearchBox, StatCard, cardCls, thCls, useToast } from "@/components/admin/ui/kit";
import { BatchChip, CONTENT, CategoryPicker, ConfirmDialog, ContentMeter, expiringSoon, missingOf, needsContent } from "@/components/admin/products/ui";
import NewProductDrawer from "@/components/admin/products/NewProductDrawer";
import ProductsSections from "@/components/admin/products/ProductsSections";

const PER_PAGE = 50;
// summary cards; each filters the table
const CARDS = {
  no_images: { label: "No images", icon: ImageOff, tone: "red", test: (p) => !p.content.images },
  no_directions: { label: "Missing directions", icon: BookOpen, tone: "amber", test: (p) => !p.content.directions },
  expiring: { label: "Batch expires < 6 months", icon: CalendarClock, tone: "red", test: (p) => expiringSoon(p.batch_exp) },
};
const SORTS = {
  name: (p) => p.name.toLowerCase(),
  product_id: (p) => p.product_id ?? 1e9,
  inventory_code: (p) => p.inventory_code || "~",
  price: (p) => p.price ?? 0,
  stock: (p) => p.stock ?? -1,
  expiry: (p) => p.batch_exp || "9999",
  content: (p) => CONTENT.length - missingOf(p).length,
  google: (p) => p.google_indexed_on || "0",
};

export default function AdminProducts() {
  return (
    <Suspense fallback={null}>
      <ProductsPage />
    </Suspense>
  );
}

function ProductsPage() {
  const router = useRouter();
  const params = useSearchParams();
  const [rows, setRows] = useState(null);
  const [failed, setFailed] = useState("");
  const [categories, setCategories] = useState([]);
  const [licences, setLicences] = useState([]);
  const [zones, setZones] = useState([]);

  // filters start from the address, so links from Licence Types, Warehouse
  // Zones and the categories pages land pre-filtered
  const [tab, setTab] = useState(params.get("tab") || "");
  const [q, setQ] = useState(params.get("q") || "");
  const [f, setF] = useState(() => ({
    category: params.get("category") || "",
    form: params.get("form") || "",
    licence: params.get("licence_type") || "",
    zone: params.get("zone") || "",
    tag: params.get("tag") || "",
    missing: params.get("missing") || "",
  }));
  const [card, setCard] = useState(params.get("card") || "");
  const [sort, setSort] = useState({ key: params.get("zone") ? "inventory_code" : "name", dir: 1 });
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [ask, setAsk] = useState(null);
  const [toast, say] = useToast();

  useEffect(() => {
    let off = false;
    apiFetch("/admin/products/table")
      .then((d) => !off && setRows(d.products || []))
      .catch((e) => !off && setFailed(e.message || "Could not load products"));
    return () => {
      off = true;
    };
  }, []);
  useEffect(() => {
    apiFetch("/products/categories").then((d) => setCategories((d || []).map((c) => c.name))).catch(() => {});
    apiFetch("/admin/product-licence-types").then((d) => setLicences(Array.isArray(d) ? d : [])).catch(() => {});
    apiFetch("/admin/warehouse-zones").then((d) => setZones(d?.zones || [])).catch(() => {});
  }, []);

  // keep the address in step, so a filtered view can be shared or reloaded
  useEffect(() => {
    const qs = new URLSearchParams();
    if (tab) qs.set("tab", tab);
    if (q) qs.set("q", q);
    if (card) qs.set("card", card);
    if (f.category) qs.set("category", f.category);
    if (f.form) qs.set("form", f.form);
    if (f.licence) qs.set("licence_type", f.licence);
    if (f.zone) qs.set("zone", f.zone);
    if (f.tag) qs.set("tag", f.tag);
    if (f.missing) qs.set("missing", f.missing);
    const s = qs.toString();
    window.history.replaceState(null, "", s ? `?${s}` : window.location.pathname);
  }, [tab, q, card, f]);

  const all = useMemo(() => rows || [], [rows]);
  const forms = useMemo(() => [...new Set(all.map((p) => p.product_form).filter(Boolean))].sort(), [all]);
  const tags = useMemo(() => [...new Set(all.flatMap((p) => p.tags))].sort(), [all]);
  const inTab = useMemo(
    () => all.filter((p) => (tab === "hidden" ? !p.is_active : tab === "needs" ? p.is_active && needsContent(p) : true)),
    [all, tab],
  );

  const shown = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const out = inTab.filter((p) => {
      if (words.length) {
        const hay = `${p.name} ${p.product_id ?? ""} #${p.product_id ?? ""} ${p.marg_code || ""} ${p.inventory_code || ""} ${p.batch || ""}`.toLowerCase();
        if (!words.every((w) => hay.includes(w))) return false;
      }
      if (f.category && !p.categories.includes(f.category)) return false;
      if (f.form && p.product_form !== f.form) return false;
      if (f.licence && (f.licence === "none" ? p.licence_type_id != null : String(p.licence_type_id) !== f.licence)) return false;
      if (f.zone && (f.zone === "none" ? p.zone : p.zone !== f.zone)) return false;
      if (f.tag && !p.tags.includes(f.tag)) return false;
      if (f.missing && p.content[f.missing]) return false;
      if (card && !CARDS[card].test(p)) return false;
      return true;
    });
    const key = SORTS[sort.key];
    return out.sort((a, b) => {
      const x = key(a), y = key(b);
      return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
    });
  }, [inTab, q, f, card, sort]);

  const pages = Math.max(1, Math.ceil(shown.length / PER_PAGE));
  const pg = Math.min(page, pages);
  const pageRows = shown.slice((pg - 1) * PER_PAGE, pg * PER_PAGE);
  const filterCount = Object.values(f).filter(Boolean).length;
  const anyFilter = !!(q || filterCount || card);
  const set = (patch) => {
    setF((x) => ({ ...x, ...patch }));
    setPage(1);
  };
  const clearAll = () => {
    setQ("");
    setCard("");
    setF({ category: "", form: "", licence: "", zone: "", tag: "", missing: "" });
    setPage(1);
  };
  const sortBy = (key) => setSort((s) => ({ key, dir: s.key === key ? -s.dir : 1 }));

  // ---- changes -------------------------------------------------------------
  const patchRow = (id, patch) => setRows((rs) => rs.map((p) => (p.id === id ? { ...p, ...patch } : p)));

  const setActive = async (p, on) => {
    patchRow(p.id, { is_active: on });
    try {
      await apiFetch(`/admin/products/${p.id}`, { method: "PUT", body: JSON.stringify({ is_active: on }) });
      say(on ? `${p.name} is showing in the app again.` : `${p.name} is hidden from partners.`, false, on ? null : { label: "Undo", run: () => setActive(p, true) });
    } catch (e) {
      patchRow(p.id, { is_active: !on });
      say(e.message || "Could not change it", true);
    }
  };
  // when Google indexed the product's page (Search Console); null clears it
  const setIndexed = async (p, on) => {
    const before = p.google_indexed_on;
    patchRow(p.id, { google_indexed_on: on });
    try {
      await apiFetch(`/admin/products/${p.id}/google-indexed`, { method: "PUT", body: JSON.stringify({ indexed_on: on }) });
      say(on ? `${p.name}: indexed on ${fmtDate(on)}.` : `${p.name}: marked not indexed.`);
    } catch (e) {
      patchRow(p.id, { google_indexed_on: before });
      say(e.message || "Could not save it", true);
    }
  };
  const askHide = (p) =>
    setAsk({ title: `Hide ${p.name}?`, body: "Partners stop seeing it in the app and can't order it. You can show it again any time.", confirm: "Hide product", run: () => setActive(p, false) });

  const toggleCategory = async (p, c) => {
    const before = p.categories;
    const next = before.includes(c) ? before.filter((x) => x !== c) : [...before, c].sort();
    patchRow(p.id, { categories: next });
    try {
      await apiFetch(`/admin/products/${p.id}`, { method: "PUT", body: JSON.stringify({ categories: next }) });
    } catch (e) {
      patchRow(p.id, { categories: before });
      say(e.message || "Could not save the categories", true);
    }
  };

  const askDelete = (p) =>
    setAsk({
      title: `Delete ${p.name}?`,
      body: "It goes from the catalogue for good, with its images. Old orders keep their lines. To stop selling it for now, hide it instead.",
      confirm: "Delete for good",
      tone: "danger",
      run: async () => {
        try {
          await apiFetch(`/admin/products/${p.id}`, { method: "DELETE" });
          setRows((rs) => rs.filter((x) => x.id !== p.id));
          say(`${p.name} deleted.`);
        } catch (e) {
          say(e.message || "Could not delete it", true);
        }
      },
    });

  const count = (test) => all.filter((p) => p.is_active && test(p)).length;
  const activeN = all.filter((p) => p.is_active).length;

  return (
    <>
      <PageHeader
        above={<ProductsSections here="/panel/products" />}
        icon={Package}
        title="Products"
        subtitle="The catalogue partners order from in the app: price, Marg batch, content and images."
        actions={
          <>
            <button type="button" onClick={() => router.push("/panel/marg-products")} className={bandGhostBtn(false)}>
              <Warehouse className="size-4" /> Marg products
            </button>
            <button type="button" onClick={() => setCreating(true)} className={bandBtn(false)}>
              <Plus className="size-4" /> New product
            </button>
          </>
        }
        tabs={[
          { k: "", label: "All products", count: all.length },
          { k: "needs", label: "Needs content", icon: Pencil, count: all.filter((p) => p.is_active && needsContent(p)).length },
          { k: "hidden", label: "Hidden", icon: EyeOff, count: all.length - activeN },
        ]}
        active={tab}
        onTab={(k) => {
          setTab(k);
          setPage(1);
        }}
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        <StatCard icon={CircleCheck} label="Active in the app" value={rows ? activeN : "…"} sub={rows ? `${all.length - activeN} hidden` : ""} tone="sky"
          onClick={() => { setTab(""); setCard(""); setPage(1); }} active={!tab && !card} />
        {Object.entries(CARDS).map(([k, c]) => (
          <StatCard key={k} icon={c.icon} label={c.label} value={rows ? count(c.test) : "…"} sub="active products" tone={c.tone}
            onClick={() => { setCard(card === k ? "" : k); setPage(1); }} active={card === k} />
        ))}
      </div>

      <div className={cardCls}>
        <div className="px-4 py-3 border-b border-gray-100 flex flex-wrap items-center gap-2">
          <SearchBox value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Name, product ID, Marg code, inventory code or batch" className="flex-1 min-w-64" />
          <Popover width="w-80" align="right" button={({ open, toggle }) => (
            <Btn onClick={toggle} icon={Filter} className={open || filterCount ? "!border-indigo-300 !bg-indigo-50 !text-indigo-800" : ""}>
              Filters{filterCount > 0 && <span className="ml-0.5 min-w-5 h-5 px-1 rounded-full bg-indigo-600 text-white text-[11px] font-bold flex items-center justify-center">{filterCount}</span>}
            </Btn>
          )}>
            <div className="space-y-3">
              <Pick label="Category" value={f.category} onChange={(v) => set({ category: v })} options={categories.map((c) => [c, c])} />
              <Pick label="Product form" value={f.form} onChange={(v) => set({ form: v })} options={forms.map((x) => [x, x])} />
              <Pick label="Licence type" value={f.licence} onChange={(v) => set({ licence: v })}
                options={[...licences.map((t) => [String(t.id), t.name]), ["none", "Not classified"]]} />
              <Pick label="Warehouse zone" value={f.zone} onChange={(v) => { set({ zone: v }); if (v && v !== "none") setSort({ key: "inventory_code", dir: 1 }); }}
                options={[...zones.map((z) => [z.code, `${z.code} — ${z.name}`]), ["none", "No zone"]]} />
              {tags.length > 0 && <Pick label="Tag" value={f.tag} onChange={(v) => set({ tag: v })} options={tags.map((t) => [t, t])} />}
              <Pick label="Missing content" value={f.missing} onChange={(v) => set({ missing: v })} options={CONTENT.map((c) => [c.k, `No ${c.label.toLowerCase()}`])} />
            </div>
          </Popover>
          <span className="ml-auto text-[13px] text-gray-500 tabular-nums">
            {rows ? `${shown.length} of ${inTab.length}` : ""}
          </span>
        </div>

        {anyFilter && (
          <div className="px-4 py-2.5 border-b border-gray-100 flex flex-wrap items-center gap-2 bg-gray-50/60">
            {card && <Chip onRemove={() => setCard("")}>{CARDS[card].label}</Chip>}
            {f.category && <Chip onRemove={() => set({ category: "" })}>Category: {f.category}</Chip>}
            {f.form && <Chip onRemove={() => set({ form: "" })}>Form: {f.form}</Chip>}
            {f.licence && <Chip onRemove={() => set({ licence: "" })}>Licence: {f.licence === "none" ? "not classified" : licences.find((t) => String(t.id) === f.licence)?.name || f.licence}</Chip>}
            {f.zone && <Chip onRemove={() => set({ zone: "" })}>Zone: {f.zone === "none" ? "none" : f.zone}</Chip>}
            {f.tag && <Chip onRemove={() => set({ tag: "" })}>Tag: {f.tag}</Chip>}
            {f.missing && <Chip onRemove={() => set({ missing: "" })}>No {CONTENT.find((c) => c.k === f.missing)?.label.toLowerCase()}</Chip>}
            <button type="button" onClick={clearAll} className="text-[13px] font-medium text-gray-600 hover:text-gray-900 ml-1">Clear all</button>
          </div>
        )}

        {failed ? (
          <Empty icon={Package} title="Could not load the products">{failed}</Empty>
        ) : !rows ? (
          <Skeleton />
        ) : shown.length === 0 ? (
          <Empty icon={Package} title={anyFilter ? "No product matches" : tab === "hidden" ? "No hidden products" : "Nothing here"}>
            {anyFilter && <button type="button" onClick={clearAll} className="text-indigo-700 font-medium">Clear the search and filters</button>}
          </Empty>
        ) : (
          <div>
            <table className="w-full text-[14px]">
              <thead className="bg-gray-50/80 border-b border-gray-200">
                <tr>
                  <th className={`${thCls} text-left w-14`} />
                  <SortTh k="name" sort={sort} onSort={sortBy}>Product</SortTh>
                  <SortTh k="inventory_code" sort={sort} onSort={sortBy}>Inventory</SortTh>
                  <SortTh k="price" sort={sort} onSort={sortBy} right>Price / MRP</SortTh>
                  <SortTh k="expiry" sort={sort} onSort={sortBy}>Current batch</SortTh>
                  <th className={`${thCls} text-left`}>Licence</th>
                  <SortTh k="content" sort={sort} onSort={sortBy}>Content</SortTh>
                  <SortTh k="google" sort={sort} onSort={sortBy}>Google</SortTh>
                  <th className={`${thCls} text-left`}>Status</th>
                  <th className={`${thCls} w-10`} />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {pageRows.map((p) => (
                  <Row key={p.id} p={p} categories={categories} onCategory={toggleCategory} onHide={askHide} onShow={(x) => setActive(x, true)} onDelete={askDelete} onIndexed={setIndexed} />
                ))}
              </tbody>
            </table>
          </div>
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

      {creating && <NewProductDrawer categories={categories} onClose={() => setCreating(false)} />}
      <ConfirmDialog ask={ask} onClose={() => setAsk(null)} />
      {toast}
    </>
  );
}

function Row({ p, categories, onCategory, onHide, onShow, onDelete, onIndexed }) {
  const pct = p.mrp ? Math.round((p.price / p.mrp) * 100) : null;
  const mrpOff = p.batch_mrp != null && p.mrp != null && Math.abs(p.batch_mrp - p.mrp) > 0.5;
  return (
    <tr className={`hover:bg-gray-50/70 ${p.is_active ? "" : "bg-gray-50/60"}`}>
      <td className="pl-4 pr-1 py-2.5">
        <Link href={`/panel/products/${p.id}`} className="block size-11 rounded-lg overflow-hidden bg-gray-100 ring-1 ring-gray-200">
          {p.thumb ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={p.thumb} alt="" loading="lazy" className={`size-full object-cover ${p.is_active ? "" : "opacity-50 grayscale"}`} />
          ) : (
            <span className="size-full flex items-center justify-center text-gray-400"><ImageOff className="size-4" /></span>
          )}
        </Link>
      </td>
      <td className="px-4 py-2.5 min-w-72">
        <Link href={`/panel/products/${p.id}`} className="font-medium text-gray-900 hover:text-indigo-700">{p.name}</Link>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-gray-500">
          <span className="tabular-nums" title="Product ID">#{p.product_id}</span>
          {p.product_form && <span>· {p.product_form}</span>}
          <Popover width="w-72" button={({ toggle }) => (
            <button type="button" onClick={toggle} title="Change categories"
              className="inline-flex items-center gap-1 rounded-md px-1 -mx-1 hover:bg-indigo-50 hover:text-indigo-800">
              <Tag className="size-3" />
              {p.categories.length ? (
                <span className="max-w-64 truncate">{p.categories.join(", ")}</span>
              ) : (
                <span className="text-amber-700">No category</span>
              )}
              <Pencil className="size-3 opacity-50" />
            </button>
          )}>
            <CategoryPicker options={categories} value={p.categories} onToggle={(c) => onCategory(p, c)} />
          </Popover>
        </div>
      </td>
      <td className="px-4 py-2.5 whitespace-nowrap">
        {p.inventory_code ? <span className="font-mono text-[13px] text-gray-800">{p.inventory_code}</span> : <span className="text-[13px] text-gray-400">—</span>}
        {p.marg_code && <div className="text-[12px] text-gray-500 tabular-nums">Marg {p.marg_code}</div>}
      </td>
      <td className="px-4 py-2.5 text-right whitespace-nowrap">
        {p.price != null ? <Money v={p.price} className="text-gray-900 font-medium" /> : "—"}
        <div className="text-[12px] text-gray-500">
          {p.mrp != null ? <>MRP <Money v={p.mrp} />{pct != null && <span className="text-gray-400"> · {pct}%</span>}</> : <span className="text-amber-700">no MRP</span>}
        </div>
        {mrpOff && <div className="text-[11px] text-amber-700" title="The current batch's MRP differs from the product's">batch MRP <Money v={p.batch_mrp} /></div>}
      </td>
      <td className="px-4 py-2.5 whitespace-nowrap"><BatchChip compact batch={p.batch} exp={p.batch_exp} stock={p.stock} /></td>
      <td className="px-4 py-2.5 whitespace-nowrap text-[13px]">{p.licence || <span className="text-amber-700">Not set</span>}</td>
      <td className="px-4 py-2.5 whitespace-nowrap"><ContentMeter p={p} /></td>
      <td className="px-4 py-2.5 whitespace-nowrap"><GoogleIndexed p={p} onSet={onIndexed} /></td>
      <td className="px-4 py-2.5 whitespace-nowrap">
        {p.is_active ? (
          <span className="inline-flex items-center gap-1 h-6 px-2 rounded-full bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200 text-[12px] font-medium">
            <CircleCheck className="size-3" /> Active
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 h-6 px-2 rounded-full bg-gray-100 text-gray-600 ring-1 ring-inset ring-gray-200 text-[12px] font-medium">
            <EyeOff className="size-3" /> Hidden
          </span>
        )}
      </td>
      <td className="pr-3 py-2.5 text-right">
        <Popover align="right" width="w-52" button={({ toggle }) => (
          <button type="button" onClick={toggle} aria-label="More" className="p-1.5 rounded-lg text-gray-400 hover:text-gray-800 hover:bg-gray-100">
            <MoreHorizontal className="size-4" />
          </button>
        )}>
          {({ close }) => (
            <div className="-m-1.5 text-[14px]">
              <Link href={`/panel/products/${p.id}`} className="flex items-center gap-2 px-2.5 py-2 rounded-md hover:bg-gray-50 text-gray-800">
                <Pencil className="size-4 text-gray-400" /> Open product
              </Link>
              {p.is_active ? (
                <button type="button" onClick={() => { close(); onHide(p); }} className="w-full flex items-center gap-2 px-2.5 py-2 rounded-md hover:bg-gray-50 text-gray-800">
                  <EyeOff className="size-4 text-gray-400" /> Hide from partners
                </button>
              ) : (
                <button type="button" onClick={() => { close(); onShow(p); }} className="w-full flex items-center gap-2 px-2.5 py-2 rounded-md hover:bg-gray-50 text-gray-800">
                  <CircleCheck className="size-4 text-gray-400" /> Show in the app
                </button>
              )}
              <button type="button" onClick={() => { close(); onDelete(p); }} className="w-full flex items-center gap-2 px-2.5 py-2 rounded-md hover:bg-red-50 text-red-600">
                <Trash2 className="size-4" /> Delete…
              </button>
            </div>
          )}
        </Popover>
      </td>
    </tr>
  );
}

// When Google indexed the product's page: the date, or "Not indexed"; click to
// set or clear it (from Search Console's URL inspection).
function GoogleIndexed({ p, onSet }) {
  const [d, setD] = useState(p.google_indexed_on || today());
  const on = p.google_indexed_on;
  return (
    <Popover align="right" width="w-72" button={({ toggle }) => (
      <button type="button" onClick={() => { setD(on || today()); toggle(); }} title="When Google indexed this product's page"
        className={`inline-flex items-center gap-1 h-6 px-2 rounded-full text-[12px] font-medium ring-1 ring-inset ${on ? "bg-sky-50 text-sky-800 ring-sky-200 hover:bg-sky-100" : "bg-white text-gray-500 ring-gray-200 hover:bg-gray-50"}`}>
        {on ? <><CircleCheck className="size-3" /> {fmtDate(on)}</> : "Not indexed"}
      </button>
    )}>
      {({ close }) => (
        <div className="space-y-3">
          <div className="text-[13px] font-semibold text-gray-900">Indexed on Google</div>
          <DateField value={d} onChange={setD} quick={[0, -1, -7]} postDatedHint={false} />
          <div className="flex justify-between gap-2">
            {on ? <Btn size="sm" onClick={() => { close(); onSet(p, null); }}>Not indexed</Btn> : <span />}
            <Btn size="sm" variant="primary" disabled={!d} onClick={() => { close(); onSet(p, d); }}>Save</Btn>
          </div>
        </div>
      )}
    </Popover>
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

function Pick({ label, value, onChange, options }) {
  return (
    <label className="block">
      <span className="block text-[12px] font-medium text-gray-600 mb-1">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}
        className="h-9 w-full px-2.5 rounded-lg border border-gray-300 bg-white text-[14px] text-gray-900 focus:outline-none focus:ring-4 focus:ring-indigo-100 focus:border-indigo-500">
        <option value="">Any</option>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </label>
  );
}

function Skeleton() {
  return (
    <div className="divide-y divide-gray-100 animate-pulse">
      {Array.from({ length: 8 }).map((_, i) => (
        <div key={i} className="flex items-center gap-4 px-4 py-3">
          <div className="size-11 rounded-lg bg-gray-100" />
          <div className="flex-1 space-y-1.5">
            <div className="h-3.5 w-64 rounded bg-gray-100" />
            <div className="h-3 w-40 rounded bg-gray-100" />
          </div>
          <div className="h-3.5 w-24 rounded bg-gray-100" />
          <div className="h-3.5 w-24 rounded bg-gray-100" />
        </div>
      ))}
    </div>
  );
}
