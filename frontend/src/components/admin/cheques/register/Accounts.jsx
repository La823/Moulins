"use client";

// Supplier by supplier: each supplier's bills for the year with the cheques
// that pay them, and whether our payments agree with the supplier's ledger
// in Marg (its live ledger for this year, the Day Book uploads before). A supplier
// opens its own page: bills & cheques, and the cheque-by-cheque check
// against Marg — matched, amount differs, not in Marg, in Marg but not in
// the register.

import { useEffect, useState } from "react";
import {
  ArrowLeft, BookOpen, ChevronDown, ChevronRight, CircleCheck, CircleX, FileMinus, Receipt, Scale, SearchX, TriangleAlert, Wallet,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import Loader from "@/components/Loader";
import {
  Btn, DueText, Empty, InfoTip, LedgerSource, METHODS, Money, PAY_STATES, billPayState, SearchBox, Segmented, StatCard, StatusBadge, cardCls, thCls,
} from "@/components/admin/cheques/ui";
import { fmtDate, fmtDateLong, inr, inrShort, today } from "@/lib/format";
import { FYSelect } from "./Months";

// how a supplier's payments compare with Marg's ledger, to today (or its last date)
function margCheck(a) {
  if (a.marg_to_end == null) return { tone: "none", label: "No Marg lines" };
  const d = a.ours_to_end - a.marg_to_end;
  if (Math.abs(d) < 1) return { tone: "ok", label: "Matches Marg", d };
  return { tone: "off", label: d < 0 ? `${inr(-d)} more in Marg` : `${inr(d)} more in register`, d };
}

function CheckBadge({ a }) {
  const c = margCheck(a);
  const cls = c.tone === "ok" ? "bg-emerald-50 text-emerald-700 ring-emerald-200" : c.tone === "off" ? "bg-amber-50 text-amber-800 ring-amber-200" : "bg-gray-100 text-gray-500 ring-gray-200";
  const Icon = c.tone === "ok" ? CircleCheck : c.tone === "off" ? TriangleAlert : BookOpen;
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full ring-1 ring-inset text-[12px] font-medium whitespace-nowrap tabular-nums ${cls}`}>
      <Icon className="size-3.5" /> {c.label}
    </span>
  );
}

export default function AccountsView({ say, refresh, onOpen, initialOpen }) {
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

  if (open) return <AccountPage k={open} fy={fy} say={say} refresh={refresh} onBack={() => setOpen(null)} onOpen={onOpen} />;
  if (!data) return <div className={`${cardCls} p-10`}><Loader /></div>;

  const needle = q.trim().toLowerCase();
  const all = data.accounts;
  const off = all.filter((a) => margCheck(a).tone === "off");
  const owing = all.filter((a) => a.unpaid > 0.5);
  const list = (show === "off" ? off : show === "unpaid" ? owing : all).filter(
    (a) => !needle || a.name.toLowerCase().includes(needle) || (a.code || "").toLowerCase().includes(needle) || a.party_codes.some((c) => c.toLowerCase() === needle),
  );

  return (
    <div className={cardCls}>
      <div className="px-4 py-3 border-b border-gray-100 flex flex-wrap items-center gap-2.5">
        <SearchBox value={q} onChange={setQ} placeholder="Search supplier, MFR or Marg code" className="w-full sm:w-80" />
        <FYSelect value={fy} current={data.current_fy} onChange={setFy} />
        <Segmented size="sm" value={show} onChange={setShow}
          options={[["all", "All", all.length], ["off", "Differs from Marg", off.length, TriangleAlert], ["unpaid", "Has unpaid bills", owing.length]]} />
        {(data.daybook_end || data.ledger) && (
          <span className="ml-auto inline-flex items-center gap-1.5 text-[13px] text-gray-500">
            <LedgerSource ledger={data.ledger} end={data.daybook_end} />
            <InfoTip align="right">Each supplier&apos;s payments in the register checked against their ledger in Marg: live for this financial year (synced every 15 minutes), the Day Book uploads before.</InfoTip>
          </span>
        )}
      </div>
      {list.length === 0 ? (
        <Empty icon={SearchX} title="No supplier matches" />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="bg-gray-50/80 border-b border-gray-100">
              <tr>
                <th className={`${thCls} text-left`}>Supplier</th>
                <th className={`${thCls} text-right`}>Bills</th>
                <th className={`${thCls} text-right`}>Unpaid</th>
                <th className={`${thCls} text-right`}>Paid</th>
                <th className={`${thCls} text-right`}>Marg balance</th>
                <th className={`${thCls} text-left`}>Against Marg</th>
                <th className={`${thCls} text-left`}>Last paid</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {list.map((a) => (
                <tr key={a.key} onClick={() => setOpen(a.key)} className="cursor-pointer hover:bg-gray-50/70">
                  <td className="px-4 py-3">
                    <div className="font-medium text-gray-900">{a.name || a.party_codes.join(", ")}</div>
                    <div className="text-[12px] text-gray-500 tabular-nums">{[a.code, a.party_codes.length ? `Marg ${a.party_codes.join(", ")}` : ""].filter(Boolean).join(" · ")}</div>
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <Money v={a.bills_total} className="text-gray-900" />
                    <div className="text-[12px] text-gray-500 tabular-nums">{a.bills} bill{a.bills === 1 ? "" : "s"}</div>
                  </td>
                  <td className="px-4 py-3 text-right">{a.unpaid > 0.5 ? <Money v={a.unpaid} className="text-amber-700 font-medium" /> : <span className="text-gray-300">—</span>}</td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <Money v={a.paid_total} className="text-gray-900" />
                    <div className="text-[12px] text-gray-500 tabular-nums">{a.payments} payment{a.payments === 1 ? "" : "s"}</div>
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap" title="What Marg's ledger says we owe them now">
                    {a.marg_balance == null ? <span className="text-gray-300">—</span>
                      : <><Money v={Math.abs(a.marg_balance)} className={a.marg_balance < 0 ? "text-emerald-700" : "text-gray-900"} />
                        {a.marg_balance < -0.5 && <div className="text-[12px] text-emerald-700">advance</div>}</>}
                  </td>
                  <td className="px-4 py-3"><CheckBadge a={a} /></td>
                  <td className="px-4 py-3 whitespace-nowrap text-gray-600">{a.last_payment ? fmtDate(a.last_payment) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ---- one supplier ----------------------------------------------------------------------

const MATCH = {
  not_in_marg: { label: "In the register, not in Marg", icon: CircleX, tone: "text-red-700 bg-red-50 ring-red-200", info: "Paid in the register by the date Marg's ledger reaches, but no payment with this cheque number (or this amount, within a week) is in the supplier's Marg ledger." },
  amount_differs: { label: "Amount differs", icon: TriangleAlert, tone: "text-amber-800 bg-amber-50 ring-amber-200", info: "The same cheque is in Marg, for a different amount." },
  marg_only: { label: "In Marg, not in the register", icon: BookOpen, tone: "text-violet-700 bg-violet-50 ring-violet-200", info: "Marg has this payment to the supplier, but no payment in the register matches it. Record it in the register, or check it in Marg." },
  after_upload: { label: "After Marg's ledger", icon: Receipt, tone: "text-gray-600 bg-gray-100 ring-gray-200", info: "Dated after the date Marg's ledger reaches, so Marg's side isn't here yet (post-dated cheques, mostly)." },
  matched: { label: "Matched", icon: CircleCheck, tone: "text-emerald-700 bg-emerald-50 ring-emerald-200", info: "Same cheque number (or amount and date) and the same amount in Marg." },
};

function AccountPage({ k, fy, say, refresh, onBack, onOpen }) {
  const [d, setD] = useState(null);
  const [view, setView] = useState("bills");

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
  const groups = { not_in_marg: [], amount_differs: [], after_upload: [], matched: [] };
  for (const p of d.payments_list) (groups[p.match] || (groups[p.match] = [])).push(p);
  const problems = groups.not_in_marg.length + groups.amount_differs.length + d.marg_only.length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <Btn size="sm" variant="ghost" icon={ArrowLeft} onClick={onBack}>All suppliers</Btn>
        <div className="min-w-0">
          <h3 className="text-[20px] font-semibold text-gray-900 truncate">{d.name}</h3>
          <p className="text-[13px] text-gray-500 tabular-nums">{[d.code, d.party_codes.length ? `Marg ${d.party_codes.join(", ")}` : "", `FY ${fy}`].filter(Boolean).join(" · ")}</p>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard icon={Receipt} label="Bills" value={inrShort(d.bills_total)} sub={`${d.bills} bills${d.notes > 0.5 ? ` · −${inrShort(d.notes)} notes` : ""}`} />
        <StatCard icon={Wallet} tone="indigo" label="Paid" value={inrShort(d.paid_total)} sub={`${d.payments} payments`} />
        <StatCard icon={TriangleAlert} tone={d.unpaid > 0.5 ? "amber" : "gray"} label="Unpaid" value={inrShort(d.unpaid)} sub="bills not yet covered" />
        <StatCard icon={Scale} tone={problems ? "red" : "gray"} label="Against Marg" value={d.marg_to_end == null ? "—" : problems ? `${problems} to check` : "All match"}
          sub={d.ledger?.live ? "live, to today" : d.daybook_end ? `to ${fmtDate(d.compare_to)}` : "no Marg ledger"} onClick={() => setView("marg")} active={view === "marg"} />
      </div>

      <Segmented value={view} onChange={setView} options={[["bills", "Bills & cheques", d.bills_list.length, Receipt], ["marg", "Check against Marg", problems || null, Scale]]} />

      {view === "bills" ? <BillsAndCheques d={d} onOpen={onOpen} /> : <MargCheck d={d} groups={groups} onOpen={onOpen} />}
    </div>
  );
}

function BillsAndCheques({ d, onOpen }) {
  const now = today();
  if (!d.bills_list.length) return <div className={cardCls}><Empty icon={Receipt} title="No bills this year" /></div>;
  return (
    <div className={cardCls}>
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead className="bg-gray-50/80 border-b border-gray-100">
            <tr>
              <th className={`${thCls} text-left`}>Bill date</th>
              <th className={`${thCls} text-left`}>Bill no.</th>
              <th className={`${thCls} text-right`}>Amount</th>
              <th className={`${thCls} text-right`}>Unpaid</th>
              <th className={`${thCls} text-left`}>Due</th>
              <th className={`${thCls} text-left`}>Paid by</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {d.bills_list.map((b) => {
              const note = b.kind === "debit_note";
              const left = Math.max(0, Math.abs(b.total) - b.used);
              return (
                <tr key={b.invoice_key} className={note ? "bg-emerald-50/40" : PAY_STATES[billPayState(b.payments, left)].row}>
                  <td className="px-4 py-3 whitespace-nowrap text-gray-600 tabular-nums" title={fmtDateLong(b.bill_date)}>{fmtDate(b.bill_date)}</td>
                  <td className="px-4 py-3 whitespace-nowrap" title={b.marg_no ? `Marg ${b.marg_no}` : ""}>
                    {note ? (
                      <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium"><FileMinus className="size-4" /> Debit note</span>
                    ) : (
                      <span className="text-gray-900 tabular-nums">{b.supplier_bill_no || b.marg_no || "—"}</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right"><Money v={Math.abs(b.total)} neg={note} className={note ? "text-emerald-700" : "text-gray-900"} /></td>
                  <td className="px-4 py-3 text-right">{left > 0.5 ? <Money v={left} className="text-amber-700 font-medium" /> : <span className="text-emerald-700 text-[13px] font-medium">{note ? "used" : "paid"}</span>}</td>
                  <td className="px-4 py-3">{!note && left > 0.5 ? <DueText due={b.due_on} now={now} /> : <span className="text-gray-300">—</span>}</td>
                  <td className="px-4 py-2.5">
                    <div className="flex flex-col items-start gap-1.5">
                      {b.payments.map((x) => (
                        <button key={x.id} type="button" onClick={() => onOpen(x.id)} className="group inline-flex items-center gap-2 text-left">
                          <StatusBadge s={x.status} method={x.method} size="sm" />
                          <span className="font-medium text-gray-900 group-hover:underline tabular-nums">
                            {x.method === "cheque" ? (x.cheque_no ? `#${x.cheque_no}` : "No number yet") : METHODS[x.method] || x.method}
                          </span>
                          <Money v={x.amount} className="text-[12px] text-gray-500" />
                        </button>
                      ))}
                      {!b.payments.length && <span className="text-[13px] text-gray-400">—</span>}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function MargCheck({ d, groups, onOpen }) {
  if (!d.daybook_end) return <div className={cardCls}><Empty icon={BookOpen} title="No Marg ledger yet">The Marg sync hasn&apos;t brought the ledger in yet.</Empty></div>;
  const oursNotes = d.notes_to_end, margNotes = d.marg_notes_to_end;
  const rows = [
    ["Bills", d.bills_to_end, d.marg_bills],
    ["Debit notes", oursNotes, margNotes],
    ["Payments", d.ours_to_end, d.marg_to_end],
  ];
  return (
    <div className="space-y-5">
      <div className={`${cardCls} overflow-hidden`}>
        <div className="px-4 py-3 border-b border-gray-100 flex items-center gap-2">
          <Scale className="size-4 text-gray-400" />
          <span className="text-[15px] font-semibold text-gray-900">Register and Marg, 1 Apr to {fmtDate(d.compare_to)}</span>
          <LedgerSource ledger={d.ledger} end={d.daybook_end} className="ml-2" />
          <InfoTip>From the start of the year to {d.ledger?.live ? "today" : fmtDate(d.daybook_end)}. Bills come from Marg either way; payments are what each side recorded. The balances are all-time: what we owe them now.</InfoTip>
        </div>
        <table className="w-full">
          <thead className="bg-gray-50/80 border-b border-gray-100">
            <tr>
              <th className={`${thCls} text-left`}></th>
              <th className={`${thCls} text-right`}>Register</th>
              <th className={`${thCls} text-right`}>Marg ledger</th>
              <th className={`${thCls} text-right`}>Difference</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {rows.map(([label, ours, marg]) => {
              const diff = marg == null ? null : ours - marg;
              return (
                <tr key={label}>
                  <td className="px-4 py-3 font-medium text-gray-900">{label}</td>
                  <td className="px-4 py-3 text-right"><Money v={ours} className="text-gray-900" /></td>
                  <td className="px-4 py-3 text-right">{marg == null ? <span className="text-gray-400">—</span> : <Money v={marg} className="text-gray-900" />}</td>
                  <td className="px-4 py-3 text-right">
                    {diff == null ? "—" : Math.abs(diff) < 1 ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700 text-[13px] font-medium"><CircleCheck className="size-4" /> matches</span>
                    ) : (
                      <Money v={diff} className={`font-semibold ${diff < 0 ? "text-red-600" : "text-amber-700"}`} />
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <MatchGroup kind="not_in_marg" items={groups.not_in_marg} onOpen={onOpen} />
      <MatchGroup kind="amount_differs" items={groups.amount_differs} onOpen={onOpen} />
      <MatchGroup kind="marg_only" items={d.marg_only} />
      <MatchGroup kind="after_upload" items={groups.after_upload} onOpen={onOpen} folded />
      <MatchGroup kind="matched" items={groups.matched} onOpen={onOpen} folded />
    </div>
  );
}

function MatchGroup({ kind, items, onOpen, folded }) {
  const [open, setOpen] = useState(!folded);
  if (!items?.length) return null;
  const M = MATCH[kind];
  const margOnly = kind === "marg_only";
  return (
    <div className={`${cardCls} overflow-hidden`}>
      <button type="button" onClick={() => setOpen(!open)} className="w-full px-4 py-3 flex items-center gap-2.5 text-left">
        {open ? <ChevronDown className="size-4 text-gray-400" /> : <ChevronRight className="size-4 text-gray-400" />}
        <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full ring-1 ring-inset text-[13px] font-semibold ${M.tone}`}>
          <M.icon className="size-4" /> {M.label}
        </span>
        <span className="text-[13px] text-gray-500 tabular-nums">{items.length} · {inr(items.reduce((t, x) => t + x.amount, 0))}</span>
        <span onClick={(e) => e.stopPropagation()}><InfoTip>{M.info}</InfoTip></span>
      </button>
      {open && (
        <table className="w-full border-t border-gray-100">
          <thead className="bg-gray-50/80 border-b border-gray-100">
            <tr>
              <th className={`${thCls} text-left`}>Date</th>
              <th className={`${thCls} text-left`}>{margOnly ? "Cheque no." : "Payment"}</th>
              <th className={`${thCls} text-right`}>{margOnly ? "Amount in Marg" : "Register"}</th>
              {!margOnly && <th className={`${thCls} text-right`}>Marg</th>}
              <th className={`${thCls} text-left`}>{margOnly ? "Marg's narration" : "Status"}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {items.map((x, i) =>
              margOnly ? (
                <tr key={i}>
                  <td className="px-4 py-2.5 whitespace-nowrap text-gray-600 tabular-nums">{fmtDate(x.date)}</td>
                  <td className="px-4 py-2.5 font-medium text-gray-900 tabular-nums">{x.cheque_no ? `#${x.cheque_no}` : <span className="text-gray-400 font-normal">no cheque no.</span>}</td>
                  <td className="px-4 py-2.5 text-right"><Money v={x.amount} className="text-gray-900" /></td>
                  <td className="px-4 py-2.5 text-[13px] text-gray-600 max-w-md truncate" title={x.narration}>{x.narration}</td>
                </tr>
              ) : (
                <tr key={x.id} onClick={() => onOpen(x.id)} className="cursor-pointer hover:bg-gray-50/70">
                  <td className="px-4 py-2.5 whitespace-nowrap text-gray-600 tabular-nums">
                    {fmtDate(x.payment_date)}
                    {x.marg_date && x.marg_date !== x.payment_date && <div className="text-[12px] text-gray-400">Marg {fmtDate(x.marg_date)}</div>}
                  </td>
                  <td className="px-4 py-2.5 font-medium text-gray-900 tabular-nums">
                    {x.method === "cheque" ? (x.cheque_no ? `#${x.cheque_no}` : "No number") : METHODS[x.method] || x.method}
                    {x.bank && <span className="ml-1.5 text-[12px] font-normal text-gray-500">{x.bank}</span>}
                  </td>
                  <td className="px-4 py-2.5 text-right"><Money v={x.amount} className="text-gray-900" /></td>
                  <td className="px-4 py-2.5 text-right">
                    {x.marg_amount == null ? <span className="text-gray-300">—</span> : <Money v={x.marg_amount} className={Math.abs(x.marg_amount - x.amount) < 1 ? "text-gray-700" : "text-amber-700 font-semibold"} />}
                  </td>
                  <td className="px-4 py-2.5"><StatusBadge s={x.status} method={x.method} size="sm" /></td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      )}
    </div>
  );
}
