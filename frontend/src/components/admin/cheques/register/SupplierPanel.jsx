"use client";

// A supplier at a glance, sliding in from the right of the register: who
// they are (Marg party, credit period), what we owe (to pay, overdue, debit
// notes still to use, cheques in the print queue, and what Marg's ledger
// says), then tabs — Marg ledger (opens first) · How much we owe · Marg bills
// (every bill, newest first, each with its payment, remarks and debit notes) ·
// Debit notes (made here, with "Entered in Marg" to link each to Marg's note
// so it never counts twice; and Marg's own) · Marg payments · Cheques (entered
// here) — those two in SupplierTabs.jsx.
// Backend: GET /admin/cheques/supplier?key=, plus the remarks and debit-note
// endpoints (internal/cheques/debitnotes.go).

import { useCallback, useEffect, useState } from "react";
import { Banknote, BookOpen, Calculator, CircleAlert, CircleCheck, Factory, FileMinus, Hourglass, Link2, Plus, Receipt, Wallet, X } from "lucide-react";
import { apiFetch } from "@/lib/api";
import MargLedgerPanel from "@/components/admin/MargLedgerPanel";
import { Btn, Money, PAY_STATES, PayStateBadge, Popover, billPayState } from "@/components/admin/cheques/ui";
import { fmtDate, inr } from "@/lib/format";
import { DebitNoteButton, DebitNoteForm, RemarksButton, billState, notesLeft } from "./BillExtras";
import { useChequeEdit } from "../access";
import OwedTab from "./OwedTab";
import CreditDays from "./CreditDays";
import { ChequesTab, MargPaymentsTab } from "./SupplierTabs";

const NOTE_STATUS = {
  open: { label: "Not in Marg yet", cls: "bg-amber-50 text-amber-800 ring-amber-200", icon: Hourglass },
  in_marg: { label: "In Marg", cls: "bg-emerald-50 text-emerald-700 ring-emerald-200", icon: CircleCheck },
  cancelled: { label: "Cancelled", cls: "bg-gray-100 text-gray-500 ring-gray-200", icon: X },
};

