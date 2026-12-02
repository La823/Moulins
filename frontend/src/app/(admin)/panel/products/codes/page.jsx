"use client";

// Products › Inventory codes & zones. How to read a product's inventory code
// (ZONE-NUMBER-FORM/LICENCE, e.g. OS-0019-TAB/D), the warehouse's picking
// zones, and which zone each product form sits in with its 3-letter form code.
// Was /panel/warehouse-zones. Backend: GET/POST/PUT/DELETE
// /admin/warehouse-zones, PUT /admin/product-forms/{id}/zone.

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Barcode, CircleAlert, Pencil, Plus, Trash2, Warehouse } from "lucide-react";
import { apiFetch } from "@/lib/api";
import PageHeader from "@/components/admin/ui/PageHeader";
import ProductsSections from "@/components/admin/products/ProductsSections";
import { ConfirmDialog } from "@/components/admin/products/ui";
import { Btn, Empty, IconBtn, SearchBox, cardCls, inputCls, smallInputCls, thCls, useToast } from "@/components/admin/ui/kit";

// one colour per zone, in sort order, so a zone reads the same everywhere
const ZONE_TONES = [
  "bg-sky-50 text-sky-800 ring-sky-200",
  "bg-violet-50 text-violet-800 ring-violet-200",
  "bg-rose-50 text-rose-800 ring-rose-200",
  "bg-amber-50 text-amber-800 ring-amber-200",
  "bg-emerald-50 text-emerald-800 ring-emerald-200",
  "bg-indigo-50 text-indigo-800 ring-indigo-200",
];
const BLANK = { code: "", name: "", description: "", scope: "" };

