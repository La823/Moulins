"use client";

// Supplier by supplier, from Marg's own figures (the register's payments are
// left out for now): does each supplier's year add up?
//   opening + bills − debit notes − payments − other entries = should owe
// against what Marg's live ledger says we owe them. A supplier opens its own
// page: the sum step by step, its Marg ledger entries, and its bills.

import { useEffect, useState } from "react";
import { ArrowLeft, BookOpen, CircleCheck, FileMinus, Receipt, Scale, SearchX, TriangleAlert, Wallet } from "lucide-react";
import { apiFetch } from "@/lib/api";
import Loader from "@/components/Loader";
import MargLedgerPanel from "@/components/admin/MargLedgerPanel";
import { Btn, Empty, InfoTip, LedgerSource, Money, SearchBox, Segmented, StatCard, cardCls, thCls } from "@/components/admin/cheques/ui";
import { fmtDate, fmtDateLong, inr, inrShort } from "@/lib/format";
import { FYSelect } from "./Months";

// matches, or by how much the sum is more or less than Marg's balance
export function sumCheck(a) {
  if (a.diff == null) return { tone: "none", label: "No Marg figures" };
  if (Math.abs(a.diff) < 1) return { tone: "ok", label: "Matches" };
  return { tone: "off", label: a.diff > 0 ? `${inr(a.diff)} more` : `${inr(-a.diff)} less`, d: a.diff };
}