export default function SupplierPanel({ supplierKey, onClose, say, changed }) {
  const [p, setP] = useState(null);
  const [failed, setFailed] = useState("");
  const [tab, setTab] = useState("ledger"); // Marg's ledger first
  const [owed, setOwed] = useState(undefined); // Marg's ledger: what we owe now
  const [reload, setReload] = useState(0);

  const load = useCallback(() => {
    let off = false;
    apiFetch(`/admin/cheques/supplier?key=${encodeURIComponent(supplierKey)}`)
      .then((d) => !off && setP(d))
      .catch((e) => !off && setFailed(e.message || "Could not load the supplier"));
    return () => {
      off = true;
    };
  }, [supplierKey]);
  useEffect(() => load(), [load, reload]);
  useEffect(() => {
    let off = false;
    apiFetch(`/admin/cheques/ledger?key=${encodeURIComponent(supplierKey)}`)
      .then((a) => !off && setOwed(a.party_codes?.length ? a.owed : null))
      .catch(() => !off && setOwed(null));
    return () => {
      off = true;
    };
  }, [supplierKey]);
  useEffect(() => {
    const k = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  // something changed here: this panel and the page behind it reload
  const after = () => {
    setReload((n) => n + 1);
    changed?.();
  };

  const openNotes = p ? p.app_notes.filter((n) => n.status === "open").length : 0;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-navy-950/25" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="w-full max-w-5xl h-full bg-paper shadow-2xl flex flex-col">
        {/* header */}
        <div className="bg-gradient-to-br from-navy-950 via-navy-900 to-navy-800 text-white px-5 pt-4 pb-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="size-10 shrink-0 rounded-xl bg-white/10 ring-1 ring-gold-400/50 flex items-center justify-center"><Factory className="size-5 text-gold-300" /></span>
              <div className="min-w-0">
                <h3 className="text-[19px] font-semibold truncate">{p?.name || "…"}</h3>
                <div className="text-[12px] text-white/60 flex flex-wrap gap-x-2">
                  {p?.code && <span>{p.code}</span>}
                  {p?.party_codes?.length > 0 && <span>Marg {p.party_codes.join(", ")}</span>}
                  {p && <CreditDays dark manufacturerId={p.manufacturer_id} name={p.name} days={p.credit_days} isDefault={p.credit_default} say={say} onSaved={after} />}
                </div>
              </div>
            </div>
            <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/10" aria-label="Close"><X className="size-5" /></button>
          </div>
          <nav className="flex gap-0.5 mt-3 -mb-3 overflow-x-auto">
            {[["ledger", "Marg ledger", null, BookOpen], ["owe", "How much we owe", null, Calculator], ["bills", "Marg bills", p?.bills.length, Receipt], ["margpay", "Marg payments", null, Banknote], ["cheques", "Cheques", null, Wallet], ["notes", "Debit notes", openNotes || null, FileMinus]].map(([k, l, n, Icon]) => (
              <button key={k} type="button" onClick={() => setTab(k)}
                className={`relative shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 px-2.5 h-10 text-[13px] font-medium ${tab === k ? "text-white" : "text-white/55 hover:text-white"}`}>
                <Icon className={`size-4 ${tab === k ? "text-gold-300" : ""}`} /> {l}
                {n > 0 && <span className={`min-w-5 h-5 px-1.5 rounded-full text-[11px] font-bold flex items-center justify-center ${tab === k ? "bg-gold-400 text-navy-950" : "bg-white/15"}`}>{n}</span>}
                {tab === k && <span className="absolute left-2 right-2 bottom-0 h-[3px] rounded-t-full bg-gold-400" />}
              </button>
            ))}
          </nav>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {failed ? (
            <p className="text-[14px] text-gray-600">{failed}</p>
          ) : !p ? (
            <div className="space-y-3 animate-pulse">{[0, 1, 2, 3].map((i) => <div key={i} className="h-16 rounded-xl bg-white border border-stone-200" />)}</div>
          ) : (
            <>
              {/* what we owe, by our own records (the first tab works it out from Marg) */}
              {tab !== "owe" && <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mb-5">
                <Stat label="To pay" icon={Wallet} v={p.to_pay} />
                <Stat label="Overdue" icon={CircleAlert} v={p.overdue} tone={p.overdue > 0.5 ? "text-red-600" : ""} />
                <Stat label="Debit notes to use" icon={FileMinus} v={p.notes_open} tone={p.notes_open > 0.5 ? "text-emerald-700" : ""} />
                <Stat label="In print queue" icon={Hourglass} v={p.in_queue} />
              </div>
              <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-gray-600">
                <span>
                  To pay after debit notes: <Money v={Math.max(0, p.to_pay - p.notes_open)} strong className="text-gray-900" />
                </span>
                {owed !== undefined && owed !== null && (
                  <span title="What Marg's live ledger says we owe them now">
                    Marg says we owe <Money v={Math.abs(owed)} strong className="text-gray-900" />{owed < -0.5 && " (advance)"}
                  </span>
                )}
              </div>
              </>}

              {tab === "owe" && <OwedTab supplierKey={supplierKey} say={say} after={after} reload={reload} creditDays={p.credit_days} creditDefault={p.credit_default} allBills={p.bills} />}
              {tab === "bills" && <BillsTab p={p} say={say} after={after} />}
              {tab === "margpay" && <MargPaymentsTab supplierKey={supplierKey} />}
              {tab === "cheques" && <ChequesTab supplierKey={supplierKey} reload={reload} />}
              {tab === "notes" && <NotesTab p={p} say={say} after={after} />}
              {tab === "ledger" && (
                <div className="rounded-2xl bg-white border border-stone-200 p-4">
                  <MargLedgerPanel accountKey={supplierKey} hideLink flat />
                </div>
              )}
            </>
          )}
        </div>
      </aside>
    </div>
  );
}

function Stat({ label, icon: Icon, v, tone = "" }) {
  return (
    <div className="rounded-xl bg-white border border-stone-200 px-3 py-2">
      <div className="flex items-center gap-1 text-[11px] font-medium text-gray-500"><Icon className="size-3.5" /> {label}</div>
      <Money v={v} className={`block text-[15px] font-semibold text-gray-900 ${tone}`} />
    </div>
  );
}

function BillsTab({ p, say, after }) {
  const canEdit = useChequeEdit();
  // every bill by default (paid ones too), newest date first
  const [show, setShow] = useState("all");
  const isOpen = (b) => b.remaining > 0.5 || b.payments.some((x) => x.status === "queued");
  const openN = p.bills.filter(isOpen).length;
  const bills = p.bills.filter((b) => (show === "open" ? isOpen(b) : true))
    .sort((a, b) => (b.bill_date || "").localeCompare(a.bill_date || "") || (b.marg_no || "").localeCompare(a.marg_no || ""));
  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <div className="inline-flex p-0.5 rounded-lg bg-gray-100 border border-gray-200/70">
          {[["all", `All bills (${p.bills.length})`], ["open", `To pay (${openN})`]].map(([k, l]) => (
            <button key={k} type="button" onClick={() => setShow(k)}
              className={`h-7 px-2.5 rounded-md text-[13px] font-medium ${show === k ? "bg-white text-gray-900 shadow-sm ring-1 ring-gray-200" : "text-gray-600"}`}>{l}</button>
          ))}
        </div>
        <span className="text-[12px] text-gray-500">{bills.length} bill{bills.length === 1 ? "" : "s"}</span>
      </div>
      {bills.length === 0 ? (
        <p className="text-[14px] text-gray-500 py-6 text-center">{show === "open" ? "Nothing left to pay." : "No bills in the last 12 months."}</p>
      ) : (
        <div className="rounded-2xl bg-white border border-stone-200 divide-y divide-gray-100">
          {bills.map((b) => {
            const st = billState(b, billPayState);
            // from Marg: remaining is already net of debit notes made here
            const dn = b.marg_based ? b.pending_notes : notesLeft(b);
            const covered = b.marg_based ? b.owed > 0.5 && b.remaining <= 0.5 && b.pending_notes > 0.5 : b.remaining > 0.5 && dn > 0.5 && b.remaining - dn <= 0.5;
            return (
              <div key={b.invoice_key} className={`px-3.5 py-2.5 ${covered ? "bg-emerald-50/60" : PAY_STATES[st].row}`}>
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 text-[14px]">
                      <span className="font-medium text-gray-900 tabular-nums">{b.supplier_bill_no || b.marg_no}</span>
                      <span className="text-[12px] text-gray-500">{fmtDate(b.bill_date)}</span>
                      {b.due_on && b.remaining > 0.5 && <span className="text-[12px] text-gray-500">· due {fmtDate(b.due_on)}</span>}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      {covered ? (
                        <span className="inline-flex items-center gap-1 h-6 px-2 rounded-full bg-emerald-100 text-emerald-800 ring-1 ring-inset ring-emerald-300 text-[12px] font-semibold">
                          <FileMinus className="size-3.5" /> Covered by debit note
                        </span>
                      ) : (
                        <PayStateBadge state={st} />
                      )}
                      {b.payments.map((x) => (
                        <span key={x.id} className="text-[12px] text-gray-600 tabular-nums">{x.method === "cheque" ? (x.cheque_no ? `#${x.cheque_no}` : "cheque, no number yet") : x.method} <Money v={x.amount} /></span>
                      ))}
                      {(b.debit_notes || []).filter((n) => n.status !== "cancelled").map((n) => (
                        <span key={n.id} title={`by ${n.by || "—"} · ${fmtDate(n.note_date)}`} className="inline-flex items-center gap-1 h-6 px-2 rounded-full bg-emerald-50 text-emerald-800 ring-1 ring-inset ring-emerald-200 text-[12px] font-medium">
                          <FileMinus className="size-3.5" /> Debit note −{inr(n.amount)} · {n.reason}
                          <span className={n.status === "in_marg" ? "text-emerald-700" : "text-amber-700"}>· {n.status === "in_marg" ? "in Marg" : "not in Marg yet"}</span>
                        </span>
                      ))}
                    </div>
                    {b.remarks?.length > 0 && <p className="mt-1 text-[12px] text-amber-800 truncate" title={b.remarks[b.remarks.length - 1].note}>“{b.remarks[b.remarks.length - 1].note}”</p>}
                  </div>
                  <div className="text-right shrink-0">
                    <Money v={b.total} className="text-gray-900 font-medium" />
                    {!b.marg_based && b.remaining > 0.5 && b.used > 0.5 && <div className="text-[11px] text-amber-700">{inr(b.remaining)} left</div>}
                    {b.marg_based && b.owed > 0.5 && b.owed < b.total - 0.5 && <div className="text-[11px] text-amber-700">{inr(b.owed)} still owed</div>}
                    {dn > 0.5 && (b.marg_based || b.remaining > 0.5) && (
                      <div className="text-[12px] tabular-nums">
                        <div className="text-emerald-700 font-medium">− {inr(dn)}</div>
                        <div className="text-gray-900 font-semibold">= {inr(b.marg_based ? b.remaining : Math.max(0, b.remaining - dn))} to pay</div>
                      </div>
                    )}
                    <div className="mt-1 flex justify-end gap-0.5">
                      <RemarksButton b={b} say={say} onChanged={after} readOnly={!canEdit} />
                      {canEdit && (b.remaining > 0.5 || (b.marg_based && b.owed > 0.5)) && !covered && <DebitNoteButton b={b} say={say} onDone={after} />}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function NotesTab({ p, say, after }) {
  const canEdit = useChequeEdit();
  const [adding, setAdding] = useState(false);
  // Marg's notes not yet tied to one made here: what an app note can be linked to
  const free = p.marg_notes.filter((m) => !m.linked_app_note);
  return (
    <div className="space-y-5">
      <section>
        <div className="flex items-center justify-between mb-2">
          <h4 className="text-[14px] font-semibold text-gray-900">Made here</h4>
          {canEdit && <Btn size="sm" icon={Plus} onClick={() => setAdding((a) => !a)}>{adding ? "Close" : "New debit note"}</Btn>}
        </div>
        {adding && (
          <div className="rounded-2xl bg-white border border-stone-200 p-4 mb-3">
            <DebitNoteForm bills={p.bills} partyCode={p.party_codes[0]} say={say} onDone={() => { setAdding(false); after(); }} />
          </div>
        )}
        {p.app_notes.length === 0 ? (
          <p className="text-[13px] text-gray-500">None made here yet.</p>
        ) : (
          <div className="rounded-2xl bg-white border border-stone-200 divide-y divide-gray-100">
            {p.app_notes.map((n) => {
              const S = NOTE_STATUS[n.status];
              const match = free.filter((m) => Math.abs(m.total - n.amount) < 1);
              return (
                <div key={n.id} className={`px-3.5 py-2.5 ${n.status === "cancelled" ? "opacity-60" : ""}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Money v={n.amount} strong className="text-gray-900" />
                        <span className={`inline-flex items-center gap-1 h-5 px-1.5 rounded-full ring-1 ring-inset text-[11px] font-medium ${S.cls}`}><S.icon className="size-3" /> {S.label}{n.marg_no ? ` · Marg ${n.marg_no}` : ""}</span>
                      </div>
                      <div className="text-[13px] text-gray-700 mt-0.5">{n.reason}</div>
                      <div className="text-[12px] text-gray-500">
                        {fmtDate(n.note_date)}{n.against_label ? ` · against bill ${n.against_label}` : " · the supplier in general"} · by {n.by || "—"}
                        {n.used > 0.5 && <> · taken off cheques: {inr(n.used)}</>}
                      </div>
                    </div>
                    {canEdit && n.status === "open" && (
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <LinkToMarg note={n} free={free} match={match} say={say} after={after} />
                        <CancelNote note={n} say={say} after={after} />
                      </div>
                    )}
                  </div>
                  {n.status === "open" && match.length > 0 && (
                    <p className="mt-1.5 text-[12px] text-emerald-800 bg-emerald-50 rounded-md px-2 py-1 inline-flex items-center gap-1">
                      <Link2 className="size-3.5" /> Marg has a debit note of the same amount ({match.map((m) => m.marg_no).join(", ")}) — link it so it isn&apos;t counted twice.
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section>
        <h4 className="text-[14px] font-semibold text-gray-900 mb-2">In Marg <span className="font-normal text-gray-500 text-[13px]">· last 12 months</span></h4>
        {p.marg_notes.length === 0 ? (
          <p className="text-[13px] text-gray-500">No debit notes in Marg.</p>
        ) : (
          <div className="rounded-2xl bg-white border border-stone-200 divide-y divide-gray-100">
            {p.marg_notes.map((m) => (
              <div key={m.invoice_key} className="px-3.5 py-2 flex items-center justify-between gap-3 text-[13px]">
                <div>
                  <span className="font-medium text-gray-900 tabular-nums">Marg {m.marg_no}</span>
                  <span className="text-gray-500"> · {fmtDate(m.bill_date)}</span>
                  {m.linked_app_note && <span className="ml-2 text-[11px] text-emerald-700">made here first</span>}
                </div>
                <div className="text-right">
                  <Money v={m.total} className="text-gray-900" />
                  <div className="text-[11px] text-gray-500">{m.remaining > 0.5 ? `${inr(m.remaining)} still to use` : "used on cheques"}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function LinkToMarg({ note, free, match, say, after }) {
  const [busy, setBusy] = useState(false);
  const link = async (m, close) => {
    setBusy(true);
    try {
      await apiFetch(`/admin/cheques/debit-notes/${note.id}/link`, { method: "POST", body: JSON.stringify({ marg_invoice_key: m.invoice_key }) });
      say(`Linked to Marg's debit note ${m.marg_no}. From now on Marg's note is the one that counts.`);
      close();
      after();
    } catch (e) {
      say(e.message || "Could not link it", true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Popover align="right" width="w-80" button={({ toggle }) => (
      <Btn size="sm" icon={Link2} onClick={toggle} className={match.length ? "!border-emerald-300 !text-emerald-800" : ""}>Entered in Marg</Btn>
    )}>
      {({ close }) => (
        <div>
          <p className="text-[13px] text-gray-700 mb-2">Which of Marg&apos;s debit notes is this one? After linking, only Marg&apos;s counts.</p>
          {free.length === 0 ? (
            <p className="text-[13px] text-gray-500">No unlinked debit notes from this supplier in Marg yet. Once the accountant enters it and Marg syncs (every 15 minutes), it shows here.</p>
          ) : (
            <div className="max-h-64 overflow-y-auto -mx-1">
              {[...free].sort((a, b) => Math.abs(a.total - note.amount) - Math.abs(b.total - note.amount)).map((m) => (
                <button key={m.invoice_key} type="button" disabled={busy} onClick={() => link(m, close)}
                  className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-md hover:bg-gray-50 text-left text-[13px]">
                  <span>Marg {m.marg_no} <span className="text-gray-500">· {fmtDate(m.bill_date)}</span></span>
                  <span className={`tabular-nums ${Math.abs(m.total - note.amount) < 1 ? "text-emerald-700 font-medium" : "text-gray-700"}`}>{inr(m.total)}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </Popover>
  );
}

function CancelNote({ note, say, after }) {
  const [busy, setBusy] = useState(false);
  return (
    <Popover align="right" width="w-72" button={({ toggle }) => (
      <button type="button" onClick={toggle} className="text-[12px] text-gray-500 hover:text-red-600">Cancel</button>
    )}>
      {({ close }) => (
        <div>
          <p className="text-[13px] text-gray-700 mb-3">
            Cancel this debit note of {inr(note.amount)}?{note.used > 0.5 && " What it took off the queued cheque goes back on."}
          </p>
          <div className="flex justify-end gap-2">
            <Btn size="sm" onClick={close}>Keep it</Btn>
            <Btn size="sm" variant="danger" busy={busy} onClick={async () => {
              setBusy(true);
              try {
                await apiFetch(`/admin/cheques/debit-notes/${note.id}/cancel`, { method: "POST" });
                say("Debit note cancelled.");
                close();
                after();
              } catch (e) {
                say(e.message || "Could not cancel it", true);
              } finally {
                setBusy(false);
              }
            }}>Cancel note</Btn>
          </div>
        </div>
      )}
    </Popover>
  );
}
