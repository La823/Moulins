"use client";

// Cheque book: one bank's cheques in number order — Marg's payments (its
// ledger is the record; this financial year) plus the cheques made in this
// app that Marg doesn't show yet — every leaf from the first
// to the last of a run, so a number never written down shows as a gap. A gap
// is filled from here: a cheque to a supplier or another payment (the payment
// form, with the bank and number filled in), or a cancelled / spoiled leaf.
// Runs of missing numbers fold into one line. Several numbers on one entry
// ("1599-1600") count as all of them; numbers on two live cheques are flagged.
// Backend: GET /admin/cheques/book?bank=, POST /admin/cheques/book/cancelled.

import { Fragment, useEffect, useMemo, useState } from "react";
import { Ban, ChevronDown, ChevronRight, CircleAlert, Copy, Factory, Plus, Receipt, UserRound } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useChequeEdit } from "../access";
import { useChequeRange } from "../range";
import { Btn, Empty, Money, Popover, SearchBox, Segmented, StatusBadge, cardCls, inputCls, thCls } from "@/components/admin/cheques/ui";
import { fmtDate } from "@/lib/format";
import Loader from "@/components/Loader";

const GAP = 50; // numbers further apart than this start a new run (another cheque book)

export default function BookTab({ say, refresh, onOpen, onRecord }) {
  const [bank, setBank] = useState("");
  const [data, setData] = useState(null);
  const [series, setSeries] = useState(null); // [from, to]
  const [show, setShow] = useState("all");
  const [asc, setAsc] = useState(false); // lowest number first
  const [q, setQ] = useState("");
  const [reload, setReload] = useState(0);
  const [openGaps, setOpenGaps] = useState({});

  useEffect(() => {
    let off = false;
    apiFetch(`/admin/cheques/book?bank=${encodeURIComponent(bank)}`)
      .then((d) => {
        if (off) return;
        setData(d);
        if (!bank && d.banks[0]) setBank(d.banks[0].bank);
      })
      .catch((e) => !off && say(e.message || "Could not load the cheque book", true));
    return () => {
      off = true;
    };
  }, [bank, refresh, reload, say]);

  // the runs of numbers (one per cheque book), biggest first
  const runs = useMemo(() => {
    if (!data) return [];
    const nums = [...new Set(data.cheques.flatMap((c) => c.numbers))].sort((a, b) => a - b);
    const out = [];
    for (const n of nums) {
      const last = out[out.length - 1];
      if (last && n - last.to <= GAP) {
        last.to = n;
        last.have++;
      } else out.push({ from: n, to: n, have: 1 });
    }
    return out.map((r) => ({ ...r, missing: r.to - r.from + 1 - r.have })).sort((a, b) => b.have - a.have);
  }, [data]);
  const run = series ? runs.find((r) => r.from === series[0] && r.to === series[1]) || runs[0] : runs[0];

  // every leaf of the run: its cheques, or a gap
  const leaves = useMemo(() => {
    if (!data || !run) return [];
    const by = new Map();
    for (const c of data.cheques) for (const n of c.numbers) if (n >= run.from && n <= run.to) (by.get(n) || by.set(n, []).get(n)).push(c);
    const out = [];
    for (let n = run.to; n >= run.from; n--) out.push({ n, cheques: by.get(n) || [] });
    return asc ? out.reverse() : out;
  }, [data, run, asc]);

  const range = useChequeRange();
  const words = q.trim().toLowerCase();
  const match = (c) => !words || `${c.cheque_no} ${c.payee} ${c.amount}`.toLowerCase().includes(words);
  const shown = leaves.filter((l) =>
    show === "missing" ? l.cheques.length === 0 : show === "dupes" ? l.cheques.filter((c) => c.status !== "cancelled").length > 1 : (!words || l.cheques.some(match)) && (!range.on || l.cheques.some((c) => range.has(c.date))),
  );
  // fold runs of 3+ missing numbers into one line
  const rows = [];
  for (const l of shown) {
    const prev = rows[rows.length - 1];
    if (l.cheques.length === 0 && prev?.gap && Math.abs(prev.list[prev.list.length - 1] - l.n) === 1) {
      prev.list.push(l.n);
    } else if (l.cheques.length === 0) rows.push({ gap: true, key: l.n, list: [l.n] });
    else rows.push(l);
  }
  const dupes = leaves.filter((l) => l.cheques.filter((c) => c.status !== "cancelled").length > 1).length;
  const realBank = bank === "(no bank)" ? "" : bank;

  const copyMissing = () => {
    const miss = leaves.filter((l) => l.cheques.length === 0).map((l) => l.n).sort((a, b) => a - b);
    navigator.clipboard?.writeText(`${bank} cheques not in the register (${run.from}–${run.to}): ${miss.join(", ")}`);
    say(`Copied ${miss.length} missing numbers`);
  };

  return (
    <div className={cardCls}>
      <div className="px-4 py-3 border-b border-gray-100 flex flex-wrap items-center gap-2.5">
        {data && <Segmented value={bank} onChange={(v) => { setBank(v); setSeries(null); }} options={data.banks.map((b) => [b.bank, b.bank, b.count])} />}
        {runs.length > 1 && (
          <select value={run ? `${run.from}-${run.to}` : ""} onChange={(e) => setSeries(e.target.value.split("-").map(Number))} className={`${inputCls} w-auto`} title="Cheque book (run of numbers)">
            {runs.map((r) => (
              <option key={r.from} value={`${r.from}-${r.to}`}>No. {r.from}–{r.to} · {r.have} cheque{r.have === 1 ? "" : "s"}</option>
            ))}
          </select>
        )}
        <SearchBox value={q} onChange={setQ} placeholder="Payee, number or amount" className="w-64" />
        <Segmented size="sm" value={show} onChange={setShow} options={[["all", "All numbers"], ["missing", "Missing", run?.missing || 0], ["dupes", "Used twice", dupes]]} />
        <Segmented size="sm" value={asc ? "asc" : "desc"} onChange={(v) => setAsc(v === "asc")} options={[["desc", "Newest first"], ["asc", "Lowest first"]]} />
      </div>

      {!data ? (
        <div className="p-10"><Loader /></div>
      ) : !run ? (
        <Empty icon={Receipt} title="No numbered cheques for this bank" />
      ) : (
        <>
          <div className="px-4 py-2.5 border-b border-gray-100 flex flex-wrap items-center gap-x-5 gap-y-1 text-[13px] text-gray-600 bg-gray-50/60">
            <span>Numbers <b className="text-gray-900 tabular-nums">{run.from}–{run.to}</b> · {run.to - run.from + 1} leaves</span>
            <span><b className="text-gray-900 tabular-nums">{run.have}</b> in the register</span>
            <span className={run.missing ? "text-amber-800" : ""}><b className="tabular-nums">{run.missing}</b> missing</span>
            {dupes > 0 && <span className="text-red-700"><b className="tabular-nums">{dupes}</b> used twice</span>}
            {run.missing > 0 && (
              <button type="button" onClick={copyMissing} className="ml-auto inline-flex items-center gap-1 text-[13px] font-medium text-gray-600 hover:text-gray-900">
                <Copy className="size-3.5" /> Copy missing numbers
              </button>
            )}
          </div>
          {rows.length === 0 ? (
            <Empty icon={Receipt} title={show === "missing" ? "No numbers missing" : show === "dupes" ? "No number is used twice" : "Nothing matches"} />
          ) : (
            <table className="w-full">
              <thead className="bg-gray-50/80 border-b border-gray-100">
                <tr>
                  <th className={`${thCls} text-left w-28`}>No.</th>
                  <th className={`${thCls} text-left`}>Date</th>
                  <th className={`${thCls} text-left`}>Paid to</th>
                  <th className={`${thCls} text-right`}>Amount</th>
                  <th className={`${thCls} text-left`}>Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {rows.map((r) =>
                  r.gap ? (
                    <GapRows key={`g${r.key}`} r={r} open={!!openGaps[r.key]} onToggle={() => setOpenGaps((x) => ({ ...x, [r.key]: !x[r.key] }))}
                      bank={realBank} say={say} onRecord={onRecord} onSaved={() => setReload((n) => n + 1)} />
                  ) : (
                    <Fragment key={r.n}>
                      {r.cheques.map((c, i) => (
                        <tr key={c.id} onClick={() => c.id > 0 && onOpen(c.id)} title={c.narration || undefined}
                          className={`${c.id > 0 ? "cursor-pointer" : ""} hover:bg-gray-50 ${c.duplicated && c.status !== "cancelled" ? "bg-red-50/40" : ""}`}>
                          <td className="px-4 py-2.5 tabular-nums font-medium text-gray-900 whitespace-nowrap">
                            {i === 0 ? r.n : ""}
                            {c.numbers.length > 1 && i === 0 && <span className="ml-1.5 text-[11px] font-normal text-gray-500" title="One entry for several leaves">({c.cheque_no})</span>}
                            {c.duplicated && c.status !== "cancelled" && <span className="ml-1.5 inline-flex items-center gap-0.5 text-[11px] font-medium text-red-700"><CircleAlert className="size-3" /> twice</span>}
                          </td>
                          <td className="px-4 py-2.5 text-[13px] text-gray-600 whitespace-nowrap tabular-nums">{c.date ? fmtDate(c.date) : "—"}</td>
                          <td className="px-4 py-2.5 text-[14px]">
                            <span className={c.status === "cancelled" ? "text-gray-500" : "text-gray-900"}>{c.payee || "—"}</span>
                            {c.bills > 0 && <span className="ml-2 text-[12px] text-gray-500">{c.bills} bill{c.bills === 1 ? "" : "s"}</span>}
                            {c.narration && <div className="text-[12px] text-gray-500 truncate max-w-md">{c.narration}</div>}
                          </td>
                          <td className="px-4 py-2.5 text-right">{c.amount > 0 ? <Money v={c.amount} className="text-gray-900" /> : <span className="text-gray-400">—</span>}</td>
                          <td className="px-4 py-2.5">
                            {c.status === "in_marg" ? (
                              <span className="inline-flex items-center gap-1 h-6 px-2 rounded-full bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200 text-[12px] font-medium">In Marg</span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5"><StatusBadge s={c.status} size="sm" /><span className="text-[11px] text-amber-700">not in Marg yet</span></span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </Fragment>
                  ),
                )}
              </tbody>
            </table>
          )}
        </>
      )}
      {data?.unnumbered?.length > 0 && (
        <details className="border-t border-gray-100 px-4 py-3">
          <summary className="text-[13px] font-medium text-gray-600 cursor-pointer">{data.unnumbered.length} cheque{data.unnumbered.length === 1 ? "" : "s"} of this bank with no number on record</summary>
          <div className="mt-2 divide-y divide-gray-100">
            {data.unnumbered.map((c) => (
              <button key={c.id} type="button" onClick={() => c.id > 0 && onOpen(c.id)} title={c.narration || undefined} className="w-full flex items-center justify-between gap-3 py-2 text-left text-[13px] hover:bg-gray-50">
                <span><span className="text-gray-500">“{c.cheque_no || "blank"}”</span> · {c.payee} · {c.date ? fmtDate(c.date) : "no date"}</span>
                <Money v={c.amount} />
              </button>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

// A gap: one missing number, or a folded run of them (opens to each number).
function GapRows({ r, open, onToggle, bank, say, onRecord, onSaved }) {
  if (r.list.length < 3) return r.list.map((n) => <MissingRow key={n} n={n} bank={bank} say={say} onRecord={onRecord} onSaved={onSaved} />);
  return (
    <>
      <tr onClick={onToggle} className="cursor-pointer bg-amber-50/50 hover:bg-amber-50">
        <td colSpan={5} className="px-4 py-2 text-[13px] text-amber-900">
          <span className="inline-flex items-center gap-1.5">
            {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
            <b className="tabular-nums">{Math.min(...r.list)}–{Math.max(...r.list)}</b> not in the register · {r.list.length} numbers
            <span className="text-amber-700/80">— open to fill them in one by one</span>
          </span>
        </td>
      </tr>
      {open && r.list.map((n) => <MissingRow key={n} n={n} bank={bank} say={say} onRecord={onRecord} onSaved={onSaved} />)}
    </>
  );
}

function MissingRow({ n, bank, say, onRecord, onSaved }) {
  const canEdit = useChequeEdit();
  return (
    <tr className="bg-amber-50/30">
      <td className="px-4 py-2 tabular-nums font-medium text-amber-900">{n}</td>
      <td colSpan={3} className="px-4 py-2 text-[13px] text-amber-800">Not in the register</td>
      <td className="px-4 py-2">
        {canEdit && <Popover align="right" width="w-80" button={({ toggle }) => <Btn size="sm" icon={Plus} onClick={toggle}>Add details</Btn>}>
          {({ close }) => <FillGap n={n} bank={bank} say={say} onRecord={(d) => { close(); onRecord(d); }} onSaved={() => { close(); onSaved(); }} />}
        </Popover>}
      </td>
    </tr>
  );
}

function FillGap({ n, bank, say, onRecord, onSaved }) {
  const [kind, setKind] = useState("");
  const [date, setDate] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const draft = { bank, cheque_no: String(n), payment_date: "", status: "made" };
  if (kind !== "cancelled")
    return (
      <div>
        <div className="text-[13px] font-semibold text-gray-900 mb-2">Cheque {n}{bank ? ` · ${bank}` : ""} was…</div>
        <div className="space-y-1">
          <Choice icon={Factory} title="A cheque to a supplier" sub="Payee, amount, date and the bills it paid" onClick={() => onRecord(draft)} />
          <Choice icon={UserRound} title="Another payment" sub="Self, cash withdrawal, rent… — no bills" onClick={() => onRecord({ ...draft, other_payee: true })} />
          <Choice icon={Ban} title="Cancelled / spoiled leaf" sub="Torn, misprinted or voided" onClick={() => setKind("cancelled")} />
        </div>
      </div>
    );
  return (
    <div className="space-y-3">
      <div className="text-[13px] font-semibold text-gray-900">Cheque {n} — cancelled leaf</div>
      <label className="block">
        <span className="block text-[12px] font-medium text-gray-600 mb-1">Date (if known)</span>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={inputCls} />
      </label>
      <label className="block">
        <span className="block text-[12px] font-medium text-gray-600 mb-1">Why</span>
        <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Misprinted, torn, wrong amount…" className={inputCls} />
      </label>
      <div className="flex justify-between">
        <Btn size="sm" onClick={() => setKind("")}>Back</Btn>
        <Btn size="sm" variant="primary" busy={busy} onClick={async () => {
          setBusy(true);
          try {
            await apiFetch("/admin/cheques/book/cancelled", { method: "POST", body: JSON.stringify({ bank, cheque_no: String(n), date, reason }) });
            say(`Cheque ${n} recorded as a cancelled leaf`);
            onSaved();
          } catch (e) {
            say(e.message || "Could not save it", true);
          } finally {
            setBusy(false);
          }
        }}>Save as cancelled</Btn>
      </div>
    </div>
  );
}

function Choice({ icon: Icon, title, sub, onClick }) {
  return (
    <button type="button" onClick={onClick} className="w-full flex items-start gap-2.5 px-2.5 py-2 rounded-lg text-left hover:bg-gray-50">
      <Icon className="size-4 mt-0.5 text-gray-500" />
      <span>
        <span className="block text-[14px] font-medium text-gray-900">{title}</span>
        <span className="block text-[12px] text-gray-500">{sub}</span>
      </span>
    </button>
  );
}
