"use client";

import { Landmark, Pencil, TriangleAlert } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { Btn, REGISTER_BANKS, smallInputCls } from "@/components/admin/cheques/ui";
import { fmtDate } from "@/lib/chequeFormat";

// The cheque book: the bank and the next cheque number. Every cheque put in
// the print queue takes the next free number from it as it is queued (from
// the bill list, the payment schedule or the writer); change it when a new
// cheque book starts or a leaf is spoilt. Warns when the next number is
// already used. counter: GET /admin/cheques/bills/settings; edit: the open
// editor's { bank, next_no } or null. onOpen (optional) opens the cheque
// that already has the number.
//
// The bank is spelt as the register spells it (HDFC, ICICI BANK…): the
// used-number check matches cheques by bank.
export default function BankCounter({ counter, edit, setEdit, setCounter, say, onOpen }) {
  const banks = [...new Set([...REGISTER_BANKS, counter?.bank].filter(Boolean))];

  const save = async (v = edit) => {
    try {
      const r = await apiFetch("/admin/cheques/bills/settings", { method: "PUT", body: JSON.stringify({ bank: v.bank, next_no: v.next_no }) });
      setCounter(r);
      setEdit(null);
      say(`Next cheque: ${r.bank ? r.bank + " " : ""}#${r.next_no}`);
    } catch (e) {
      say(e.message || "Could not save", true);
    }
  };

  const used = counter?.used_by;
  return (
    <div className="relative flex items-center gap-2">
      {used && !edit && (
        <span className="inline-flex items-center gap-1.5 h-8 pl-2.5 pr-1 rounded-lg text-[12px] text-amber-900 bg-amber-50 ring-1 ring-inset ring-amber-200">
          <TriangleAlert className="size-3.5" />
          <span>
            #{counter.next_no} is used —{" "}
            {onOpen ? (
              <button type="button" onClick={() => onOpen(used.id)} className="underline underline-offset-2">
                {used.payee}{used.date ? `, ${fmtDate(used.date)}` : ""}
              </button>
            ) : (
              <>{used.payee}{used.date ? `, ${fmtDate(used.date)}` : ""}</>
            )}
          </span>
          {counter.next_free ? (
            <button type="button" onClick={() => save({ bank: counter.bank, next_no: counter.next_free })} className="h-6 px-2 rounded-md bg-amber-600 text-white font-semibold">
              Use #{counter.next_free}
            </button>
          ) : (
            <span className="pr-1.5">set the next leaf</span>
          )}
        </span>
      )}
      <button type="button" onClick={() => setEdit(edit ? null : { bank: counter?.bank || "", next_no: counter?.next_no || "" })}
        title="Cheque book: every queued cheque takes the next number from here"
        className="group h-8 inline-flex items-center gap-2 pl-2.5 pr-2 rounded-lg border border-gray-200 bg-white text-[13px] hover:border-gray-400">
        <Landmark className="size-4 text-gray-400" />
        <span className="text-gray-600">{counter?.bank || "No bank"}</span>
        <span className="text-gray-300">·</span>
        <span className="text-gray-500">Next</span>
        <span className="font-semibold text-gray-900 tabular-nums">{counter ? (counter.next_no ? `#${counter.next_no}` : "not set") : "…"}</span>
        <Pencil className="size-3.5 text-gray-400 group-hover:text-gray-700" />
      </button>
      {edit && (
        <div className="absolute right-0 top-full mt-2 z-40 w-80 rounded-xl border border-gray-200 bg-white shadow-xl shadow-navy-950/10 p-4">
          <div className="text-[14px] font-semibold text-gray-900 mb-0.5">Cheque book</div>
          <p className="text-[12px] text-gray-500 mb-3">Every queued cheque takes the next number from here. Change it when a new cheque book starts or a leaf is spoilt.</p>
          <label className="block text-[12px] font-medium text-gray-600 mb-1">Bank (as the register spells it)</label>
          <select value={edit.bank} onChange={(e) => setEdit({ ...edit, bank: e.target.value })} className={`${smallInputCls} w-full mb-3`}>
            <option value="">No bank</option>
            {banks.map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
          <label className="block text-[12px] font-medium text-gray-600 mb-1">Next cheque no.</label>
          <input autoFocus value={edit.next_no} onChange={(e) => setEdit({ ...edit, next_no: e.target.value })}
            onKeyDown={(e) => { if (e.key === "Enter") save(); if (e.key === "Escape") setEdit(null); }}
            inputMode="numeric" placeholder="e.g. 004512" className={`${smallInputCls} w-full tabular-nums`} />
          <div className="flex justify-end gap-2 mt-4">
            <Btn size="sm" onClick={() => setEdit(null)}>Cancel</Btn>
            <Btn size="sm" variant="primary" onClick={() => save()}>Save</Btn>
          </div>
        </div>
      )}
    </div>
  );
}
