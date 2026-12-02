"use client";

// Small parts shared by the products list and the product page: the content
// a product carries (and which of it the mobile app shows), a content meter,
// the current Marg batch as a chip, a styled confirm dialog, and a category
// picker with search.

import { useMemo, useState } from "react";
import {
  AudioLines, BookOpen, Check, FileText, FlaskConical, ImageIcon, Info, PackageOpen, ShieldAlert, Sparkles, TriangleAlert,
} from "lucide-react";
import { Btn } from "@/components/admin/ui/kit";
import { daysBetween, today } from "@/lib/format";

// Content fields, in the order the product page shows them. app: the mobile
// app shows it to partners.
export const CONTENT = [
  { k: "images", label: "Images", icon: ImageIcon, app: true },
  { k: "description", label: "Description", icon: FileText, app: true },
  { k: "benefits", label: "Key benefits", icon: Sparkles, app: true },
  { k: "ingredients", label: "Ingredients", icon: FlaskConical, app: true },
  { k: "directions", label: "Directions", icon: BookOpen, app: true },
  { k: "safety", label: "Safety", icon: ShieldAlert, app: true },
  { k: "edetailing", label: "E-detailing", icon: Info, app: true },
  { k: "audio", label: "Audio", icon: AudioLines, app: true },
];
// what "Needs content" looks for: the thin fields the app shows
export const NEEDS = ["images", "directions", "safety", "edetailing"];
export const missingOf = (p) => CONTENT.filter((c) => !p.content?.[c.k]).map((c) => c.k);
export const needsContent = (p) => NEEDS.some((k) => !p.content?.[k]);

// "6 / 8" with a bar; the title lists what is missing.
export function ContentMeter({ p }) {
  const have = CONTENT.filter((c) => p.content?.[c.k]).length;
  const miss = CONTENT.filter((c) => !p.content?.[c.k]).map((c) => c.label);
  const pct = (have / CONTENT.length) * 100;
  const tone = have === CONTENT.length ? "bg-emerald-500" : have >= 6 ? "bg-sky-500" : have >= 4 ? "bg-amber-500" : "bg-red-500";
  return (
    <span className="inline-flex items-center gap-2" title={miss.length ? `Missing: ${miss.join(", ")}` : "All content added"}>
      <span className="w-14 h-1.5 rounded-full bg-gray-200 overflow-hidden">
        <span className={`block h-full rounded-full ${tone}`} style={{ width: `${pct}%` }} />
      </span>
      <span className="text-[13px] tabular-nums text-gray-600">{have}/{CONTENT.length}</span>
    </span>
  );
}

// months from today to an expiry date (YYYY-MM-DD)
export const monthsLeft = (exp) => (exp ? daysBetween(today(), exp) / 30.4 : null);
export const expiringSoon = (exp) => exp != null && monthsLeft(exp) < 6;
export const fmtExp = (exp) => (exp ? `${exp.slice(5, 7)}/${exp.slice(0, 4)}` : "");

// The current Marg batch: "B2411 · exp 06/2027 · 340 in stock", red under 6
// months to expiry, amber under 9.
export function BatchChip({ batch, exp, stock, compact }) {
  if (!batch) return <span className="text-[13px] text-gray-400">No Marg batch</span>;
  const m = monthsLeft(exp);
  const tone = m == null ? "text-gray-600" : m < 6 ? "text-red-600" : m < 9 ? "text-amber-700" : "text-gray-600";
  if (compact)
    return (
      <span className="block leading-tight">
        <span className="font-mono text-[12px] text-gray-800">{batch}</span>
        <span className={`block text-[12px] tabular-nums ${tone}`}>
          {exp ? `exp ${fmtExp(exp)}` : "no expiry"}
          {stock != null && <span className="text-gray-500"> · {Math.round(stock).toLocaleString("en-IN")} in stock</span>}
        </span>
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1.5 text-[13px]">
      <PackageOpen className="size-3.5 opacity-70" />
      <span className="font-mono">{batch}</span>
      {exp && <span className={`tabular-nums ${tone}`}>· exp {fmtExp(exp)}</span>}
      {stock != null && <span className="tabular-nums opacity-80">· {Math.round(stock).toLocaleString("en-IN")} in stock</span>}
    </span>
  );
}

// A styled confirm: { title, body, confirm, tone: "danger" | "primary", run }.
export function ConfirmDialog({ ask, onClose }) {
  const [busy, setBusy] = useState(false);
  if (!ask) return null;
  const go = async () => {
    setBusy(true);
    try {
      await ask.run();
      onClose();
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-navy-950/40" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl p-5">
        <div className="flex items-start gap-3">
          <span className={`size-9 shrink-0 rounded-full flex items-center justify-center ${ask.tone === "danger" ? "bg-red-50 text-red-600" : "bg-amber-50 text-amber-700"}`}>
            <TriangleAlert className="size-[18px]" />
          </span>
          <div className="min-w-0">
            <h3 className="text-[16px] font-semibold text-gray-900">{ask.title}</h3>
            {ask.body && <p className="text-[14px] text-gray-600 mt-1">{ask.body}</p>}
          </div>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Btn onClick={onClose} disabled={busy}>Cancel</Btn>
          <Btn variant={ask.tone === "danger" ? "danger" : "primary"} busy={busy} onClick={go}>{ask.confirm}</Btn>
        </div>
      </div>
    </div>
  );
}

// Tick categories on and off, with a search box once there are many.
export function CategoryPicker({ options, value, onToggle }) {
  const [q, setQ] = useState("");
  const shown = useMemo(() => options.filter((c) => c.toLowerCase().includes(q.trim().toLowerCase())), [options, q]);
  return (
    <div>
      {options.length > 8 && (
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a category"
          className="mb-2 h-9 w-full px-2.5 rounded-lg border border-gray-300 text-[14px] focus:outline-none focus:ring-4 focus:ring-indigo-100 focus:border-indigo-500" />
      )}
      <div className="max-h-64 overflow-y-auto -mx-1">
        {shown.length === 0 && <p className="px-2 py-2 text-[13px] text-gray-500">No category matches.</p>}
        {shown.map((c) => {
          const on = value.includes(c);
          return (
            <button key={c} type="button" onClick={() => onToggle(c)}
              className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-left text-[14px] hover:bg-gray-50 ${on ? "text-gray-900 font-medium" : "text-gray-700"}`}>
              <span className={`size-4 shrink-0 rounded border flex items-center justify-center ${on ? "bg-navy-900 border-navy-900 text-white" : "border-gray-300"}`}>
                {on && <Check className="size-3" strokeWidth={3} />}
              </span>
              {c}
            </button>
          );
        })}
      </div>
    </div>
  );
}
