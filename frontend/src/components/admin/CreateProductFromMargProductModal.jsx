"use client";

// Create a catalogue product from a Marg product: a side drawer with what
// Marg already knows filled in (name, rate, MRP, stock, company, salt).
// Categories, images and content follow on the product page.
// Backend: POST /admin/marg-products/{base_code}/create-product → { id }.

import { useState } from "react";
import { Link2, X } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { Btn, Field, inputCls } from "@/components/admin/ui/kit";

// Marg's salt, to start the Composition box with, unless it is a short code
// like "SGB" (Marg's placeholder on 500+ products) rather than a salt name;
// three products went live with "SGB" as their composition that way.
function realSalt(salt) {
  const s = salt?.trim() || "";
  return /^[A-Z0-9]{1,4}$/.test(s) ? "" : s;
}

// onCreated(id): called with the new product's id
export default function CreateProductFromMargProductModal({ product, onClose, onCreated }) {
  const [form, setForm] = useState({
    name: product.name?.trim() || "",
    price: product.rate && product.rate > 0 ? String(product.rate) : "",
    mrp: product.mrp != null ? String(product.mrp) : "",
    stock: product.total_stock != null ? String(Math.max(0, Math.floor(product.total_stock))) : "0",
    brand_name: product.company?.trim() || "",
    key_ingredients: realSalt(product.salt),
    moq: "1",
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    const price = parseFloat(form.price);
    if (!form.name.trim() || !(price > 0)) return;
    setSubmitting(true);
    setError("");
    try {
      const res = await apiFetch(`/admin/marg-products/${encodeURIComponent(product.base_code)}/create-product`, {
        method: "POST",
        body: JSON.stringify({
          name: form.name.trim(),
          price,
          mrp: form.mrp ? parseFloat(form.mrp) : undefined,
          stock: parseInt(form.stock, 10) || 0,
          moq: parseInt(form.moq, 10) || 1,
          brand_name: form.brand_name.trim() || undefined,
          key_ingredients: form.key_ingredients.trim() || undefined,
        }),
      });
      onCreated?.(res?.id);
    } catch (err) {
      setError(err.message || "Could not create product");
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-navy-950/30" onMouseDown={(e) => e.target === e.currentTarget && !submitting && onClose()}>
      <form onSubmit={handleSubmit} className="w-full max-w-md h-full bg-white shadow-2xl flex flex-col">
        <div className="px-5 py-4 border-b border-gray-200 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-[17px] font-semibold text-gray-900">Create product</h3>
            <p className="text-[13px] text-gray-500 inline-flex items-center gap-1"><Link2 className="size-3.5" /> Linked to Marg {product.base_code}</p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100" aria-label="Close"><X className="size-5" /></button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">
          <Field label="Name"><input value={form.name} onChange={set("name")} required autoFocus className={inputCls} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Selling price (₹)" hint={!(product.rate > 0) ? "Not on the Marg record — enter it." : "Marg's rate."}>
              <input type="number" step="0.01" min="0.01" value={form.price} onChange={set("price")} required className={inputCls} />
            </Field>
            <Field label="MRP (₹)"><input type="number" step="0.01" min="0" value={form.mrp} onChange={set("mrp")} className={inputCls} /></Field>
            <Field label="Stock"><input type="number" min="0" value={form.stock} onChange={set("stock")} className={inputCls} /></Field>
            <Field label="MOQ"><input type="number" min="1" value={form.moq} onChange={set("moq")} className={inputCls} /></Field>
          </div>
          <Field label="Brand / manufacturer"><input value={form.brand_name} onChange={set("brand_name")} className={inputCls} /></Field>
          <Field label="Key ingredients / salt" hint={product.salt && !realSalt(product.salt) ? `Marg has "${product.salt.trim()}", a placeholder — left blank.` : undefined}>
            <input value={form.key_ingredients} onChange={set("key_ingredients")} className={inputCls} />
          </Field>
          <p className="text-[13px] text-gray-500">Categories, images and content are added on the product page next.</p>
          {error && <p className="text-[13px] text-red-600 mt-3">{error}</p>}
        </div>
        <div className="px-5 py-3 border-t border-gray-200 flex justify-end gap-2">
          <Btn onClick={onClose} disabled={submitting}>Cancel</Btn>
          <Btn type="submit" variant="primary" busy={submitting}>Create product</Btn>
        </div>
      </form>
    </div>
  );
}
