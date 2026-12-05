"use client";

import { useMemo, useState } from "react";
import { RotateCcw } from "lucide-react";
import { fmtMonth } from "@/components/admin/MargPeriod";
import { cardCls, thCls, smallInputCls } from "@/components/admin/ui/kit";
import { money0, fmtCount } from "./common";

// Storage on the Product forms page: what holding the stock cost in pallet
// rent, month by month, against the gross profit those products made.
//
// Stock per product per month is the server's (FormStock: rebuilt from Marg,
// the average of each day's closing stock). Bottles become cases by pack
// size, cases from every product share pallets (total cases ÷ cases per
// pallet, rounded up to whole pallets for the rent), and each pallet costs a
// fixed rent a month. A size's share of the rent follows its share of the
// cases. The figures here are kept in this browser; anyone can change them.

const KEY = "moulins.forms.storage";
// told by the team
const GIVEN = { 100: 100, 200: 70, 300: 40 };
// estimated from those (a case holds about 10-14 litres; small bottles pack tighter)
const ESTIMATED = { 5: 200, 10: 300, 15: 250, 30: 200, 50: 150, 60: 150, 150: 85, 170: 80, 225: 60, 450: 24 };
const DEFAULTS = { perPallet: 60, rent: 300, cases: {} };
const guess = (ml) => GIVEN[ml] ?? ESTIMATED[ml] ?? Math.max(20, Math.min(300, Math.round(12000 / Number(ml) / 5) * 5));

function load() {
  try {
    return { ...DEFAULTS, ...JSON.parse(window.localStorage.getItem(KEY) || "{}") };
  } catch {
    return DEFAULTS;
  }
}

const pct = (v) => `${(Number.isFinite(v) ? v : 0).toFixed(1)}%`;
const one = (v) => v.toLocaleString("en-IN", { maximumFractionDigits: 1, minimumFractionDigits: 1 });

