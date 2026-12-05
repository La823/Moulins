"use client";

import { Fragment, useMemo, useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { useBreadcrumbTitle } from "@/components/admin/Breadcrumbs";
import { fmtMonth } from "@/components/admin/MargPeriod";
import Loader from "@/components/Loader";
import { Segmented, cardCls, thCls } from "@/components/admin/ui/kit";
import Storage from "./formsStorage";
import { useAnalysisSettings, useUrlState, AnalysisHeader, useFetch, Tile, Empty, money0, shortMoney, fmtCount } from "./common";

// Product forms: this year's sales of a group of forms (liquids first —
// syrups, suspensions, solution; no dry syrups), by pack size read from the
// product name, and month by month. The server sends one row per product per
// month (/admin/marg-analysis/forms); everything here is adding those up.
// Net = sale invoices less credit notes; gross profit is before GST.

const BASE = "/panel/marg-analysis";
const FORM_LABELS = { SYRUPS: "Syrups", SUSPENSION: "Suspensions", "DRY/SYP": "Dry syrups", SOLUTION: "Solution" };
const formLabel = (f) => FORM_LABELS[f] || f;
const NO_SIZE = "none";
const sizeLabel = (k) => (k === NO_SIZE ? "No size in name" : `${k} ml`);
const bySize = (a, b) => (a === NO_SIZE ? 1 : b === NO_SIZE ? -1 : Number(a) - Number(b));

const METRICS = {
  sales: { label: "Net sales", get: (t) => t.sales, fmt: money0 },
  profit: { label: "Gross profit", get: (t) => t.profit, fmt: money0 },
  units: { label: "Units", get: (t) => t.units, fmt: fmtCount },
};

const blank = () => ({ sales: 0, profit: 0, units: 0, uncosted: 0, pids: new Set() });
function add(t, r) {
  t.sales += r.sales - r.returns;
  t.profit += r.profit - r.ret_profit;
  t.units += r.units - r.ret_units;
  t.uncosted += r.uncosted;
  t.pids.add(r.pid);
  return t;
}
const margin = (t) => (t.sales ? (100 * t.profit) / t.sales : 0);
const pct = (v) => `${v.toFixed(1)}%`;

export default function FormsPage() {
  const s = useAnalysisSettings();
  useBreadcrumbTitle("Product forms");
  const data = useFetch(`/admin/marg-analysis/forms?group=liquids${s.withGST ? "" : "&gst=0"}`, { rows: [], forms: [], stock: [] });
  const [form, setForm] = useUrlState("form", "all");

  const all = useMemo(() => data?.rows || [], [data]);
  const rows = form === "all" ? all : all.filter((r) => r.form === form);
  const stockAll = useMemo(() => data?.stock || [], [data]);
  const stock = form === "all" ? stockAll : stockAll.filter((r) => r.form === form);
  const formCounts = useMemo(() => {
    const c = {};
    all.forEach((r) => (c[r.form] = c[r.form] || new Set()).add(r.pid));
    return c;
  }, [all]);

  return (
    <>
      <AnalysisHeader
        title="Product forms · Liquids"
        note={`Syrups, suspensions and solution (no dry syrups) this financial year, by pack size (read from the product's name in Marg) and month by month. Net sales are sale invoices less credit notes${s.withGST ? ", incl. GST" : ", before GST"}; gross profit is always before GST: goods less what their batch cost us (Marg purchase rate).`}
        s={s}
        period={false}
      />
      {!data ? <Loader /> : !all.length ? <Empty text="No liquid sales this year" /> : (
        <>
          <div className="mb-4 overflow-x-auto">
            <Segmented
              value={form}
              onChange={setForm}
              options={[["all", "All liquids", new Set(all.map((r) => r.pid)).size], ...(data.forms || []).filter((f) => formCounts[f]).map((f) => [f, formLabel(f), formCounts[f].size])]}
            />
          </div>
          <Headline rows={rows} />
          <SizeTable rows={rows} />
          <MonthTable rows={rows} showForms={form === "all"} />
          <Storage rows={rows} stock={stock} />
        </>
      )}
    </>
  );
}

function Headline({ rows }) {
  const t = rows.reduce(add, blank());
  const sizes = {};
  rows.forEach((r) => add((sizes[r.size_ml || NO_SIZE] ||= blank()), r));
  const best = Object.entries(sizes).sort((a, b) => b[1].sales - a[1].sales)[0];
  const months = new Set(rows.map((r) => r.month)).size || 1;
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
      <Tile label="Net sales" value={shortMoney(t.sales)} sub={`${shortMoney(t.sales / months)} a month on average`} />
      <Tile label="Gross profit" value={shortMoney(t.profit)} sub={`${pct(margin(t))} margin${t.uncosted ? ` · ${t.uncosted} lines without a purchase rate` : ""}`} />
      <Tile label="Units sold" value={fmtCount(t.units)} sub={`${t.pids.size} products`} />
      <Tile label="Biggest size" value={best ? sizeLabel(best[0]) : "—"} sub={best ? `${pct(t.sales ? (100 * best[1].sales) / t.sales : 0)} of net sales` : ""} />
    </div>
  );
}

