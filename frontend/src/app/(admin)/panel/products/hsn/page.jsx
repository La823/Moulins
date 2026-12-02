"use client";

// Products › HSN & GST: look up one HSN code (its meaning, the chapter and
// heading above it, and the GST it carries), and below, the whole HSN master
// (~22k codes) to browse by code or words, level and GST rate — click a row to
// look it up. Was two pages, /panel/hsn-search and /panel/hsn-codes.
// Backend: GET /admin/hsn-codes?code=, GET /admin/hsn-codes/browse.

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, CircleAlert, Receipt, Search } from "lucide-react";
import { apiFetch } from "@/lib/api";
import PageHeader from "@/components/admin/ui/PageHeader";
import ProductsSections from "@/components/admin/products/ProductsSections";
import { HsnResult, useHsnLookup } from "@/components/admin/HsnLookup";
import { Btn, Empty, SearchBox, Segmented, cardCls, smallInputCls, thCls } from "@/components/admin/ui/kit";

const LEVEL = { 2: "Chapter", 4: "Heading", 6: "Subheading", 8: "Tariff item" };
const RATE_TONE = { 0: "bg-gray-100 text-gray-700", 5: "bg-emerald-50 text-emerald-800", 12: "bg-sky-50 text-sky-800", 18: "bg-amber-50 text-amber-800", 28: "bg-red-50 text-red-700", 40: "bg-red-50 text-red-700" };
// headings our products usually fall under
const COMMON = [
  ["3004", "Medicines"],
  ["2106", "Nutraceuticals"],
  ["3304", "Skin care"],
];
const PER_PAGE = 50;

export default function HsnAndGst() {
  const top = useRef(null);
  const [input, setInput] = useState("");
  const [recent, setRecent] = useState([]);
  const { result, loading, error, lookup } = useHsnLookup();

  const run = async (code) => {
    const c = (code ?? input).trim();
    if (!c) return;
    setInput(c);
    const d = await lookup(c);
    if (d?.nearest) setRecent((r) => [c, ...r.filter((x) => x !== c)].slice(0, 6));
  };
  const pick = (code) => {
    run(code);
    top.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <>
      <PageHeader
        above={<ProductsSections here="/panel/products/hsn" />}
        icon={Receipt}
        title="HSN & GST"
        subtitle="What an HSN code means and the GST on it. Set a product's HSN on its own page."
      />

      <div className="space-y-6">
        {/* look up one code */}
        <section ref={top} className={`${cardCls} p-5 scroll-mt-4`}>
          <h3 className="text-[17px] font-semibold text-gray-900">Look up a code</h3>
          <p className="text-[13px] text-gray-500 mb-3">Dots and spaces don&apos;t matter: 3004.90.99 is the same as 30049099. A short code like 3004 works too.</p>
          <form onSubmit={(e) => { e.preventDefault(); run(); }} className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-64 max-w-md">
              <Search className="size-5 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="30049099" autoFocus inputMode="numeric" aria-label="HSN code"
                className="h-12 w-full pl-11 pr-3 rounded-xl border border-gray-300 bg-white font-mono text-[18px] tracking-wide text-gray-900 placeholder:text-gray-300 focus:outline-none focus:ring-4 focus:ring-indigo-100 focus:border-indigo-500" />
            </div>
            <Btn type="submit" variant="primary" busy={loading} disabled={!input.trim()} className="!h-12 !px-5">Look up</Btn>
          </form>
          <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[13px]">
            <span className="text-gray-500 mr-1">{recent.length ? "Recent:" : "Common for us:"}</span>
            {(recent.length ? recent.map((c) => [c, null]) : COMMON).map(([c, l]) => (
              <button key={c} type="button" onClick={() => run(c)}
                className="h-7 px-2.5 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-800 font-mono text-[13px]">
                {c}{l && <span className="font-sans text-gray-500"> · {l}</span>}
              </button>
            ))}
          </div>
          {error && <p className="mt-3 text-[14px] text-red-600">{error}</p>}
          {result && <div className="mt-4 max-w-3xl"><HsnResult result={result} /></div>}
        </section>

        <Browse onPick={pick} />
      </div>
    </>
  );
}

