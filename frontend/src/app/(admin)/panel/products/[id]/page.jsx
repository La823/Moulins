"use client";

// A product (staff). The navy header carries the facts staff check — price
// against MRP, MOQ, the current Marg batch with its expiry and stock, the
// licence — and an Active switch that saves at once (hiding asks first).
// Below, tabs: Overview (name, price, MRP and the batch it follows,
// categories) · Details (Marg link, HSN / GST, form and inventory code,
// licence, pack) · Content (what the app shows partners) · Media (images,
// audio, documents — save as you go) · Specifications · Visibility. Text
// fields save together from a floating bar that counts unsaved changes
// (Ctrl+S works too). Backend: GET /products/{id}, PUT /admin/products/{id},
// plus the batch, licence, inventory-code and media endpoints.

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import {
  BadgeCheck, BookOpen, Boxes, CircleCheck, EyeOff, FileText, Image as ImageIcon, Link2, Lock, Package, PackageOpen, Pencil, Receipt,
  RotateCcw, Ruler, Save, ScrollText, Settings2, Shield, Sparkles, Tag, Users,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import PageHeader from "@/components/admin/ui/PageHeader";
import { Btn, Card, Field, Money, Popover, inputCls, useToast } from "@/components/admin/ui/kit";
import { CONTENT, CategoryPicker, ConfirmDialog, ContentMeter, fmtExp, monthsLeft } from "@/components/admin/products/ui";
import MediaTab from "@/components/admin/products/MediaTab";
import { HsnResult, useHsnLookup } from "@/components/admin/HsnLookup";
import ProductVisibilityPanel from "@/components/admin/ProductVisibilityPanel";
import ProductSpecsSection from "@/components/admin/ProductSpecsSection";
import { useBreadcrumbTitle, BackLink } from "@/components/admin/Breadcrumbs";

const TABS = [
  { k: "overview", label: "Overview", icon: Package },
  { k: "details", label: "Details", icon: Settings2 },
  { k: "content", label: "Content", icon: BookOpen },
  { k: "media", label: "Media", icon: ImageIcon },
  { k: "specs", label: "Specifications", icon: ScrollText },
  { k: "visibility", label: "Visibility", icon: Users },
];

// form fields, and how each is read from the product and sent back
const TEXT = [
  "name", "description", "brand_name", "hsn_code", "mrp_unit", "product_form", "consume_type", "pack_size", "pack_form",
  "key_ingredients", "strength", "product_weight", "key_benefits", "direction_for_use", "safety_information", "edetailing", "marg_code",
];
const NUM = ["product_id", "price", "moq", "gst_rate", "mrp", "length_cm", "width_cm", "height_cm"];
const toForm = (p) => {
  const f = {};
  for (const k of TEXT) f[k] = p[k] || "";
  for (const k of NUM) f[k] = p[k] != null ? String(p[k]) : "";
  f.categories = p.categories || [];
  f.tags = p.tags || [];
  return f;
};
const LABELS = {
  name: "Name", description: "Description", price: "Price", mrp: "MRP", mrp_unit: "MRP unit", moq: "MOQ", product_id: "Product ID",
  categories: "Categories", tags: "Tags", brand_name: "Brand", hsn_code: "HSN code", gst_rate: "GST rate", product_form: "Product form",
  consume_type: "Consume type", pack_size: "Pack size", pack_form: "Pack form", key_ingredients: "Ingredients", strength: "Strength",
  product_weight: "Weight", length_cm: "Length", width_cm: "Width", height_cm: "Height", key_benefits: "Key benefits",
  direction_for_use: "Directions", safety_information: "Safety", edetailing: "E-detailing", marg_code: "Marg code",
};
const same = (a, b) => (Array.isArray(a) ? a.length === b.length && [...a].sort().join("\u0001") === [...b].sort().join("\u0001") : a === b);

export default function ProductPage() {
  return (
    <Suspense fallback={null}>
      <EditProduct />
    </Suspense>
  );
}

function EditProduct() {
  const { id } = useParams();
  const params = useSearchParams();
  const [tab, setTab] = useState(TABS.some((t) => t.k === params.get("tab")) ? params.get("tab") : "overview");
  const [p, setP] = useState(null); // the product as last loaded
  const [failed, setFailed] = useState("");
  const [saved, setSaved] = useState(null); // form as last saved
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [ask, setAsk] = useState(null);
  const [toast, say] = useToast();

  const [batches, setBatches] = useState([]);
  const [inv, setInv] = useState(null);
  const [licences, setLicences] = useState([]);
  const [categories, setCategories] = useState([]);
  const [tagOptions, setTagOptions] = useState([]);
  const [units, setUnits] = useState([]);
  const [forms, setForms] = useState([]);
  const [specsKey, setSpecsKey] = useState(0);

  const load = useCallback(
    () =>
      apiFetch(`/products/${id}`).then((x) => {
        setP(x);
        return x;
      }),
    [id],
  );
  const loadBatches = useCallback(() => apiFetch(`/admin/products/${id}/batches`).then((d) => setBatches(d?.batches || [])).catch(() => setBatches([])), [id]);
  const loadInv = useCallback(() => apiFetch(`/admin/products/${id}/inventory-code`).then(setInv).catch(() => setInv(null)), [id]);

  useEffect(() => {
    load()
      .then((x) => {
        const f = toForm(x);
        setSaved(f);
        setForm(f);
      })
      .catch((e) => setFailed(e.message || "Could not load the product"));
    loadBatches();
    loadInv();
    apiFetch("/admin/product-licence-types").then((d) => setLicences(Array.isArray(d) ? d : [])).catch(() => {});
    apiFetch("/products/categories").then((d) => setCategories((d || []).map((c) => c.name))).catch(() => {});
    apiFetch("/products/tags").then((d) => setTagOptions(Array.isArray(d) ? d : [])).catch(() => {});
    apiFetch("/products/units").then((d) => setUnits((d || []).map((u) => u.name))).catch(() => {});
    apiFetch("/products/forms").then((d) => setForms(Array.isArray(d) ? d : [])).catch(() => {});
  }, [load, loadBatches, loadInv]);

  useEffect(() => {
    if (params.get("new")) say("Product created. Add its MRP, licence and content here.");
  }, [params, say]);

  useEffect(() => {
    const qs = new URLSearchParams(window.location.search);
    qs.delete("new");
    if (tab === "overview") qs.delete("tab");
    else qs.set("tab", tab);
    const s = qs.toString();
    window.history.replaceState(null, "", s ? `?${s}` : window.location.pathname);
  }, [tab]);

  useBreadcrumbTitle(form?.name || "");

  const changed = useMemo(() => (form && saved ? Object.keys(form).filter((k) => !same(form[k], saved[k])) : []), [form, saved]);
  const dirty = changed.length > 0;

  // leaving with unsaved changes asks first
  useEffect(() => {
    if (!dirty) return;
    const h = (e) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const save = useCallback(async () => {
    if (!form || saving || !changed.length) return;
    if (!form.name.trim()) return say("The product needs a name.", true);
    if (form.price === "" || isNaN(parseFloat(form.price))) return say("The product needs a price.", true);
    setSaving(true);
    try {
      const body = {};
      for (const k of TEXT) body[k] = form[k].trim() || null;
      body.name = form.name.trim();
      body.description = form.description; // was always sent as text
      body.product_id = form.product_id ? parseInt(form.product_id) : null;
      body.price = parseFloat(form.price) || 0;
      body.moq = form.moq ? parseInt(form.moq) : null;
      for (const k of ["gst_rate", "mrp", "length_cm", "width_cm", "height_cm"]) body[k] = form[k] ? parseFloat(form[k]) : null;
      body.categories = form.categories;
      body.tags = form.tags;
      body.is_active = p.is_active;
      await apiFetch(`/admin/products/${id}`, { method: "PUT", body: JSON.stringify(body) });
      const x = await load();
      const f = toForm(x);
      setSaved(f);
      setForm(f);
      if (changed.includes("product_form")) {
        setSpecsKey((k) => k + 1);
        loadInv();
      }
      if (changed.includes("marg_code")) loadBatches();
      say(`Saved ${changed.map((k) => LABELS[k] || k).join(", ")}.`);
    } catch (e) {
      say(e.message || "Could not save", true);
    } finally {
      setSaving(false);
    }
  }, [form, saving, changed, p, id, load, loadInv, loadBatches, say]);

  useEffect(() => {
    const h = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        save();
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [save]);

  const setActive = async (on) => {
    try {
      await apiFetch(`/admin/products/${id}`, { method: "PUT", body: JSON.stringify({ is_active: on }) });
      setP((x) => ({ ...x, is_active: on }));
      say(on ? "Showing in the app again." : "Hidden from partners.", false, on ? null : { label: "Undo", run: () => setActive(true) });
    } catch (e) {
      say(e.message || "Could not change it", true);
    }
  };

  const makeCurrent = async (b) => {
    try {
      await apiFetch(`/admin/products/${id}/batches/${b.id}/current`, { method: "PUT" });
      // the endpoint copies the batch MRP into the product
      if (b.mrp != null) {
        setForm((f) => ({ ...f, mrp: String(b.mrp) }));
        setSaved((f) => ({ ...f, mrp: String(b.mrp) }));
        setP((x) => ({ ...x, mrp: b.mrp }));
      }
      await loadBatches();
      say(`${b.curbatch} is now the current batch${b.mrp != null ? ` — MRP ₹${b.mrp}` : ""}.`);
    } catch (e) {
      say(e.message || "Could not set the current batch", true);
    }
  };

  if (failed) return <p className="text-gray-600">{failed}</p>;
  if (!p || !form) return <PageSkeleton />;

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const current = batches.find((b) => b.is_current) || null;
  const stock = batches.reduce((s, b) => s + Number(b.stock || 0), 0);
  const licence = licences.find((t) => t.id === p.licence_type_id);
  const price = parseFloat(form.price), mrp = parseFloat(form.mrp);
  const pct = price && mrp ? Math.round((price / mrp) * 100) : null;
  const contentOf = {
    images: (p.images || []).some((i) => !i.hidden), description: !!form.description.trim(), benefits: !!form.key_benefits.trim(),
    ingredients: !!form.key_ingredients.trim(), directions: !!form.direction_for_use.trim(), safety: !!form.safety_information.trim(),
    edetailing: !!form.edetailing.trim(), audio: !!p.audio_url,
  };
  const ctx = { id, p, form, setForm, set, say, confirm: setAsk };

  return (
    <div className={dirty ? "pb-24" : ""}>
      <PageHeader
        icon={Package}
        above={<BackLink fallback="/panel/products" fallbackLabel="Products" className="inline-flex items-center gap-1 text-[13px] text-white/60 hover:text-white" />}
        title={p.name}
        subtitle={
          <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="tabular-nums">#{p.product_id}</span>
            {inv?.inventory_code && <span className="font-mono">· {inv.inventory_code}</span>}
            {p.marg_code ? (
              <span className="inline-flex items-center gap-1">· <Link2 className="size-3" /> Marg {p.marg_code}</span>
            ) : (
              <span className="text-gold-300">· not linked to Marg</span>
            )}
            {p.product_form && <span>· {p.product_form}</span>}
          </span>
        }
        actions={<ActiveSwitch on={p.is_active} onChange={(on) => (on ? setActive(true) : setAsk({ title: `Hide ${p.name}?`, body: "Partners stop seeing it in the app and can't order it. You can show it again any time.", confirm: "Hide product", run: () => setActive(false) }))} />}
        tabs={TABS.map((t) => ({ ...t, count: t.k === "media" ? (p.images || []).length : undefined }))}
        active={tab}
        onTab={setTab}
        aside={<span className="hidden md:inline-flex items-center gap-2 text-[12px] text-white/60">Content <ContentMeterOnDark p={{ content: contentOf }} /></span>}
      />

      {/* facts strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 mb-5 -mt-2">
        <Fact label="Price" icon={Receipt}>{form.price ? <Money v={price} className="font-semibold text-gray-900" /> : "—"}{pct != null && <span className="text-[12px] text-gray-500"> · {pct}% of MRP</span>}</Fact>
        <Fact label="MRP" icon={Tag}>{form.mrp ? <Money v={mrp} className="font-semibold text-gray-900" /> : <span className="text-amber-700">Not set</span>}{form.mrp_unit && <span className="text-[12px] text-gray-500"> / {form.mrp_unit}</span>}</Fact>
        <Fact label="MOQ" icon={Boxes}><span className="font-semibold text-gray-900 tabular-nums">{form.moq || 1}</span></Fact>
        <Fact label="Current batch" icon={PackageOpen}>
          {current ? (
            <span className="text-gray-900">
              <span className="font-mono font-medium">{current.curbatch}</span>
              {current.exp && <span className={`text-[13px] ${monthsLeft(expIso(current.exp)) < 6 ? "text-red-600" : "text-gray-500"}`}> · exp {fmtExp(expIso(current.exp))}</span>}
            </span>
          ) : batches.length ? <span className="text-amber-700">None marked</span> : <span className="text-gray-400">No Marg batch</span>}
        </Fact>
        <Fact label="Marg stock" icon={Boxes}>{batches.length ? <span className="font-semibold text-gray-900 tabular-nums">{Math.round(stock).toLocaleString("en-IN")}</span> : "—"}{batches.length > 1 && <span className="text-[12px] text-gray-500"> · {batches.length} batches</span>}</Fact>
        <Fact label="Licence" icon={BadgeCheck}>{licence ? <span className="font-semibold text-gray-900">{licence.name}</span> : <button type="button" onClick={() => setTab("details")} className="text-amber-700 font-medium hover:underline">Not set</button>}</Fact>
      </div>

      {tab === "overview" && <Overview {...ctx} categories={categories} tagOptions={tagOptions} units={units} batches={batches} current={current} makeCurrent={makeCurrent} contentOf={contentOf} goTab={setTab} />}
      {tab === "details" && <Details {...ctx} forms={forms} inv={inv} licences={licences} onPatch={(lt) => setP((x) => ({ ...x, ...lt }))} reloadBatches={loadBatches} />}
      {tab === "content" && <ContentTab {...ctx} contentOf={contentOf} goTab={setTab} />}
      {tab === "media" && <MediaTab id={id} p={p} onReload={load} say={say} confirm={setAsk} />}
      {tab === "specs" && (
        <div className="max-w-4xl">
          <ProductSpecsSection key={specsKey} productId={id} formChanged={(form.product_form || "") !== (saved.product_form || "")} />
        </div>
      )}
      {tab === "visibility" && (
        <div className="max-w-4xl">
          <ProductVisibilityPanel productId={id} />
        </div>
      )}

      {dirty && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 w-[min(94vw,760px)] rounded-2xl bg-navy-900 text-white shadow-2xl shadow-navy-950/30 ring-1 ring-white/10 px-4 py-3 flex items-center gap-3">
          <Pencil className="size-4 text-gold-300 shrink-0" />
          <span className="text-[14px] min-w-0">
            <span className="font-semibold">{changed.length} unsaved change{changed.length === 1 ? "" : "s"}</span>
            <span className="text-white/60 truncate hidden sm:inline"> · {changed.map((k) => LABELS[k] || k).join(", ")}</span>
          </span>
          <span className="ml-auto flex items-center gap-2 shrink-0">
            <button type="button" onClick={() => setForm(saved)} disabled={saving}
              className="h-9 px-3 rounded-lg text-[14px] font-medium text-white/80 hover:text-white hover:bg-white/10 inline-flex items-center gap-1.5">
              <RotateCcw className="size-4" /> Discard
            </button>
            <button type="button" onClick={save} disabled={saving}
              className="h-9 px-4 rounded-lg text-[14px] font-semibold bg-gold-400 text-navy-950 hover:bg-gold-300 inline-flex items-center gap-1.5 disabled:opacity-60">
              <Save className="size-4" /> {saving ? "Saving…" : "Save"}
              <kbd className="hidden sm:inline text-[11px] font-medium opacity-60 ml-1">Ctrl S</kbd>
            </button>
          </span>
        </div>
      )}
      <ConfirmDialog ask={ask} onClose={() => setAsk(null)} />
      {toast}
    </div>
  );
}

// Marg's raw YYYYMMDD expiry → YYYY-MM-DD
const expIso = (raw) => {
  const t = (raw || "").trim();
  return t.length === 8 ? `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}` : null;
};

// ---- tabs --------------------------------------------------------------------------

function Overview({ form, setForm, set, categories, tagOptions, units, batches, current, makeCurrent, contentOf, goTab }) {
  const toggle = (k, v) => setForm((f) => ({ ...f, [k]: f[k].includes(v) ? f[k].filter((x) => x !== v) : [...f[k], v] }));
  const tagColor = (n) => tagOptions.find((t) => t.name === n)?.color || "#6B7280";
  return (
    <div className="grid lg:grid-cols-[1fr_340px] gap-5 items-start">
      <div className="space-y-5">
        <Card title="Name and price" icon={Receipt}>
          <Field label="Name"><input value={form.name} onChange={set("name")} className={inputCls} /></Field>
          <Field label="Description" hint="Shown under the name in the app."><textarea value={form.description} onChange={set("description")} rows={3} className={`${inputCls} h-auto py-2`} /></Field>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Field label="Selling price (₹)" className="mb-0"><input type="number" step="0.01" value={form.price} onChange={set("price")} className={inputCls} /></Field>
            <Field label="MRP (₹)" className="mb-0"><input type="number" step="0.01" value={form.mrp} onChange={set("mrp")} className={inputCls} /></Field>
            <Field label="MRP per" className="mb-0">
              <select value={form.mrp_unit} onChange={set("mrp_unit")} className={inputCls}>
                <option value="">—</option>
                {form.mrp_unit && !units.includes(form.mrp_unit) && <option value={form.mrp_unit}>{form.mrp_unit}</option>}
                {units.map((u) => <option key={u} value={u}>{u}</option>)}
              </select>
            </Field>
            <Field label="MOQ" className="mb-0"><input type="number" min="1" placeholder="1" value={form.moq} onChange={set("moq")} className={inputCls} /></Field>
          </div>
        </Card>

        <Card title="Marg batches" icon={PackageOpen} info="The current batch is the one the MRP follows. When it sells out, the Marg sync moves on to the next batch with stock (earliest expiry first) and the MRP goes with it. Picking one here does the same by hand.">
          {batches.length === 0 ? (
            <p className="text-[14px] text-gray-500">No batches — link the product to Marg under Details first.</p>
          ) : (
            <div className="rounded-lg border border-gray-200 overflow-hidden">
              <table className="w-full text-[14px]">
                <thead className="bg-gray-50 text-[12px] font-semibold uppercase tracking-wide text-gray-500">
                  <tr><th className="text-left px-3 py-2">Batch</th><th className="text-left px-3 py-2">Expiry</th><th className="text-right px-3 py-2">MRP</th><th className="text-right px-3 py-2">Stock</th><th className="px-3 py-2" /></tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {batches.map((b) => {
                    const st = Number(b.stock || 0);
                    const m = monthsLeft(expIso(b.exp));
                    const mrpOff = b.is_current && b.mrp != null && form.mrp && Math.abs(Number(b.mrp) - parseFloat(form.mrp)) > 0.5;
                    return (
                      <tr key={b.id} className={b.is_current ? "bg-emerald-50/50" : st <= 0 ? "text-gray-400" : ""}>
                        <td className="px-3 py-2 font-mono">{b.curbatch || "—"}</td>
                        <td className={`px-3 py-2 tabular-nums ${m != null && m < 6 ? "text-red-600" : m != null && m < 9 ? "text-amber-700" : ""}`}>{fmtExp(expIso(b.exp)) || "—"}</td>
                        <td className="px-3 py-2 text-right">{b.mrp != null ? <Money v={b.mrp} /> : "—"}{mrpOff && <div className="text-[11px] text-amber-700">MRP above differs</div>}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{Math.round(st).toLocaleString("en-IN")}</td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          {b.is_current ? (
                            <span className="inline-flex items-center gap-1 text-[12px] font-medium text-emerald-700"><CircleCheck className="size-3.5" /> Current</span>
                          ) : st > 0 ? (
                            <Btn size="sm" onClick={() => makeCurrent(b)}>Make current</Btn>
                          ) : (
                            <span className="text-[12px]">no stock</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      <div className="space-y-5">
        <Card title="Categories" icon={Tag}>
          <div className="flex flex-wrap gap-1.5 mb-2">
            {form.categories.length === 0 && <span className="text-[13px] text-amber-700">No category — partners can&apos;t find it by browsing.</span>}
            {form.categories.map((c) => (
              <span key={c} className="inline-flex items-center gap-1 h-7 pl-2.5 pr-1 rounded-full bg-indigo-50 text-indigo-800 ring-1 ring-inset ring-indigo-200 text-[13px]">
                {c}
                <button type="button" onClick={() => toggle("categories", c)} className="p-0.5 rounded-full hover:bg-indigo-100" aria-label={`Remove ${c}`}>×</button>
              </span>
            ))}
          </div>
          <Popover width="w-72" button={({ toggle: t }) => <Btn size="sm" icon={Pencil} onClick={t}>Change</Btn>}>
            <CategoryPicker options={categories} value={form.categories} onToggle={(c) => toggle("categories", c)} />
          </Popover>
        </Card>
        {tagOptions.length > 0 && (
          <Card title="Tags" icon={Sparkles} info="Small labels on the product card in the app, such as BestSeller.">
            <div className="flex flex-wrap gap-1.5">
              {tagOptions.map((t) => {
                const on = form.tags.includes(t.name);
                return (
                  <button key={t.name} type="button" onClick={() => toggle("tags", t.name)}
                    style={on ? { backgroundColor: tagColor(t.name), borderColor: tagColor(t.name) } : undefined}
                    className={`h-7 px-2.5 rounded-full border text-[13px] font-medium ${on ? "text-white" : "border-gray-300 text-gray-600 hover:border-gray-400"}`}>
                    {t.name}
                  </button>
                );
              })}
            </div>
          </Card>
        )}
        <Card title="Content" icon={BookOpen} actions={<ContentMeter p={{ content: contentOf }} />}>
          <ul className="space-y-1.5">
            {CONTENT.map((c) => (
              <li key={c.k}>
                <button type="button" onClick={() => goTab(c.k === "images" || c.k === "audio" ? "media" : c.k === "description" ? "overview" : "content")}
                  className="w-full flex items-center gap-2 text-left text-[14px] rounded-md px-1 -mx-1 py-0.5 hover:bg-gray-50">
                  <c.icon className={`size-4 ${contentOf[c.k] ? "text-emerald-600" : "text-gray-300"}`} />
                  <span className={contentOf[c.k] ? "text-gray-800" : "text-gray-500"}>{c.label}</span>
                  {!contentOf[c.k] && <span className="ml-auto text-[12px] text-amber-700">Add</span>}
                </button>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}

function Details({ id, p, form, set, setForm, say, forms, inv, licences, onPatch, reloadBatches }) {
  const hsn = useHsnLookup();
  const [unlockId, setUnlockId] = useState(false);
  const [margBusy, setMargBusy] = useState(false);
  const [licBusy, setLicBusy] = useState(false);
  const isFood = (lid) => licences.some((t) => t.id === lid && t.name.toLowerCase() === "food");

  const saveLicence = async (lid, food) => {
    setLicBusy(true);
    try {
      await apiFetch(`/admin/products/${id}/licence-type`, { method: "PUT", body: JSON.stringify({ licence_type_id: lid, food_type: food || null }) });
      onPatch({ licence_type_id: lid, food_type: food || null });
      say("Licence saved.");
    } catch (e) {
      say(e.message || "Could not save the licence", true);
    } finally {
      setLicBusy(false);
    }
  };
  const saveMarg = async () => {
    setMargBusy(true);
    try {
      const code = form.marg_code.trim() || null;
      await apiFetch(`/admin/products/${id}`, { method: "PUT", body: JSON.stringify({ marg_code: code }) });
      onPatch({ marg_code: code });
      setForm((f) => ({ ...f, marg_code: form.marg_code.trim() }));
      reloadBatches();
      say(code ? `Linked to Marg ${code}.` : "Marg link removed.");
    } catch (e) {
      say(e.message || "Could not save the Marg code", true);
    } finally {
      setMargBusy(false);
    }
  };

  return (
    <div className="grid lg:grid-cols-2 gap-5 items-start">
      <div className="space-y-5">
        <Card title="Marg link" icon={Link2} info="The Marg base code ties the product to Marg: its batches, stock and MRP come from there. Find it on the Marg Products page.">
          <div className="flex gap-2">
            <input value={form.marg_code} onChange={set("marg_code")} placeholder="e.g. 1002126" className={`${inputCls} font-mono`} />
            <Btn variant="primary" busy={margBusy} disabled={(form.marg_code.trim() || null) === (p.marg_code || null)} onClick={saveMarg}>Save link</Btn>
          </div>
          <p className="text-[12px] text-gray-500 mt-1.5">Saves on its own. <Link href="/panel/marg-products" className="text-indigo-700 hover:underline">Find a code in Marg Products</Link></p>
        </Card>

        <Card title="Tax" icon={Receipt}>
          <div className="grid grid-cols-[1fr_140px] gap-3">
            <Field label="HSN code" className="mb-0">
              <div className="flex gap-2">
                <input value={form.hsn_code} onChange={(e) => { set("hsn_code")(e); hsn.reset(); }}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); hsn.lookup(form.hsn_code); } }} className={inputCls} />
                <Btn onClick={() => hsn.lookup(form.hsn_code)} busy={hsn.loading} disabled={!form.hsn_code.trim()}>Check</Btn>
              </div>
            </Field>
            <Field label="GST %" className="mb-0"><input type="number" step="0.0001" value={form.gst_rate} onChange={set("gst_rate")} className={inputCls} /></Field>
          </div>
          {hsn.error && <p className="text-[13px] text-red-600 mt-2">{hsn.error}</p>}
          {hsn.result && <div className="mt-3"><HsnResult result={hsn.result} compact /></div>}
        </Card>

        <Card title="Licence" icon={Shield} info="The regulatory licence it is sold under. The list is kept under Products › Licence Types. Saves on its own.">
          <select value={p.licence_type_id ?? ""} disabled={licBusy}
            onChange={(e) => {
              const lid = e.target.value === "" ? null : Number(e.target.value);
              saveLicence(lid, isFood(lid) ? p.food_type : null);
            }} className={inputCls}>
            <option value="">Not classified</option>
            {licences.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          {isFood(p.licence_type_id) && (
            <Field label="Veg / non-veg" hint="The FSSAI green or brown mark." className="mt-3 mb-0">
              <select value={p.food_type || ""} disabled={licBusy} onChange={(e) => saveLicence(p.licence_type_id, e.target.value)} className={inputCls}>
                <option value="">Not set</option><option value="Veg">Veg</option><option value="Non-Veg">Non-Veg</option>
              </select>
            </Field>
          )}
        </Card>
      </div>

      <div className="space-y-5">
        <Card title="Form and warehouse" icon={Boxes}>
          <Field label="Product form" hint="Tablet, Syrup, Cream… Sets the warehouse zone and gives the inventory code.">
            <select value={form.product_form} onChange={set("product_form")} className={inputCls}>
              <option value="">Not set</option>
              {form.product_form && !forms.includes(form.product_form) && <option value={form.product_form}>{form.product_form}</option>}
              {forms.map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
          </Field>
          <div className="flex items-center gap-2 rounded-lg bg-gray-50 ring-1 ring-gray-200 px-3 py-2">
            <span className="text-[13px] text-gray-600">Inventory code</span>
            {inv?.inventory_code ? <span className="font-mono font-semibold text-gray-900">{inv.inventory_code}</span> : <span className="text-[13px] text-gray-400">given when a form is saved</span>}
            <span className="ml-auto text-[12px] text-gray-500">permanent once set</span>
          </div>
        </Card>

        <Card title="Pack" icon={Package}>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Brand"><input value={form.brand_name} onChange={set("brand_name")} className={inputCls} /></Field>
            <Field label="Consume type"><input value={form.consume_type} onChange={set("consume_type")} placeholder="Oral, Topical…" className={inputCls} /></Field>
            <Field label="Pack size" className="mb-0"><input value={form.pack_size} onChange={set("pack_size")} className={inputCls} /></Field>
            <Field label="Pack form" className="mb-0"><input value={form.pack_form} onChange={set("pack_form")} placeholder="Bottle, Strip, Tube…" className={inputCls} /></Field>
          </div>
          <details className="mt-4 group">
            <summary className="cursor-pointer text-[13px] font-medium text-gray-600 hover:text-gray-900 inline-flex items-center gap-1.5 list-none">
              <Ruler className="size-4" /> More details — weight and size
              <span className="text-gray-400 font-normal">(not shown in the app)</span>
            </summary>
            <div className="grid grid-cols-4 gap-3 mt-3">
              <Field label="Weight" className="mb-0"><input value={form.product_weight} onChange={set("product_weight")} className={inputCls} /></Field>
              <Field label="Length cm" className="mb-0"><input type="number" step="0.01" value={form.length_cm} onChange={set("length_cm")} className={inputCls} /></Field>
              <Field label="Width cm" className="mb-0"><input type="number" step="0.01" value={form.width_cm} onChange={set("width_cm")} className={inputCls} /></Field>
              <Field label="Height cm" className="mb-0"><input type="number" step="0.01" value={form.height_cm} onChange={set("height_cm")} className={inputCls} /></Field>
            </div>
          </details>
        </Card>

        <Card title="Product ID" icon={Lock} info="The number partners and staff know the product by; orders and reports show it. Change it only if it was entered wrong.">
          {unlockId ? (
            <div className="flex items-center gap-2">
              <input type="number" value={form.product_id} onChange={set("product_id")} className={`${inputCls} w-40`} autoFocus />
              <span className="text-[13px] text-amber-700">Saves with the Save bar.</span>
            </div>
          ) : (
            <div className="flex items-center gap-3">
              <span className="text-[20px] font-semibold tabular-nums text-gray-900">#{form.product_id || "—"}</span>
              <Btn size="sm" icon={Pencil} onClick={() => setUnlockId(true)}>Change</Btn>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

const CONTENT_FIELDS = [
  { k: "key_benefits", c: "benefits", label: "Key benefits", rows: 3 },
  { k: "key_ingredients", c: "ingredients", label: "Key ingredients", rows: 3 },
  { k: "strength", label: "Strength", rows: 2 },
  { k: "direction_for_use", c: "directions", label: "Directions for use", rows: 3 },
  { k: "safety_information", c: "safety", label: "Safety information", rows: 3 },
  { k: "edetailing", c: "edetailing", label: "E-detailing", rows: 6, hint: "The detailing script and talking points for reps." },
];

function ContentTab({ form, set, contentOf, goTab }) {
  return (
    <div className="grid lg:grid-cols-[1fr_300px] gap-5 items-start">
      <Card title="What partners read in the app" icon={FileText}>
        {CONTENT_FIELDS.map((f) => (
          <Field key={f.k} hint={f.hint}
            label={
              <span className="inline-flex items-center gap-2">
                {f.label}
                {f.c && !contentOf[f.c] && <span className="px-1.5 h-5 rounded bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200 text-[11px] font-medium inline-flex items-center">Missing</span>}
              </span>
            }>
            <textarea value={form[f.k]} onChange={set(f.k)} rows={f.rows} className={`${inputCls} h-auto py-2 leading-relaxed`} />
          </Field>
        ))}
      </Card>
      <Card title="Checklist" icon={CircleCheck} actions={<ContentMeter p={{ content: contentOf }} />}>
        <ul className="space-y-1.5">
          {CONTENT.map((c) => (
            <li key={c.k} className="flex items-center gap-2 text-[14px]">
              <c.icon className={`size-4 ${contentOf[c.k] ? "text-emerald-600" : "text-gray-300"}`} />
              <span className={contentOf[c.k] ? "text-gray-800" : "text-gray-500"}>{c.label}</span>
              {!contentOf[c.k] && (c.k === "images" || c.k === "audio" || c.k === "description") && (
                <button type="button" onClick={() => goTab(c.k === "description" ? "overview" : "media")} className="ml-auto text-[12px] text-indigo-700 hover:underline">
                  Add in {c.k === "description" ? "Overview" : "Media"}
                </button>
              )}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

// ---- small parts -----------------------------------------------------------------

function ActiveSwitch({ on, onChange }) {
  return (
    <button type="button" onClick={() => onChange(!on)} role="switch" aria-checked={on}
      className={`h-10 inline-flex items-center gap-2.5 pl-3 pr-3.5 rounded-lg ring-1 text-[14px] font-medium transition-colors ${on ? "bg-emerald-500/15 ring-emerald-400/40 text-emerald-100 hover:bg-emerald-500/25" : "bg-white/5 ring-white/20 text-white/80 hover:bg-white/15"}`}>
      <span className={`relative w-9 h-5 rounded-full transition-colors ${on ? "bg-emerald-400" : "bg-white/25"}`}>
        <span className={`absolute top-0.5 size-4 rounded-full bg-white shadow transition-all ${on ? "left-[18px]" : "left-0.5"}`} />
      </span>
      {on ? "Active in the app" : <><EyeOff className="size-4" /> Hidden</>}
    </button>
  );
}

function ContentMeterOnDark({ p }) {
  const have = CONTENT.filter((c) => p.content[c.k]).length;
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="w-12 h-1.5 rounded-full bg-white/15 overflow-hidden">
        <span className="block h-full rounded-full bg-gold-400" style={{ width: `${(have / CONTENT.length) * 100}%` }} />
      </span>
      <span className="tabular-nums text-white/80">{have}/{CONTENT.length}</span>
    </span>
  );
}

function Fact({ label, icon: Icon, children }) {
  return (
    <div className="bg-white rounded-xl border border-stone-200 px-3.5 py-2.5">
      <div className="flex items-center gap-1.5 text-[12px] font-medium text-gray-500"><Icon className="size-3.5" /> {label}</div>
      <div className="mt-0.5 text-[15px] truncate">{children}</div>
    </div>
  );
}

function PageSkeleton() {
  return (
    <div className="animate-pulse">
      <div className="h-44 rounded-2xl bg-navy-900/90 mb-5" />
      <div className="grid grid-cols-6 gap-3 mb-5">{Array.from({ length: 6 }).map((_, i) => <div key={i} className="h-16 rounded-xl bg-white border border-stone-200" />)}</div>
      <div className="h-80 rounded-2xl bg-white border border-stone-200" />
    </div>
  );
}
