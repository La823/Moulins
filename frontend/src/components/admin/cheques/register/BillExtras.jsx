"use client";

// Remarks and debit notes on a purchase bill, for the bill list and the
// supplier side panel. A remark is a note anyone leaves on the bill. A debit
// note made here takes its amount off the bill's cheque at once: the queued
// cheque if there is one, else the cheque "+ Cheque" makes. When the
// accountant enters it in Marg it is linked from the supplier panel, so it
// never counts twice. Backend: internal/cheques/debitnotes.go.

import { useState } from "react";
import { FileMinus, MessageSquare, Trash2 } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { Btn, DateField, Money, Popover, inputCls } from "@/components/admin/cheques/ui";
import { ago, inr, today } from "@/lib/format";

export const DN_REASONS = ["Rate difference", "Expiry / breakage return", "Short supply", "Scheme / discount", "Damaged goods"];

// what of a bill's app debit notes is still to come off a cheque
// (a bill worked out from Marg already has them taken off its remaining: 0)
export const notesLeft = (b) =>
  b.marg_based ? 0 : (b.debit_notes || []).filter((n) => n.status === "open").reduce((t, n) => t + Math.max(0, n.amount - n.used), 0);

// where a bill stands: from Marg when it was worked out from Marg (part paid
// when Marg's balance leaves only some of it), else from our cheques
export function billState(b, billPayState) {
  const s = billPayState(b.payments, b.remaining);
  if (b.marg_based && s === "unpaid" && b.owed < b.total - 0.5) return "part";
  return s;
}

// ---- remarks ------------------------------------------------------------------

// The bubble on a bill: how many remarks; opens the thread and a box to add one.
export function RemarksButton({ b, say, onChanged, align = "right", readOnly = false }) {
  const [list, setList] = useState(b.remarks || []);
  const [src, setSrc] = useState(b.remarks);
  if (src !== b.remarks) {
    setSrc(b.remarks);
    setList(b.remarks || []);
  }
  const n = list.length;
  if (readOnly && !n) return null; // nothing to read, and no adding
  return (
    <Popover align={align} width="w-80" button={({ toggle, open }) => (
      <button type="button" onClick={toggle} title={n ? `${n} remark${n === 1 ? "" : "s"}` : "Add a remark"}
        className={`h-8 inline-flex items-center gap-1 px-2 rounded-lg text-[12px] font-medium transition-colors ${
          n ? "bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200 hover:bg-amber-100" : `text-gray-400 hover:text-gray-700 hover:bg-gray-100 ${open ? "bg-gray-100 text-gray-700" : ""}`
        }`}>
        <MessageSquare className="size-3.5" />{n > 0 && <span className="tabular-nums">{n}</span>}
      </button>
    )}>
      <RemarkThread invoiceKey={b.invoice_key} list={list} setList={setList} say={say} onChanged={onChanged} readOnly={readOnly} />
    </Popover>
  );
}

export function RemarkThread({ invoiceKey, list, setList, say, onChanged, readOnly = false }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const add = async () => {
    if (!text.trim()) return;
    setBusy(true);
    try {
      const r = await apiFetch("/admin/cheques/bills/remarks", { method: "POST", body: JSON.stringify({ invoice_key: invoiceKey, note: text.trim() }) });
      setList((l) => [...l, r]);
      setText("");
      onChanged?.();
    } catch (e) {
      say(e.message || "Could not save the remark", true);
    } finally {
      setBusy(false);
    }
  };
  const remove = async (r) => {
    try {
      await apiFetch(`/admin/cheques/bills/remarks/${r.id}`, { method: "DELETE" });
      setList((l) => l.filter((x) => x.id !== r.id));
      onChanged?.();
    } catch (e) {
      say(e.message || "Could not delete it", true);
    }
  };
  return (
    <div>
      <div className="text-[13px] font-semibold text-gray-900 mb-2">Remarks</div>
      {list.length === 0 && <p className="text-[13px] text-gray-500 mb-2">None yet.</p>}
      <div className="space-y-2 max-h-56 overflow-y-auto mb-2">
        {list.map((r) => (
          <div key={r.id} className="group rounded-lg bg-amber-50/60 ring-1 ring-inset ring-amber-100 px-2.5 py-2">
            <p className="text-[13px] text-gray-800 whitespace-pre-wrap break-words">{r.note}</p>
            <div className="mt-1 flex items-center justify-between text-[11px] text-gray-500">
              <span>{r.by || "Someone"} · {ago(r.created_at)}</span>
              {!readOnly && <button type="button" onClick={() => remove(r)} className="opacity-0 group-hover:opacity-100 text-gray-400 hover:text-red-600" aria-label="Delete remark">
                <Trash2 className="size-3.5" />
              </button>}
            </div>
          </div>
        ))}
      </div>
      {!readOnly && <>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder="Write a remark…"
        onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) add(); }}
        className={`${inputCls} h-auto py-2 text-[13px]`} />
      <div className="mt-2 flex justify-end">
        <Btn size="sm" variant="primary" busy={busy} disabled={!text.trim()} onClick={add}>Add remark</Btn>
      </div>
      </>}
    </div>
  );
}

// ---- debit notes ----------------------------------------------------------------