export default function CodesAndZones() {
  const [zones, setZones] = useState(null);
  const [forms, setForms] = useState([]);
  const [failed, setFailed] = useState("");
  const [editing, setEditing] = useState(null); // zone id, or "new"
  const [q, setQ] = useState("");
  const [ask, setAsk] = useState(null);
  const [toast, say] = useToast();

  const load = useCallback(
    () =>
      apiFetch("/admin/warehouse-zones")
        .then((d) => {
          setZones(d.zones || []);
          setForms(d.forms || []);
        })
        .catch((e) => setFailed(e.message || "Could not load the zones")),
    [],
  );
  useEffect(() => {
    load();
  }, [load]);

  const tone = useMemo(() => Object.fromEntries((zones || []).map((z, i) => [z.code, ZONE_TONES[i % ZONE_TONES.length]])), [zones]);

  const saveZone = async (z, d) => {
    const body = { code: d.code.trim().toUpperCase(), name: d.name.trim(), description: d.description.trim() || null, scope: d.scope.trim() || null };
    try {
      if (z) await apiFetch(`/admin/warehouse-zones/${z.id}`, { method: "PUT", body: JSON.stringify({ ...body, sort_order: z.sort_order }) });
      else await apiFetch("/admin/warehouse-zones", { method: "POST", body: JSON.stringify({ ...body, sort_order: (zones?.length || 0) + 1 }) });
      setEditing(null);
      say(z ? `Zone ${body.code} saved.` : `Zone ${body.code} added.`);
      load();
    } catch (e) {
      say(e.message || "Could not save the zone", true);
    }
  };
  const askDelete = (z) =>
    setAsk({
      tone: "danger",
      title: `Delete zone ${z.code} — ${z.name}?`,
      body: z.form_count
        ? `${z.form_count} product form${z.form_count === 1 ? "" : "s"} in it will have no zone. No products are deleted, and their inventory codes stay as they are.`
        : "Nothing is in this zone.",
      confirm: "Delete zone",
      run: async () => {
        try {
          await apiFetch(`/admin/warehouse-zones/${z.id}`, { method: "DELETE" });
          say(`Zone ${z.code} deleted.`);
          load();
        } catch (e) {
          say(e.message || "Could not delete it", true);
        }
      },
    });

  const saveForm = async (f, zoneId, formCode) => {
    setForms((fs) => fs.map((x) => (x.id === f.id ? { ...x, zone_id: zoneId, form_code: formCode } : x)));
    try {
      await apiFetch(`/admin/product-forms/${f.id}/zone`, { method: "PUT", body: JSON.stringify({ zone_id: zoneId, form_code: formCode || null }) });
      say(`${f.name} saved.`);
      load();
    } catch (e) {
      say(e.message || "Could not save it", true);
      load(); // put the row back as it was
    }
  };

  const unassigned = forms.filter((f) => f.zone_id == null);
  const shownForms = forms.filter((f) => !q || `${f.name} ${f.form_code || ""}`.toLowerCase().includes(q.toLowerCase()));

  return (
    <>
      <PageHeader
        above={<ProductsSections here="/panel/products/codes" />}
        icon={Barcode}
        title="Inventory codes & zones"
        subtitle="Where each product sits in the warehouse, and what its inventory code means."
      />

      {failed ? (
        <div className={cardCls}><Empty icon={CircleAlert} title="Couldn't load this">{failed}</Empty></div>
      ) : !zones ? (
        <div className="space-y-4 animate-pulse">
          <div className={`${cardCls} h-36`} />
          <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-3">{[0, 1, 2, 3].map((i) => <div key={i} className={`${cardCls} h-40`} />)}</div>
        </div>
      ) : (
        <div className="space-y-6">
          <CodeAnatomy />

          {/* zones */}
          <section>
            <SectionTitle title="Warehouse zones" sub="The picking areas. A product's zone comes from its form." />
            <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-3">
              {zones.map((z) =>
                editing === z.id ? (
                  <ZoneForm key={z.id} zone={z} onSave={(d) => saveZone(z, d)} onCancel={() => setEditing(null)} />
                ) : (
                  <div key={z.id} className={`${cardCls} p-4 flex flex-col`}>
                    <div className="flex items-start gap-3">
                      <span className={`h-9 min-w-11 px-2 rounded-lg ring-1 ring-inset flex items-center justify-center font-mono text-[15px] font-bold ${tone[z.code]}`}>{z.code}</span>
                      <div className="min-w-0 flex-1">
                        <div className="text-[15px] font-semibold text-gray-900 leading-tight">{z.name}</div>
                        <Link href={`/panel/products?zone=${encodeURIComponent(z.code)}`} className="text-[13px] text-indigo-700 hover:underline tabular-nums">
                          {z.product_count.toLocaleString("en-IN")} products
                        </Link>
                        <span className="text-[13px] text-gray-500"> · {z.form_count} form{z.form_count === 1 ? "" : "s"}</span>
                      </div>
                      <div className="flex -mr-1.5 -mt-1">
                        <IconBtn icon={Pencil} label={`Edit ${z.code}`} onClick={() => setEditing(z.id)} />
                        <IconBtn icon={Trash2} tone="red" label={`Delete ${z.code}`} onClick={() => askDelete(z)} />
                      </div>
                    </div>
                    {z.description && <p className="mt-3 text-[13px] text-gray-700 leading-snug">{z.description}</p>}
                    {z.scope && <p className="mt-1.5 text-[12px] text-gray-500 leading-snug">{z.scope}</p>}
                  </div>
                ),
              )}
              {editing === "new" ? (
                <ZoneForm onSave={(d) => saveZone(null, d)} onCancel={() => setEditing(null)} />
              ) : (
                <button type="button" onClick={() => setEditing("new")}
                  className="rounded-2xl border-2 border-dashed border-stone-300 text-gray-500 hover:text-gray-800 hover:border-gray-400 hover:bg-white/60 flex items-center justify-center gap-2 min-h-32 text-[14px] font-medium transition-colors">
                  <Plus className="size-4" /> Add a zone
                </button>
              )}
            </div>
          </section>

          {/* forms */}
          <section>
            <SectionTitle title="Product forms" sub="Each form sits in one zone and has a 3-letter code (TAB, CAP…). Changes save at once." />
            {unassigned.length > 0 && (
              <div className="mb-3 flex items-start gap-2 px-4 py-3 rounded-xl bg-amber-50 ring-1 ring-inset ring-amber-200 text-[14px] text-amber-900">
                <CircleAlert className="size-4 mt-0.5 shrink-0" />
                <span>{unassigned.length} form{unassigned.length === 1 ? " has" : "s have"} no zone yet: {unassigned.map((f) => f.name).join(", ")}.</span>
              </div>
            )}
            <div className={cardCls}>
              <div className="px-4 py-3 border-b border-gray-100 flex items-center gap-3">
                <SearchBox value={q} onChange={setQ} placeholder="Find a form" className="w-full max-w-xs" />
                <span className="ml-auto text-[13px] text-gray-500 tabular-nums">{forms.length} forms</span>
              </div>
              {shownForms.length === 0 ? (
                <Empty icon={Warehouse} title="No form matches" />
              ) : (
                <table className="w-full text-[14px]">
                  <thead className="bg-gray-50/80 border-b border-gray-200">
                    <tr>
                      <th className={`${thCls} text-left`}>Form</th>
                      <th className={`${thCls} text-left w-32`}>Form code</th>
                      <th className={`${thCls} text-left w-64`}>Zone</th>
                      <th className={`${thCls} text-right w-32`}>Products</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {shownForms.map((f) => (
                      <tr key={f.id} className={f.zone_id == null ? "bg-amber-50/50" : "hover:bg-gray-50/70"}>
                        <td className="px-4 py-2 font-medium text-gray-900">{f.name}</td>
                        <td className="px-4 py-2">
                          <FormCode value={f.form_code || ""} onSave={(v) => saveForm(f, f.zone_id, v)} />
                        </td>
                        <td className="px-4 py-2">
                          <select value={f.zone_id ?? ""} onChange={(e) => saveForm(f, e.target.value === "" ? null : Number(e.target.value), f.form_code)}
                            className={`${smallInputCls} w-full ${f.zone_id == null ? "!border-amber-300" : ""}`}>
                            <option value="">No zone</option>
                            {zones.map((z) => <option key={z.id} value={z.id}>{z.code} — {z.name}</option>)}
                          </select>
                        </td>
                        <td className="px-4 py-2 text-right tabular-nums">
                          {f.product_count ? (
                            <Link href={`/panel/products?form=${encodeURIComponent(f.name)}`} className="text-indigo-700 hover:underline">{f.product_count}</Link>
                          ) : (
                            <span className="text-gray-400">0</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </section>
        </div>
      )}

      <ConfirmDialog ask={ask} onClose={() => setAsk(null)} />
      {toast}
    </>
  );
}

function SectionTitle({ title, sub }) {
  return (
    <div className="mb-3">
      <h3 className="text-[17px] font-semibold text-gray-900">{title}</h3>
      {sub && <p className="text-[13px] text-gray-500">{sub}</p>}
    </div>
  );
}

// How to read a code: each part under its label.
const PARTS = [
  { v: "OS", label: "Zone", note: "where it's kept", cls: "bg-sky-50 text-sky-800 ring-sky-200" },
  { v: "0019", label: "Number", note: "the product's own", cls: "bg-gray-100 text-gray-800 ring-gray-200" },
  { v: "TAB", label: "Form", note: "tablet, capsule…", cls: "bg-violet-50 text-violet-800 ring-violet-200" },
  { v: "D", label: "Licence", note: "D drug · F food · C cosmetic", cls: "bg-emerald-50 text-emerald-800 ring-emerald-200" },
];
function CodeAnatomy() {
  return (
    <section className={`${cardCls} p-5`}>
      <div className="text-[13px] font-medium text-gray-500 mb-3">Reading an inventory code</div>
      <div className="flex flex-wrap items-start gap-x-1.5 gap-y-3">
        {PARTS.map((p, i) => (
          <div key={p.label} className="flex items-start gap-1.5">
            {i > 0 && <span className="pt-2 font-mono text-[22px] text-gray-300">{i === 3 ? "/" : "-"}</span>}
            <div className="text-center">
              <div className={`h-12 px-3 rounded-xl ring-1 ring-inset flex items-center justify-center font-mono text-[24px] font-bold tracking-wide ${p.cls}`}>{p.v}</div>
              <div className="mt-1.5 text-[13px] font-semibold text-gray-800">{p.label}</div>
              <div className="text-[12px] text-gray-500 max-w-36">{p.note}</div>
            </div>
          </div>
        ))}
      </div>
      <p className="mt-4 text-[13px] text-gray-600">
        Find a product by its code in the <Link href="/panel/products" className="text-indigo-700 font-medium hover:underline">catalogue</Link> search. Some older products still have a short code like <span className="font-mono">T-257</span>.
      </p>
    </section>
  );
}

function ZoneForm({ zone, onSave, onCancel }) {
  const [d, setD] = useState(zone ? { code: zone.code, name: zone.name, description: zone.description || "", scope: zone.scope || "" } : BLANK);
  const [busy, setBusy] = useState(false);
  const ok = d.code.trim() && d.name.trim();
  const save = async () => {
    setBusy(true);
    await onSave(d);
    setBusy(false);
  };
  const set = (k) => (e) => setD({ ...d, [k]: e.target.value });
  return (
    <div className={`${cardCls} p-4 space-y-2.5 ring-2 ring-indigo-200`}>
      <div className="flex gap-2">
        <input value={d.code} onChange={set("code")} placeholder="OS" maxLength={4} aria-label="Zone code" className={`${inputCls} !w-20 font-mono uppercase`} />
        <input value={d.name} onChange={set("name")} placeholder="Zone name" aria-label="Zone name" autoFocus className={inputCls} />
      </div>
      <textarea value={d.description} onChange={set("description")} rows={2} placeholder="How things are stored here (optional)" aria-label="Handling" className={`${inputCls} h-auto py-2 text-[13px]`} />
      <input value={d.scope} onChange={set("scope")} placeholder="What goes here (optional)" aria-label="Scope" className={`${inputCls} text-[13px]`} />
      <div className="flex justify-end gap-2 pt-1">
        <Btn size="sm" onClick={onCancel}>Cancel</Btn>
        <Btn size="sm" variant="primary" busy={busy} disabled={!ok} onClick={save}>{zone ? "Save" : "Add zone"}</Btn>
      </div>
    </div>
  );
}

// the 3-letter form code: saves when you leave the box or press Enter
function FormCode({ value, onSave }) {
  const [v, setV] = useState(value);
  const [src, setSrc] = useState(value);
  if (src !== value) {
    setSrc(value);
    setV(value);
  }
  return (
    <input value={v} maxLength={3} placeholder="TAB" aria-label="Form code"
      onChange={(e) => setV(e.target.value.toUpperCase())}
      onBlur={() => { const t = v.trim(); if (t !== value) onSave(t); }}
      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { setV(value); e.currentTarget.blur(); } }}
      className={`${smallInputCls} w-20 font-mono uppercase tracking-wide`} />
  );
}