export function SumBadge({ a }) {
  const c = sumCheck(a);
  const cls = c.tone === "ok" ? "bg-emerald-50 text-emerald-700 ring-emerald-200" : c.tone === "off" ? "bg-amber-50 text-amber-800 ring-amber-200" : "bg-gray-100 text-gray-500 ring-gray-200";
  const Icon = c.tone === "ok" ? CircleCheck : c.tone === "off" ? TriangleAlert : BookOpen;
  return (
    <span title={c.tone === "off" ? "The sum of Marg's entries is this much more (or less) than the balance Marg shows" : undefined}
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full ring-1 ring-inset text-[12px] font-medium whitespace-nowrap tabular-nums ${cls}`}>
      <Icon className="size-3.5" /> {c.label}
    </span>
  );
}

const owe = (v, cls = "text-gray-900") =>
  v == null ? <span className="text-gray-300">—</span> : (
    <>
      <Money v={Math.abs(v)} className={v < -0.5 ? "text-emerald-700" : cls} />
      {v < -0.5 && <div className="text-[11px] text-emerald-700">advance</div>}
    </>
  );

export default function AccountsView({ say, refresh, initialOpen }) {
  const [fy, setFy] = useState("");
  const [data, setData] = useState(null);
  const [q, setQ] = useState("");
  const [show, setShow] = useState("all");
  const [open, setOpen] = useState(initialOpen || null); // the supplier key shown

  useEffect(() => {
    let off = false;
    apiFetch(`/admin/cheques/accounts${fy ? `?fy=${fy}` : ""}`)
      .then((d) => {
        if (off) return;
        setData(d);
        if (!fy) setFy(d.fy);
      })
      .catch((e) => !off && say(e.message || "Could not load the suppliers", true));
    return () => {
      off = true;
    };
  }, [fy, say, refresh]);

  if (open) return <AccountPage k={open} fy={fy} say={say} refresh={refresh} onBack={() => setOpen(null)} />;
  if (!data) return <div className={`${cardCls} p-10`}><Loader /></div>;

  const needle = q.trim().toLowerCase();
  const all = data.accounts;
  const off = all.filter((a) => sumCheck(a).tone === "off");
  const ok = all.filter((a) => sumCheck(a).tone === "ok");
  const list = (show === "off" ? off : show === "ok" ? ok : all).filter(
    (a) => !needle || a.name.toLowerCase().includes(needle) || (a.code || "").toLowerCase().includes(needle) || a.party_codes.some((c) => c.toLowerCase() === needle),
  );
  const totalOwed = all.reduce((t, a) => t + (a.marg_balance || 0), 0);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard icon={Wallet} label="We owe (Marg)" value={inrShort(totalOwed)} sub={`${all.length} suppliers`} />
        <StatCard icon={CircleCheck} tone="gray" label="Add up" value={String(ok.length)} sub="opening + bills − paid = balance" onClick={() => setShow("ok")} active={show === "ok"} />
        <StatCard icon={TriangleAlert} tone="amber" label="Don't add up" value={String(off.length)} sub="the sum differs from Marg's balance" onClick={() => setShow("off")} active={show === "off"} />
        <StatCard icon={Receipt} tone="indigo" label="Bills this year" value={inrShort(all.reduce((t, a) => t + a.bills_total, 0))} sub={`paid ${inrShort(all.reduce((t, a) => t + a.marg_paid, 0))}`} />
      </div>

      <div className={cardCls}>
        <div className="px-4 py-3 border-b border-gray-100 flex flex-wrap items-center gap-2.5">
          <SearchBox value={q} onChange={setQ} placeholder="Search supplier, MFR or Marg code" className="w-full sm:w-80" />
          <FYSelect value={fy} current={data.current_fy} onChange={setFy} />
          <Segmented size="sm" value={show} onChange={setShow}
            options={[["all", "All", all.length], ["off", "Don't add up", off.length, TriangleAlert], ["ok", "Add up", ok.length, CircleCheck]]} />
          <span className="ml-auto inline-flex items-center gap-1.5">
            <LedgerSource ledger={data.ledger} end={data.daybook_end} />
            <InfoTip align="right">
              From Marg&apos;s own figures for each supplier this year: the opening balance on 1 Apr, plus the purchase bills, less debit notes, less the payments
              and other entries (journals, credit notes) in Marg&apos;s ledger — what we should owe — against the balance Marg shows now.
            </InfoTip>
          </span>
        </div>
        {list.length === 0 ? (
          <Empty icon={SearchX} title="No supplier matches" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-gray-50/80 border-b border-gray-100">
                <tr>
                  <th className={`${thCls} text-left`}>Supplier</th>
                  <th className={`${thCls} text-right`}>Opening</th>
                  <th className={`${thCls} text-right`}>+ Bills</th>
                  <th className={`${thCls} text-right`}>− Notes</th>
                  <th className={`${thCls} text-right`}>− Paid</th>
                  <th className={`${thCls} text-right`}>− Other</th>
                  <th className={`${thCls} text-right`}>= Should owe</th>
                  <th className={`${thCls} text-right`}>Marg says</th>
                  <th className={`${thCls} text-left`}>Check</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {list.map((a) => (
                  <tr key={a.key} onClick={() => setOpen(a.key)} className={`cursor-pointer ${sumCheck(a).tone === "off" ? "bg-amber-50/40 hover:bg-amber-50" : "hover:bg-gray-50/70"}`}>
                    <td className="px-4 py-3">
                      <div className="font-medium text-gray-900">{a.name || a.party_codes.join(", ")}</div>
                      <div className="text-[12px] text-gray-500 tabular-nums">{[a.code, a.party_codes.length ? `Marg ${a.party_codes.join(", ")}` : ""].filter(Boolean).join(" · ")}</div>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">{owe(a.opening, "text-gray-600")}</td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <Money v={a.bills_total} className="text-gray-900" />
                      <div className="text-[12px] text-gray-500 tabular-nums">{a.bills} bill{a.bills === 1 ? "" : "s"}</div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {(a.ledger_notes ?? a.notes) > 0.5 ? <Money v={a.ledger_notes ?? a.notes} className="text-emerald-700" /> : <span className="text-gray-300">—</span>}
                      {a.notes_off_list > 0.5 && <div className="text-[11px] text-amber-700 whitespace-nowrap" title="Debit notes passed in Marg as accounts entries, not on its bill list">{inr(a.notes_off_list)} not on bill list</div>}
                    </td>
                    <td className="px-4 py-3 text-right">{a.marg_paid > 0.5 ? <Money v={a.marg_paid} className="text-gray-900" /> : <span className="text-gray-300">—</span>}</td>
                    <td className="px-4 py-3 text-right">{Math.abs(a.marg_other) > 0.5 ? <Money v={a.marg_other} className="text-gray-600" /> : <span className="text-gray-300">—</span>}</td>
                    <td className="px-4 py-3 text-right whitespace-nowrap font-semibold">{owe(a.expected)}</td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">{owe(a.marg_balance)}</td>
                    <td className="px-4 py-3"><SumBadge a={a} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

// ---- one supplier ----------------------------------------------------------------------

function AccountPage({ k, fy, say, refresh, onBack }) {
  const [d, setD] = useState(null);
  const [view, setView] = useState("sum");

  useEffect(() => {
    let off = false;
    apiFetch(`/admin/cheques/account?key=${encodeURIComponent(k)}&fy=${fy}`)
      .then((x) => !off && setD(x))
      .catch((e) => !off && say(e.message || "Could not load the supplier", true));
    return () => {
      off = true;
    };
  }, [k, fy, say, refresh]);

  if (!d) return <div className={`${cardCls} p-10`}><Loader /></div>;
  const c = sumCheck(d);
  const steps = [
    ["Owed on 1 Apr (opening)", d.opening, "text-gray-700", ""],
    ["Purchase bills this year", d.bills_total, "text-gray-900", "+"],
    ["Debit notes" + (d.notes_off_list > 0.5 ? ` (${inr(d.notes_off_list)} of them passed as accounts entries, not on Marg's bill list)` : ""), d.ledger_notes ?? d.notes, "text-emerald-700", "−"],
    ["Payments (Marg's ledger)", d.marg_paid, "text-gray-900", "−"],
    ["Other entries (journals, credit notes…)", d.marg_other, "text-gray-600", "−"],
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <Btn size="sm" variant="ghost" icon={ArrowLeft} onClick={onBack}>All suppliers</Btn>
        <div className="min-w-0">
          <h3 className="text-[20px] font-semibold text-gray-900 truncate">{d.name}</h3>
          <p className="text-[13px] text-gray-500 tabular-nums">{[d.code, d.party_codes.length ? `Marg ${d.party_codes.join(", ")}` : "", `FY ${fy}`].filter(Boolean).join(" · ")}</p>
        </div>
        <span className="ml-auto"><LedgerSource ledger={d.ledger} end={d.daybook_end} /></span>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard icon={Receipt} label="Bills this year" value={inrShort(d.bills_total)} sub={`${d.bills} bills${d.notes > 0.5 ? ` · −${inrShort(d.notes)} notes` : ""}`} />
        <StatCard icon={Wallet} tone="indigo" label="Paid this year" value={inrShort(d.marg_paid)} sub="in Marg's ledger" />
        <StatCard icon={BookOpen} tone="sky" label="Marg says we owe" value={d.marg_balance == null ? "—" : inrShort(d.marg_balance)} sub={d.marg_balance < -0.5 ? "an advance" : "now"} />
        <StatCard icon={Scale} tone={c.tone === "off" ? "amber" : "gray"} label="Does it add up?" value={c.tone === "ok" ? "Yes" : c.tone === "off" ? "No" : "—"} sub={c.tone === "off" ? c.label : c.tone === "ok" ? "to the rupee" : ""} />
      </div>

      <Segmented value={view} onChange={setView}
        options={[["sum", "How it adds up", null, Scale], ["ledger", "Marg ledger", null, BookOpen], ["bills", "Bills", d.bills_list.length, Receipt]]} />

      {view === "sum" && (
        <div className={`${cardCls} overflow-hidden max-w-2xl`}>
          <table className="w-full">
            <tbody className="divide-y divide-gray-100">
              {steps.map(([label, v, cls, sign]) => (
                <tr key={label}>
                  <td className="px-5 py-3 text-gray-700"><span className="inline-block w-4 text-gray-400">{sign}</span> {label}</td>
                  <td className="px-5 py-3 text-right">{v == null ? <span className="text-gray-300">—</span> : <Money v={v} className={cls} />}</td>
                </tr>
              ))}
              <tr className="bg-gray-50/80">
                <td className="px-5 py-3 font-semibold text-gray-900"><span className="inline-block w-4 text-gray-400">=</span> We should owe</td>
                <td className="px-5 py-3 text-right font-semibold">{d.expected == null ? "—" : <Money v={d.expected} className="text-gray-900" />}</td>
              </tr>
              <tr>
                <td className="px-5 py-3 text-gray-700"><span className="inline-block w-4" /> Marg says we owe now</td>
                <td className="px-5 py-3 text-right">{d.marg_balance == null ? "—" : <Money v={d.marg_balance} className="text-gray-900" />}</td>
              </tr>
              <tr className={c.tone === "off" ? "bg-amber-50" : c.tone === "ok" ? "bg-emerald-50" : ""}>
                <td className="px-5 py-3 font-semibold text-gray-900"><span className="inline-block w-4" /> Difference</td>
                <td className="px-5 py-3 text-right">
                  {c.tone === "ok" ? <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold"><CircleCheck className="size-4" /> Matches</span>
                    : c.tone === "off" ? <span className="text-amber-800 font-semibold tabular-nums">{c.label}</span> : "—"}
                </td>
              </tr>
            </tbody>
          </table>
          <p className="px-5 py-3 text-[12px] text-gray-500 border-t border-gray-100">
            A difference means Marg&apos;s balance for them doesn&apos;t equal the sum of its own entries this year — e.g. a bill in Marg&apos;s accounts that isn&apos;t a purchase bill, or an opening that changed.
          </p>
        </div>
      )}

      {view === "ledger" && (
        <div className={`${cardCls} p-5`}>
          <MargLedgerPanel accountKey={k} hideLink flat />
        </div>
      )}

      {view === "bills" && (
        <div className={cardCls}>
          {!d.bills_list.length ? (
            <Empty icon={Receipt} title="No bills this year" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-gray-50/80 border-b border-gray-100">
                  <tr>
                    <th className={`${thCls} text-left`}>Bill date</th>
                    <th className={`${thCls} text-left`}>Bill no.</th>
                    <th className={`${thCls} text-left`}>Marg no.</th>
                    <th className={`${thCls} text-right`}>Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {d.bills_list.map((b) => {
                    const note = b.kind === "debit_note";
                    return (
                      <tr key={b.invoice_key} className={note ? "bg-emerald-50/40" : "hover:bg-gray-50/60"}>
                        <td className="px-4 py-3 whitespace-nowrap text-gray-600 tabular-nums" title={fmtDateLong(b.bill_date)}>{fmtDate(b.bill_date)}</td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {note ? <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium"><FileMinus className="size-4" /> Debit note</span>
                            : <span className="text-gray-900 tabular-nums">{b.supplier_bill_no || "—"}</span>}
                        </td>
                        <td className="px-4 py-3 text-gray-500 tabular-nums">{b.marg_no || "—"}</td>
                        <td className="px-4 py-3 text-right"><Money v={Math.abs(b.total)} neg={note} className={note ? "text-emerald-700" : "text-gray-900"} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
