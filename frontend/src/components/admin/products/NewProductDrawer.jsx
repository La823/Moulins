"use client";

// A short "New product" drawer: the few fields a product needs to exist
// (name, price, MOQ, categories, images), then straight to its product page
// for the rest. Most products are made from Marg instead (Marg Products ›
// Create product), which fills the Marg link, MRP and batch.
// Backend: POST /admin/products, then the image upload + attach calls.

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, ImagePlus, X } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { Btn, Field, inputCls } from "@/components/admin/ui/kit";
import { CategoryPicker } from "./ui";

async function uploadImage(file) {
  const { upload_url, key } = await apiFetch("/admin/products/upload-url", { method: "POST", body: JSON.stringify({ filename: file.name }) });
  await fetch(upload_url, { method: "PUT", body: file, headers: { "Content-Type": file.type } });
  return key;
}

export default function NewProductDrawer({ categories, onClose }) {
  const router = useRouter();
  const [f, setF] = useState({ name: "", price: "", moq: "", product_id: "" });
  const [cats, setCats] = useState([]);
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const save = async (e) => {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      const { id } = await apiFetch("/admin/products", {
        method: "POST",
        body: JSON.stringify({
          product_id: f.product_id ? parseInt(f.product_id) : null,
          name: f.name.trim(),
          price: parseFloat(f.price),
          moq: f.moq ? parseInt(f.moq) : null,
          categories: cats,
        }),
      });
      for (let i = 0; i < files.length; i++) {
        const key = await uploadImage(files[i]);
        await apiFetch(`/admin/products/${id}/images`, { method: "POST", body: JSON.stringify({ image_key: key, sort_order: i }) });
      }
      router.push(`/panel/products/${id}?new=1`);
    } catch (e) {
      setErr(e.message || "Could not create the product");
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-navy-950/30" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <form onSubmit={save} className="w-full max-w-md h-full bg-white shadow-2xl flex flex-col">
        <div className="px-5 py-4 border-b border-gray-200 flex items-center justify-between">
          <div>
            <h3 className="text-[17px] font-semibold text-gray-900">New product</h3>
            <p className="text-[13px] text-gray-500">The rest — content, MRP, licence — on the product page next.</p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100" aria-label="Close"><X className="size-5" /></button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          <Link href="/panel/marg-products" className="flex items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50/60 px-3.5 py-2.5 text-[13px] text-indigo-900 hover:bg-indigo-50">
            <span>In Marg already? Create it from Marg Products — the code, MRP and batch come with it.</span>
            <ArrowRight className="size-4 shrink-0" />
          </Link>
          <Field label="Name">
            <input required autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={inputCls} placeholder="e.g. ACNEPRES CREAM 20 GM" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Price (₹)">
              <input required type="number" step="0.01" min="0" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} className={inputCls} />
            </Field>
            <Field label="MOQ">
              <input type="number" min="1" value={f.moq} onChange={(e) => setF({ ...f, moq: e.target.value })} className={inputCls} placeholder="1" />
            </Field>
          </div>
          <Field label="Product ID" hint="Leave blank to take the next number.">
            <input type="number" value={f.product_id} onChange={(e) => setF({ ...f, product_id: e.target.value })} className={inputCls} />
          </Field>
          <Field label="Categories">
            <div className="rounded-lg border border-gray-200 p-2">
              <CategoryPicker options={categories} value={cats} onToggle={(c) => setCats((x) => (x.includes(c) ? x.filter((y) => y !== c) : [...x, c]))} />
            </div>
          </Field>
          <Field label="Images">
            <div className="flex flex-wrap gap-2">
              {files.map((file, i) => (
                <div key={i} className="relative size-20 rounded-lg overflow-hidden border border-gray-200">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={URL.createObjectURL(file)} alt={file.name} className="size-full object-cover" />
                  <button type="button" onClick={() => setFiles(files.filter((_, j) => j !== i))} aria-label="Remove image"
                    className="absolute top-1 right-1 size-6 rounded-full bg-white/90 text-gray-700 shadow flex items-center justify-center hover:text-red-600">
                    <X className="size-3.5" />
                  </button>
                </div>
              ))}
              <label className="size-20 rounded-lg border-2 border-dashed border-gray-300 text-gray-500 hover:border-gray-400 hover:text-gray-700 flex flex-col items-center justify-center gap-1 text-[12px] cursor-pointer">
                <ImagePlus className="size-5" /> Add
                <input type="file" accept="image/*" multiple className="hidden"
                  onChange={(e) => { setFiles([...files, ...Array.from(e.target.files)]); e.target.value = ""; }} />
              </label>
            </div>
          </Field>
          {err && <p className="text-[13px] text-red-600">{err}</p>}
        </div>
        <div className="px-5 py-3 border-t border-gray-200 flex justify-end gap-2">
          <Btn onClick={onClose} disabled={busy}>Cancel</Btn>
          <Btn type="submit" variant="primary" busy={busy}>Create and open</Btn>
        </div>
      </form>
    </div>
  );
}