export default function Storage({ rows, stock }) {
  const [cfg, setCfgRaw] = useState(load);
  const setCfg = (next) => {
    setCfgRaw(next);
    try {
      window.localStorage.setItem(KEY, JSON.stringify(next));
    } catch {}
  };
  const perCase = (ml) => Number(cfg.cases[ml]) || guess(ml);
  const perPallet = Number(cfg.perPallet) || DEFAULTS.perPallet;
  const rent = Number(cfg.rent) || 0;

  const calc = useMemo(() => {
    // month → size → average bottles; sizes not in the name are left out
    const bm = {};
    let unsized = 0;
    stock.forEach((s) => {
      if (!s.size_ml) return void (unsized += s.avg);
      (bm[s.month] ||= {})[s.size_ml] = (bm[s.month][s.size_ml] || 0) + s.avg;
    });
    const gp = {};
    rows.forEach((r) => (gp[r.month] = (gp[r.month] || 0) + r.profit - r.ret_profit));
    // the running month pays rent only for the days so far
    const now = new Date();
    const thisMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const part = now.getDate() / new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const months = [...new Set([...Object.keys(bm), ...Object.keys(gp)])].sort();
    const sizes = {};
    const out = months.map((m) => {
      const by = bm[m] || {};
      let bottles = 0, cases = 0;
      Object.entries(by).forEach(([ml, b]) => {
        bottles += b;
        cases += b / perCase(ml);
      });
      const pallets = cases / perPallet;
      const rented = Math.ceil(pallets - 1e-9);
      const cost = rented * rent * (m === thisMonth ? part : 1);
      Object.entries(by).forEach(([ml, b]) => {
        const z = (sizes[ml] ||= { bottles: 0, cases: 0, cost: 0, gp: 0 });
        z.bottles += b / months.length;
        z.cases += b / perCase(ml) / months.length;
        z.cost += cases ? (cost * (b / perCase(ml))) / cases : 0;
      });
      return { month: m, bottles, cases, pallets, rented, cost, gp: gp[m] || 0 };
    });
    rows.forEach((r) => r.size_ml && sizes[r.size_ml] && (sizes[r.size_ml].gp += r.profit - r.ret_profit));
    const total = out.reduce((t, x) => ({ cost: t.cost + x.cost, gp: t.gp + x.gp }), { cost: 0, gp: 0 });
    const allCases = Object.values(sizes).reduce((t, z) => t + z.cases, 0);
    return { out, sizes: Object.entries(sizes).sort((a, b) => Number(a[0]) - Number(b[0])), total, allCases, unsized: unsized / (months.length || 1) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, stock, cfg]);

  const now = new Date();
  const thisMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;

  // stock today: the current month's closing stock (today's, from Marg), by
  // size, with how many months it lasts at this year's average sales
  const today = useMemo(() => {
    const first = rows.reduce((m, r) => (!m || r.month < m ? r.month : m), "");
    const [fy, fm] = (first || thisMonth).split("-").map(Number);
    const monthsGone = Math.max(1, (Date.now() - new Date(fy, fm - 1, 1).getTime()) / (30.44 * 86400000));
    const sold = {};
    rows.forEach((r) => r.size_ml && (sold[r.size_ml] = (sold[r.size_ml] || 0) + r.units - r.ret_units));
    const by = {};
    stock.forEach((x) => {
      if (x.month !== thisMonth || !x.size_ml || x.end <= 0) return;
      const z = (by[x.size_ml] ||= { bottles: 0, products: 0 });
      z.bottles += x.end;
      z.products += 1;
    });
    const sizes = Object.entries(by)
      .map(([ml, z]) => ({ ml, ...z, cases: z.bottles / perCase(ml), perMonth: (sold[ml] || 0) / monthsGone }))
      .sort((a, b) => Number(a.ml) - Number(b.ml));
    const t = sizes.reduce((a, z) => ({ bottles: a.bottles + z.bottles, cases: a.cases + z.cases, products: a.products + z.products, perMonth: a.perMonth + z.perMonth }), { bottles: 0, cases: 0, products: 0, perMonth: 0 });
    const pallets = t.cases / perPallet;
    return { sizes, t, pallets, rented: Math.ceil(pallets - 1e-9) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, stock, cfg, thisMonth]);
  const lasts = (b, perMonth) => (perMonth > 0 ? `${(b / perMonth).toFixed(1)} months` : "no sales");

  const num = (v, on) => (
    <input type="number" min="1" value={v} onChange={(e) => on(e.target.value)} className={`${smallInputCls} w-20 text-right tabular-nums`} />
  );

  return (
    <section className={`${cardCls} mt-5 overflow-hidden`}>
      <div className="px-5 pt-4 pb-3 flex items-start justify-between gap-3 flex-wrap">
        <div className="max-w-3xl">
          <h3 className="text-[15px] font-semibold text-gray-900">Stock & storage</h3>
          <p className="text-[13px] text-gray-500">
            Stock is rebuilt from Marg for every day (today&apos;s stock less everything bought and sold since) and averaged over the month. Bottles → cases by size, cases
            from every product share pallets, and the pallets are rounded up to whole ones for the rent (this month: only the days so far).
          </p>
        </div>
        <div className="flex items-center gap-3 flex-wrap text-[13px] text-gray-600">
          <label className="inline-flex items-center gap-1.5">Cases a pallet {num(cfg.perPallet, (v) => setCfg({ ...cfg, perPallet: v }))}</label>
          <label className="inline-flex items-center gap-1.5">Rent ₹ / pallet / month {num(cfg.rent, (v) => setCfg({ ...cfg, rent: v }))}</label>
          <button type="button" onClick={() => setCfg(DEFAULTS)} className="inline-flex items-center gap-1 text-gray-500 hover:text-gray-900" title="Back to 60 cases, ₹300 and the standard case sizes">
            <RotateCcw className="size-3.5" /> Reset
          </button>
        </div>
      </div>

      <div className="px-5 pt-1 pb-2 flex items-end justify-between gap-3 flex-wrap">
        <div>
          <h4 className="text-[14px] font-semibold text-gray-900">Stock today</h4>
          <p className="text-[13px] text-gray-500">
            What&apos;s in stock now (Marg&apos;s batch stock) and the space it takes. Months of stock = bottles ÷ this year&apos;s average sales a month. Bottles a case:{" "}
            <span className="font-medium text-gray-700">given</span> by you, or an <span className="text-amber-700">estimate</span> — change any of them.
          </p>
        </div>
        {today.t.bottles > 0 && (
          <div className="text-right">
            <div className="text-[20px] font-semibold text-gray-900 tabular-nums leading-7">
              {today.rented} pallets · {money0(today.rented * rent)}<span className="text-[13px] font-normal text-gray-500"> a month</span>
            </div>
            <div className="text-[12px] text-gray-500 tabular-nums">{fmtCount(today.t.bottles)} bottles · {fmtCount(today.t.cases)} cases · {one(today.pallets)} pallets used</div>
          </div>
        )}
      </div>
      {today.t.bottles > 0 ? (
        <div className="overflow-x-auto mb-6">
          <table className="w-full text-[14px]">
            <thead className="bg-stone-50 border-y border-stone-200">
              <tr>
                <th className={`${thCls} text-left`}>Size</th>
                <th className={`${thCls} text-right`}>Products</th>
                <th className={`${thCls} text-right`}>Bottles</th>
                <th className={`${thCls} text-left`}>Bottles a case</th>
                <th className={`${thCls} text-right`}>Cases</th>
                <th className={`${thCls} text-right`}>Share of space</th>
                <th className={`${thCls} text-right`}>Months of stock</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {today.sizes.map((z) => {
                const changed = cfg.cases[z.ml] != null;
                const given = GIVEN[z.ml] != null && !changed;
                return (
                  <tr key={z.ml} className="hover:bg-stone-50">
                    <td className="px-4 py-2 font-medium text-gray-900 whitespace-nowrap">{z.ml} ml</td>
                    <td className="px-4 py-2 text-right tabular-nums text-gray-600">{z.products}</td>
                    <td className="px-4 py-2 text-right tabular-nums text-gray-900">{fmtCount(z.bottles)}</td>
                    <td className="px-4 py-2 whitespace-nowrap">
                      {num(perCase(z.ml), (v) => setCfg({ ...cfg, cases: { ...cfg.cases, [z.ml]: v } }))}
                      <span className={`ml-2 text-[12px] ${given || changed ? "text-gray-500" : "text-amber-700"}`}>{changed ? "yours" : given ? "given" : "estimate"}</span>
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums text-gray-900">{fmtCount(z.cases)}</td>
                    <td className="px-4 py-2 text-right tabular-nums text-gray-600">{pct(today.t.cases ? (100 * z.cases) / today.t.cases : 0)}</td>
                    <td className="px-4 py-2 text-right tabular-nums text-gray-600 whitespace-nowrap">{lasts(z.bottles, z.perMonth)}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="border-t-2 border-stone-200 bg-stone-50 font-semibold">
              <tr>
                <td className="px-4 py-2.5 text-gray-900">Total</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{today.t.products}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{fmtCount(today.t.bottles)}</td>
                <td />
                <td className="px-4 py-2.5 text-right tabular-nums">{fmtCount(today.t.cases)}</td>
                <td />
                <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">{lasts(today.t.bottles, today.t.perMonth)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      ) : (
        <p className="px-5 pb-5 text-[13px] text-gray-500">Nothing in stock.</p>
      )}

      <div className="px-5 pt-1 pb-2">
        <h4 className="text-[14px] font-semibold text-gray-900">Month by month</h4>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-[14px]">
          <thead className="bg-stone-50 border-y border-stone-200">
            <tr>
              <th className={`${thCls} text-left`}>Month</th>
              <th className={`${thCls} text-right`}>Avg stock (bottles)</th>
              <th className={`${thCls} text-right`}>Cases</th>
              <th className={`${thCls} text-right`}>Pallets used</th>
              <th className={`${thCls} text-right`}>Pallets rented</th>
              <th className={`${thCls} text-right`}>Rent</th>
              <th className={`${thCls} text-right`}>Gross profit</th>
              <th className={`${thCls} text-right`}>After rent</th>
              <th className={`${thCls} text-right`}>Rent / profit</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {calc.out.map((m) => (
              <tr key={m.month} className="hover:bg-stone-50">
                <td className="px-4 py-2.5 font-medium text-gray-900 whitespace-nowrap">
                  {fmtMonth(m.month)}
                  {m.month === thisMonth && <span className="ml-1.5 text-[12px] font-normal text-amber-700">so far</span>}
                </td>
                <td className="px-4 py-2.5 text-right tabular-nums text-gray-700">{fmtCount(m.bottles)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums text-gray-700">{fmtCount(m.cases)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums text-gray-700">{one(m.pallets)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums font-medium text-gray-900">{m.rented}</td>
                <td className="px-4 py-2.5 text-right tabular-nums font-medium text-gray-900 whitespace-nowrap">{money0(m.cost)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums text-gray-700 whitespace-nowrap">{money0(m.gp)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums text-gray-900 whitespace-nowrap">{money0(m.gp - m.cost)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums text-gray-500">{pct(m.gp ? (100 * m.cost) / m.gp : 0)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t-2 border-stone-200 bg-stone-50 font-semibold">
            <tr>
              <td className="px-4 py-2.5 text-gray-900">Year so far</td>
              <td colSpan={4} />
              <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">{money0(calc.total.cost)}</td>
              <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">{money0(calc.total.gp)}</td>
              <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">{money0(calc.total.gp - calc.total.cost)}</td>
              <td className="px-4 py-2.5 text-right tabular-nums text-gray-600">{pct(calc.total.gp ? (100 * calc.total.cost) / calc.total.gp : 0)}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      <div className="px-5 pt-5 pb-2">
        <h4 className="text-[14px] font-semibold text-gray-900">By pack size</h4>
        <p className="text-[13px] text-gray-500">
          Average over the year&apos;s months. A size&apos;s rent is its share of the cases each month. Bottles a case as set in Stock today above.
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-[14px]">
          <thead className="bg-stone-50 border-y border-stone-200">
            <tr>
              <th className={`${thCls} text-left`}>Size</th>
              <th className={`${thCls} text-left`}>Bottles a case</th>
              <th className={`${thCls} text-right`}>Avg stock (bottles)</th>
              <th className={`${thCls} text-right`}>Avg cases</th>
              <th className={`${thCls} text-right`}>Share of space</th>
              <th className={`${thCls} text-right`}>Rent this year</th>
              <th className={`${thCls} text-right`}>Gross profit</th>
              <th className={`${thCls} text-right`}>Rent / profit</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {calc.sizes.map(([ml, z]) => {
              const given = GIVEN[ml] != null && cfg.cases[ml] == null;
              const changed = cfg.cases[ml] != null;
              return (
                <tr key={ml} className="hover:bg-stone-50">
                  <td className="px-4 py-2 font-medium text-gray-900 whitespace-nowrap">{ml} ml</td>
                  <td className="px-4 py-2 whitespace-nowrap">
                    <span className="tabular-nums text-gray-700">{perCase(ml)}</span>
                    <span className={`ml-2 text-[12px] ${given || changed ? "text-gray-500" : "text-amber-700"}`}>{changed ? "yours" : given ? "given" : "estimate"}</span>
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums text-gray-700">{fmtCount(z.bottles)}</td>
                  <td className="px-4 py-2 text-right tabular-nums text-gray-700">{one(z.cases)}</td>
                  <td className="px-4 py-2 text-right tabular-nums text-gray-500">{pct(calc.allCases ? (100 * z.cases) / calc.allCases : 0)}</td>
                  <td className="px-4 py-2 text-right tabular-nums font-medium text-gray-900 whitespace-nowrap">{money0(z.cost)}</td>
                  <td className="px-4 py-2 text-right tabular-nums text-gray-700 whitespace-nowrap">{money0(z.gp)}</td>
                  <td className="px-4 py-2 text-right tabular-nums text-gray-500">{pct(z.gp ? (100 * z.cost) / z.gp : 0)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {calc.unsized > 0.5 && (
        <p className="px-5 py-3 text-[12px] text-gray-500 border-t border-stone-100">
          Not counted: about {fmtCount(calc.unsized)} bottles a month of products with no size in their name.
        </p>
      )}
    </section>
  );
}