// the whole master, a page at a time from the server
function Browse({ onPick }) {
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  const [level, setLevel] = useState("");
  const [rate, setRate] = useState(""); // "", "none", or a rate
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [rates, setRates] = useState([]);
  const [failed, setFailed] = useState("");

  // wait for a pause in typing
  useEffect(() => {
    const t = setTimeout(() => {
      setQ(typed.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [typed]);

  const p = new URLSearchParams({ page: String(page), limit: String(PER_PAGE) });
  if (q) p.set("q", q);
  if (level) p.set("level", level);
  if (rate === "none") p.set("has_gst", "no");
  else if (rate) p.set("rate", rate);
  const want = p.toString();
  const busy = !!data && data.want !== want; // showing the last results while the next load

  useEffect(() => {
    let off = false;
    apiFetch(`/admin/hsn-codes/browse?${want}`)
      .then((d) => {
        if (off) return;
        setData({ ...d, want });
        setFailed("");
        if (d.rate_options?.length) setRates(d.rate_options);
      })
      .catch((e) => !off && setFailed(e.message || "Could not load the codes"));
    return () => {
      off = true;
    };
  }, [want]);

  const pages = data?.total_pages || 0;
  const filter = (fn) => {
    fn();
    setPage(1);
  };

  return (
    <section className={cardCls}>
      <div className="px-4 pt-4 pb-3 border-b border-gray-100">
        <div className="flex items-baseline justify-between gap-3 mb-3">
          <h3 className="text-[17px] font-semibold text-gray-900">All HSN codes</h3>
          <span className="text-[13px] text-gray-500 tabular-nums">{data ? `${data.total.toLocaleString("en-IN")} codes` : ""}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SearchBox value={typed} onChange={setTyped} placeholder="Code or words, e.g. 3004 or vitamin" className="flex-1 min-w-64" />
          <Segmented size="sm" value={level} onChange={(v) => filter(() => setLevel(v))}
            options={[["", "All"], ["2", "Chapter"], ["4", "Heading"], ["6", "Subheading"], ["8", "Tariff item"]]} />
          <select value={rate} onChange={(e) => filter(() => setRate(e.target.value))} aria-label="GST rate" className={`${smallInputCls} w-40`}>
            <option value="">Any GST rate</option>
            {rates.map((r) => <option key={r} value={String(r)}>GST {r}%</option>)}
            <option value="none">No GST rate</option>
          </select>
        </div>
      </div>

      {failed ? (
        <Empty icon={CircleAlert} title="Couldn't load the codes">{failed}</Empty>
      ) : !data ? (
        <div className="p-4 space-y-2 animate-pulse">{[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="h-9 rounded bg-gray-100" />)}</div>
      ) : data.items.length === 0 ? (
        <Empty icon={Receipt} title="No code matches">Try fewer words, or a shorter code.</Empty>
      ) : (
        <table className={`w-full text-[14px] transition-opacity ${busy ? "opacity-60" : ""}`}>
          <thead className="bg-gray-50/80 border-b border-gray-200">
            <tr>
              <th className={`${thCls} text-left w-32`}>Code</th>
              <th className={`${thCls} text-left`}>What it covers</th>
              <th className={`${thCls} text-left w-56`}>GST</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {data.items.map((it) => (
              <tr key={it.code} onClick={() => onPick(it.code)} className="cursor-pointer hover:bg-indigo-50/40 align-top" title="Look this code up">
                <td className="px-4 py-2.5">
                  <div className="font-mono font-semibold text-gray-900">{it.code}</div>
                  <div className="text-[12px] text-gray-500">{LEVEL[it.level] || `${it.level}-digit`}</div>
                </td>
                <td className="px-4 py-2.5 text-[14px] text-gray-700 leading-snug">{it.description}</td>
                <td className="px-4 py-2.5">
                  {it.rates.length === 0 ? (
                    <span className="text-[13px] text-gray-400">—</span>
                  ) : (
                    <div className="flex flex-wrap items-center gap-1">
                      {it.rates.map((r) => (
                        <span key={r} className={`h-6 px-2 inline-flex items-center rounded-md text-[13px] font-semibold tabular-nums ${RATE_TONE[r] || "bg-gray-100 text-gray-700"}`}>{r}%</span>
                      ))}
                      {it.rates.length > 1 && <span className="text-[12px] text-amber-700">depends on the goods</span>}
                      {it.rate_via && it.rate_via !== it.code && <div className="w-full text-[12px] text-gray-500">set under {it.rate_via}</div>}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {pages > 1 && (
        <div className="px-4 py-3 border-t border-gray-100 flex items-center justify-between text-[13px] text-gray-600">
          <span className="tabular-nums">Page {page} of {pages.toLocaleString("en-IN")}</span>
          <div className="flex items-center gap-2">
            <Btn size="sm" icon={ChevronLeft} disabled={page <= 1 || busy} onClick={() => setPage(page - 1)}>Previous</Btn>
            <Btn size="sm" disabled={page >= pages || busy} onClick={() => setPage(page + 1)}>Next <ChevronRight className="size-4" /></Btn>
          </div>
        </div>
      )}
    </section>
  );
}