// "Debit note" on a bill: a small form, and what it does to the cheque.
export function DebitNoteButton({ b, say, onDone, align = "right" }) {
  return (
    <Popover align={align} width="w-[22rem]" button={({ toggle, open }) => (
      <button type="button" onClick={toggle} title="Make a debit note against this bill"
        className={`h-8 inline-flex items-center gap-1 px-2 rounded-lg text-[12px] font-medium transition-colors text-gray-500 hover:text-emerald-800 hover:bg-emerald-50 ${open ? "bg-emerald-50 text-emerald-800" : ""}`}>
        <FileMinus className="size-3.5" /> Debit note
      </button>
    )}>
      {({ close }) => <DebitNoteForm bill={b} say={say} onDone={(r) => { close(); onDone?.(r); }} />}
    </Popover>
  );
}

// bill: the bill it is against; or partyCode (+ bills to choose from) for a
// note against the supplier in general.
export function DebitNoteForm({ bill, bills, partyCode, say, onDone }) {
  const [against, setAgainst] = useState(bill?.invoice_key || "");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState(DN_REASONS[0]);
  const [other, setOther] = useState("");
  const [date, setDate] = useState(today());
  const [busy, setBusy] = useState(false);
  const target = bill || (bills || []).find((x) => x.invoice_key === against) || null;
  const amt = parseFloat(amount) || 0;
  const left = target ? Math.max(0, target.remaining) : 0;
  const chequeNow = target ? Math.max(0, left - notesLeft(target)) : 0; // (Marg-based: remaining is already net)
  const why = reason === "Other" ? other.trim() : reason;

  const save = async () => {
    if (!(amt > 0) || !why) return;
    setBusy(true);
    try {
      const r = await apiFetch("/admin/cheques/debit-notes", {
        method: "POST",
        body: JSON.stringify({ invoice_key: target?.invoice_key || "", party_code: target ? "" : partyCode, amount: amt, reason: why, date }),
      });
      say(
        r.cheque_amount != null
          ? `Debit note ${inr(amt)} saved. Cheque ${r.cheque_no ? "#" + r.cheque_no : "in the queue"} is now ${inr(r.cheque_amount)}.`
          : r.on_next_cheque
          ? `Debit note ${inr(amt)} saved. This bill's cheque is already printed, so it comes off the supplier's next cheque.`
          : target
          ? `Debit note ${inr(amt)} saved. This bill's cheque will be ${inr(Math.max(0, chequeNow - amt))}.`
          : `Debit note ${inr(amt)} saved. It comes off the supplier's next cheque.`,
      );
      onDone?.(r);
    } catch (e) {
      say(e.message || "Could not save the debit note", true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <div>
        <div className="text-[14px] font-semibold text-gray-900">New debit note</div>
        <p className="text-[12px] text-gray-500">
          {target ? <>Against bill {target.supplier_bill_no || target.marg_no} · {inr(target.total)}</> : "Against the supplier — it comes off their next cheque."}
        </p>
      </div>
      {!bill && bills && (
        <label className="block">
          <span className="block text-[12px] font-medium text-gray-600 mb-1">Against</span>
          <select value={against} onChange={(e) => setAgainst(e.target.value)} className={inputCls}>
            <option value="">No bill — the supplier in general</option>
            {bills.filter((x) => x.remaining > 0.5).map((x) => (
              <option key={x.invoice_key} value={x.invoice_key}>{x.supplier_bill_no || x.marg_no} · {x.bill_date} · {inr(x.remaining)} to pay</option>
            ))}
          </select>
        </label>
      )}
      <label className="block">
        <span className="block text-[12px] font-medium text-gray-600 mb-1">Amount (₹)</span>
        <input autoFocus type="number" min="0" step="0.01" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className={inputCls} placeholder="0.00" />
      </label>
      <div>
        <span className="block text-[12px] font-medium text-gray-600 mb-1">For</span>
        <div className="flex flex-wrap gap-1.5">
          {[...DN_REASONS, "Other"].map((r) => (
            <button key={r} type="button" onClick={() => setReason(r)}
              className={`h-7 px-2.5 rounded-full text-[12px] font-medium border transition-colors ${reason === r ? "bg-navy-900 text-white border-navy-900" : "bg-white text-gray-600 border-gray-200 hover:border-gray-400"}`}>
              {r}
            </button>
          ))}
        </div>
        {reason === "Other" && <input value={other} onChange={(e) => setOther(e.target.value)} placeholder="What is it for?" className={`${inputCls} mt-2`} />}
      </div>
      <div>
        <span className="block text-[12px] font-medium text-gray-600 mb-1">Date</span>
        <DateField value={date} onChange={setDate} quick={[0, -1, -2]} postDatedHint={false} />
      </div>
      {target && amt > 0 && (
        <div className="rounded-lg bg-emerald-50/70 ring-1 ring-inset ring-emerald-200 px-3 py-2 text-[13px] text-emerald-900 flex items-center justify-between gap-2">
          <span>Cheque for this bill</span>
          <span className="tabular-nums">
            <Money v={chequeNow} className="line-through opacity-60" /> → <Money v={Math.max(0, chequeNow - amt)} strong />
          </span>
        </div>
      )}
      {target && amt > left + 0.5 && <p className="text-[12px] text-red-600">That is more than is left on the bill ({inr(left)}).</p>}
      <div className="flex justify-end">
        <Btn variant="primary" busy={busy} disabled={!(amt > 0) || !why || (target && amt > target.total + 0.5)} onClick={save}>Save debit note</Btn>
      </div>
    </div>
  );
}
