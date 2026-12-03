"use client";

// Manufacturers as suppliers: their Marg party links, anything Marg flags,
// and the credit period (days to pay, from the bill date).

import { useEffect, useRef, useState } from "react";
import { Factory, Link2, Pencil, TriangleAlert, X } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useChequeEdit } from "../access";
import Loader from "@/components/Loader";
import { forgetManufacturers } from "@/components/admin/cheques/ManufacturerPicker";
import { Btn, Empty, InfoTip, SearchBox, cardCls, inputCls, thCls } from "@/components/admin/cheques/ui";

export default function SuppliersTab({ say }) {
  const canEdit = useChequeEdit();
  const [list, setList] = useState(null);
  const [q, setQ] = useState("");
  const [flaggedOnly, setFlaggedOnly] = useState(false);
  const [linking, setLinking] = useState(null);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let off = false;
    apiFetch("/admin/cheques/suppliers")
      .then((r) => !off && setList(r.suppliers))
      .catch((e) => !off && say(e.message || "Could not load", true));
    return () => {
      off = true;
    };
  }, [say, reload]);
  const save = async (s, v) => {
    const days = v.trim() === "" ? null : Number(v);
    if (days !== null && (!Number.isInteger(days) || days < 0 || days > 365)) return say("Days must be a whole number from 0 to 365", true);
    if (days === s.credit_days) return;
    try {
      await apiFetch(`/admin/cheques/suppliers/${s.id}/credit-days`, { method: "PUT", body: JSON.stringify({ credit_days: days }) });
      setList((l) => l.map((x) => (x.id === s.id ? { ...x, credit_days: days } : x)));
      forgetManufacturers();
      say(`${s.name}: ${days == null ? "no credit period" : days + " days"}`);
    } catch (e) {
      say(e.message || "Could not save", true);
    }
  };
  if (!list) return <div className={`${cardCls} p-10`}><Loader /></div>;
  const needle = q.toLowerCase();
  const flagged = list.filter((s) => s.marg_flag).length;
  const shown = list.filter((s) => (!flaggedOnly || s.marg_flag) &&
    (s.name.toLowerCase().includes(needle) || (s.code || "").toLowerCase().includes(needle) || s.marg_parties.some((p) => p.party_code.toLowerCase().includes(needle))));
  return (
    <div className={cardCls}>
      <div className="px-4 py-3 border-b border-gray-100 flex flex-wrap items-center gap-2.5">
        <SearchBox value={q} onChange={setQ} placeholder="Search name, MFR code or Marg code" className="w-full sm:w-80" />
        <button type="button" onClick={() => setFlaggedOnly(!flaggedOnly)}
          className={`h-8 inline-flex items-center gap-1.5 px-3 rounded-full text-[13px] font-medium border transition-colors ${flaggedOnly ? "bg-amber-500 text-white border-amber-500" : "bg-white border-amber-200 text-amber-800 hover:bg-amber-50"}`}>
          <TriangleAlert className="size-3.5" /> Needs linking <span className="tabular-nums opacity-70">{flagged}</span>
        </button>
        <span className="ml-auto inline-flex items-center gap-1.5 text-[13px] text-gray-500">
          {shown.length} supplier{shown.length === 1 ? "" : "s"}
          <InfoTip align="right">Names follow Marg&apos;s supplier names, which print on cheques. Credit period: days to pay, counted from the bill date. Blank = the default (60 days).</InfoTip>
        </span>
      </div>
      {shown.length === 0 ? (
        <Empty icon={Factory} title="No supplier matches" />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-gray-50/80 border-b border-gray-100">
              <tr>
                <th className={`${thCls} text-left`}>Manufacturer</th>
                <th className={`${thCls} text-left`}>Marg party</th>
                <th className={`${thCls} text-right`}>Bills</th>
                <th className={`${thCls} text-left`}>Credit period</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {shown.map((s) => (
                <tr key={s.id} className="align-top hover:bg-gray-50/60">
                  <td className="px-4 py-3">
                    <div className="text-gray-900 font-medium">{s.name}</div>
                    <div className="text-[12px] text-gray-500 tabular-nums">{s.code}</div>
                    {s.marg_flag && (
                      <div className="inline-flex items-start gap-1.5 text-[12px] text-amber-800 bg-amber-50 ring-1 ring-inset ring-amber-200 rounded-lg px-2 py-1 mt-1.5 max-w-md">
                        <TriangleAlert className="size-3.5 mt-px shrink-0" /> {s.marg_flag}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {s.marg_parties.map((p) => (
                      <div key={p.party_code} className="text-gray-700">
                        <span className="text-[12px] text-gray-500 tabular-nums mr-1.5">{p.party_code}</span>{p.name}{p.city ? <span className="text-gray-500"> · {p.city}</span> : ""}
                      </div>
                    ))}
                    {canEdit && <button type="button" onClick={() => setLinking(s)} className="mt-1 inline-flex items-center gap-1 text-[13px] text-indigo-700 hover:text-indigo-900 font-medium">
                      {s.marg_parties.length ? <><Pencil className="size-3.5" /> Change</> : <><Link2 className="size-3.5" /> Link Marg party</>}
                    </button>}
                  </td>
                  <td className="px-4 py-3 text-right text-gray-600 tabular-nums">{s.invoices}</td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    {!canEdit ? <span className="text-gray-900 tabular-nums">{s.credit_days ?? 60} days</span> : <div className="inline-flex items-center rounded-lg border border-gray-300 bg-white focus-within:ring-4 focus-within:ring-indigo-100 focus-within:border-indigo-500">
                      <input
                        defaultValue={s.credit_days ?? ""}
                        onBlur={(e) => save(s, e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                        inputMode="numeric"
                        placeholder="60"
                        className="w-14 h-9 px-2 bg-transparent text-right text-[14px] tabular-nums focus:outline-none placeholder:text-gray-300"
                      />
                      <span className="pr-2.5 text-[13px] text-gray-500">days</span>
                    </div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {linking && (
        <MargLinkModal
          mfr={linking}
          say={say}
          onClose={() => setLinking(null)}
          onDone={() => {
            setLinking(null);
            forgetManufacturers();
            setReload((n) => n + 1);
          }}
        />
      )}
    </div>
  );
}

// Linking a manufacturer to its Marg party (or parties — Marg keeps some
// suppliers twice); optionally taking Marg's name, which its POs follow.
function MargLinkModal({ mfr, say, onClose, onDone }) {
  const [picked, setPicked] = useState(mfr.marg_parties);
  const [q, setQ] = useState("");
  const [found, setFound] = useState([]);
  const [rename, setRename] = useState(true);
  const [name, setName] = useState("");
  const seq = useRef(0);
  const list = q.trim().length < 2 ? [] : found;

  useEffect(() => {
    if (q.trim().length < 2) return;
    const t = setTimeout(async () => {
      const n = ++seq.current;
      try {
        const r = await apiFetch(`/admin/cheques/marg-parties?search=${encodeURIComponent(q.trim())}`);
        if (n === seq.current) setFound(r.parties || []);
      } catch {}
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  const save = async () => {
    try {
      await apiFetch(`/admin/cheques/suppliers/${mfr.id}/marg`, {
        method: "PUT",
        body: JSON.stringify({ party_codes: picked.map((p) => p.party_code), rename: rename && picked.length > 0, name: rename ? name : "" }),
      });
      say(`${mfr.code} linked${picked.length ? " to Marg " + picked.map((p) => p.party_code).join(", ") : ""}`);
      onDone();
    } catch (e) {
      say(e.message || "Could not link", true);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-900/40 p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="w-full max-w-lg bg-white rounded-2xl shadow-2xl p-6">
        <div className="flex items-start gap-3 mb-4">
          <span className="size-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center"><Link2 className="size-5" /></span>
          <div className="flex-1">
            <h3 className="text-[17px] font-semibold text-gray-900">Link {mfr.code} to Marg</h3>
            <p className="text-[13px] text-gray-500">{mfr.name} · {mfr.invoices} Marg bills</p>
          </div>
          <button type="button" onClick={onClose} className="p-1 text-gray-400 hover:text-gray-800" aria-label="Close"><X className="size-5" /></button>
        </div>
        {mfr.marg_flag && <p className="text-[13px] text-amber-800 bg-amber-50 ring-1 ring-inset ring-amber-200 rounded-lg px-3 py-2 mb-3">{mfr.marg_flag}</p>}
        <div className="flex flex-wrap gap-1.5 mb-3">
          {picked.map((p) => (
            <span key={p.party_code} className="inline-flex items-center gap-1 h-7 pl-2.5 pr-1 rounded-full bg-gray-100 text-[13px] text-gray-800">
              <span className="tabular-nums text-gray-500">{p.party_code}</span> {p.name}
              <button type="button" onClick={() => setPicked(picked.filter((x) => x.party_code !== p.party_code))} className="p-0.5 rounded-full text-gray-400 hover:text-red-600 hover:bg-white" aria-label="Remove">
                <X className="size-3.5" />
              </button>
            </span>
          ))}
          {!picked.length && <span className="text-[13px] text-gray-500">No Marg party linked.</span>}
        </div>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search Marg suppliers by name or code" className={inputCls} />
        {list.length > 0 && (
          <ul className="mt-1.5 max-h-56 overflow-auto rounded-lg border border-gray-200 divide-y divide-gray-100 text-[14px]">
            {list.map((p) => (
              <li key={p.party_code}
                onClick={() => !picked.some((x) => x.party_code === p.party_code) && setPicked([...picked, p])}
                className="px-3 py-2 cursor-pointer hover:bg-gray-50">
                <span className="text-[12px] text-gray-500 tabular-nums mr-1.5">{p.party_code}</span>{p.name}{p.city ? <span className="text-gray-500"> · {p.city}</span> : ""}
                {p.manufacturer_code && p.manufacturer_code !== mfr.code && (
                  <span className="block text-[12px] text-amber-700">now linked to {p.manufacturer_code} {p.manufacturer_name} — picking it moves it here</span>
                )}
              </li>
            ))}
          </ul>
        )}
        <label className="flex items-center gap-2 text-[14px] text-gray-700 mt-4 cursor-pointer select-none">
          <input type="checkbox" checked={rename} onChange={(e) => setRename(e.target.checked)} className="size-4 accent-navy-900" />
          Rename to the Marg name (its POs follow)
        </label>
        {rename && (
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder={`Full name, only if Marg cut it short — else ${picked[0]?.name || "the first Marg name"}`} className={`${inputCls} mt-2`} />
        )}
        <div className="flex justify-end gap-2 mt-5">
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn variant="primary" onClick={save}>Save</Btn>
        </div>
      </div>
    </div>
  );
}