// ---- by pack size -----------------------------------------------------------

function SizeTable({ rows }) {
  const [open, setOpen] = useState(null);
  const { sizes, total } = useMemo(() => {
    const m = {};
    rows.forEach((r) => {
      const k = r.size_ml || NO_SIZE;
      const g = (m[k] ||= { ...blank(), products: {} });
      add(g, r);
      add((g.products[r.pid] ||= { ...blank(), name: r.name, form: r.form, pid: r.pid }), r);
    });
    return { sizes: Object.entries(m).sort((a, b) => bySize(a[0], b[0])), total: rows.reduce(add, blank()) };
  }, [rows]);
  const top = Math.max(...sizes.map(([, g]) => g.sales), 1);

  return (
    <section className={`${cardCls} mb-5 overflow-hidden`}>
      <div className="px-5 pt-4 pb-3">
        <h3 className="text-[15px] font-semibold text-gray-900">By pack size</h3>
        <p className="text-[13px] text-gray-500">The whole year so far. Click a size to see its products.</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-[14px]">
          <thead className="bg-stone-50 border-y border-stone-200 text-left">
            <tr>
              <th className={thCls}>Size</th>
              <th className={`${thCls} text-right`}>Products</th>
              <th className={`${thCls} text-right`}>Units</th>
              <th className={`${thCls} text-right`}>Net sales</th>
              <th className={`${thCls} w-[22%]`}>Share</th>
              <th className={`${thCls} text-right`}>Gross profit</th>
              <th className={`${thCls} text-right`}>Margin</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {sizes.map(([k, g]) => (
              <Fragment key={k}>
                <tr className="hover:bg-stone-50 cursor-pointer" onClick={() => setOpen(open === k ? null : k)}>
                  <td className="px-4 py-2.5 font-medium text-gray-900 whitespace-nowrap">
                    <ChevronRight className={`inline size-4 mr-1 text-gray-400 transition-transform ${open === k ? "rotate-90" : ""}`} />
                    {sizeLabel(k)}
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-gray-600">{g.pids.size}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-gray-700">{fmtCount(g.units)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums font-medium text-gray-900 whitespace-nowrap">{money0(g.sales)}</td>
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-2">
                      <div className="flex-1 h-2 rounded-full bg-stone-100 overflow-hidden">
                        <div className="h-full rounded-full bg-[#2a78d6]" style={{ width: `${Math.max(0, (100 * g.sales) / top)}%` }} />
                      </div>
                      <span className="w-12 text-right text-[12px] tabular-nums text-gray-500">{pct(total.sales ? (100 * g.sales) / total.sales : 0)}</span>
                    </div>
                  </td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-gray-900 whitespace-nowrap">{money0(g.profit)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-gray-600">{pct(margin(g))}</td>
                </tr>
                {open === k &&
                  Object.values(g.products).sort((a, b) => b.sales - a.sales).map((p) => (
                    <tr key={p.pid} className="bg-stone-50/60">
                      <td className="pl-11 pr-4 py-2 text-[13px]">
                        <Link href={`${BASE}/products/${p.pid}`} className="text-gray-800 hover:text-indigo-700 hover:underline">{p.name}</Link>
                        <span className="ml-2 text-[12px] text-gray-400">{formLabel(p.form)}</span>
                      </td>
                      <td />
                      <td className="px-4 py-2 text-right tabular-nums text-[13px] text-gray-600">{fmtCount(p.units)}</td>
                      <td className="px-4 py-2 text-right tabular-nums text-[13px] text-gray-800 whitespace-nowrap">{money0(p.sales)}</td>
                      <td className="px-4 py-2 text-[12px] text-gray-400 tabular-nums">{pct(g.sales ? (100 * p.sales) / g.sales : 0)} of size</td>
                      <td className="px-4 py-2 text-right tabular-nums text-[13px] text-gray-800 whitespace-nowrap">{money0(p.profit)}</td>
                      <td className="px-4 py-2 text-right tabular-nums text-[13px] text-gray-500">{pct(margin(p))}</td>
                    </tr>
                  ))}
              </Fragment>
            ))}
          </tbody>
          <tfoot className="border-t-2 border-stone-200 bg-stone-50 font-semibold">
            <tr>
              <td className="px-4 py-2.5 text-gray-900">Total</td>
              <td className="px-4 py-2.5 text-right tabular-nums">{total.pids.size}</td>
              <td className="px-4 py-2.5 text-right tabular-nums">{fmtCount(total.units)}</td>
              <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">{money0(total.sales)}</td>
              <td />
              <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">{money0(total.profit)}</td>
              <td className="px-4 py-2.5 text-right tabular-nums">{pct(margin(total))}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}

// ---- month by month ---------------------------------------------------------

function MonthTable({ rows, showForms }) {
  const [metric, setMetric] = useUrlState("fm", "sales");
  const [splitRaw, setSplit] = useUrlState("fsplit", "size");
  const split = showForms ? splitRaw : "size";
  const M = METRICS[metric] || METRICS.sales;

  const { months, cols, cell, monthTotal, colTotal, grand } = useMemo(() => {
    const keyOf = (r) => (split === "form" ? r.form : r.size_ml || NO_SIZE);
    const cell = {}, monthTotal = {}, colTotal = {};
    rows.forEach((r) => {
      const k = keyOf(r);
      add(((cell[r.month] ||= {})[k] ||= blank()), r);
      add((monthTotal[r.month] ||= blank()), r);
      add((colTotal[k] ||= blank()), r);
    });
    const cols = Object.keys(colTotal).sort(split === "form" ? (a, b) => colTotal[b].sales - colTotal[a].sales : bySize);
    return { months: Object.keys(monthTotal).sort(), cols, cell, monthTotal, colTotal, grand: rows.reduce(add, blank()) };
  }, [rows, split]);

  const colName = (k) => (split === "form" ? formLabel(k) : sizeLabel(k));
  const v = (t) => (t ? M.fmt(M.get(t)) : <span className="text-gray-300">—</span>);

  return (
    <section className={`${cardCls} overflow-hidden`}>
      <div className="px-5 pt-4 pb-3 flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h3 className="text-[15px] font-semibold text-gray-900">Month by month</h3>
          <p className="text-[13px] text-gray-500">{M.label} each month, split by {split === "form" ? "form" : "pack size"}; margin is gross profit over net sales.</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Segmented size="sm" value={metric} onChange={setMetric} options={Object.entries(METRICS).map(([k, m]) => [k, m.label])} />
          {showForms && <Segmented size="sm" value={split} onChange={setSplit} options={[["size", "By size"], ["form", "By form"]]} />}
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-[14px]">
          <thead className="bg-stone-50 border-y border-stone-200">
            <tr>
              <th className={`${thCls} text-left sticky left-0 bg-stone-50`}>Month</th>
              <th className={`${thCls} text-right`}>Total</th>
              <th className={`${thCls} text-right`}>Margin</th>
              {cols.map((k) => <th key={k} className={`${thCls} text-right`}>{colName(k)}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {months.map((m) => (
              <tr key={m} className="hover:bg-stone-50">
                <td className="px-4 py-2.5 font-medium text-gray-900 whitespace-nowrap sticky left-0 bg-white">{fmtMonth(m)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums font-semibold text-gray-900 whitespace-nowrap">{v(monthTotal[m])}</td>
                <td className="px-4 py-2.5 text-right tabular-nums text-gray-500">{pct(margin(monthTotal[m]))}</td>
                {cols.map((k) => <td key={k} className="px-4 py-2.5 text-right tabular-nums text-gray-700 whitespace-nowrap">{v(cell[m]?.[k])}</td>)}
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t-2 border-stone-200 bg-stone-50 font-semibold">
            <tr>
              <td className="px-4 py-2.5 text-gray-900 sticky left-0 bg-stone-50">Total</td>
              <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">{v(grand)}</td>
              <td className="px-4 py-2.5 text-right tabular-nums text-gray-600">{pct(margin(grand))}</td>
              {cols.map((k) => <td key={k} className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">{v(colTotal[k])}</td>)}
            </tr>
            <tr className="text-[12px] font-medium text-gray-500">
              <td className="px-4 pb-2.5 sticky left-0 bg-stone-50">Margin</td>
              <td />
              <td />
              {cols.map((k) => <td key={k} className="px-4 pb-2.5 text-right tabular-nums">{pct(margin(colTotal[k]))}</td>)}
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}
