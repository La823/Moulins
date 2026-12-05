"use client";

// A manufacturer's credit period (days to pay, from the bill date), editable
// where you look at the supplier: the supplier panel and the To pay rows.
// Blank = the default (75). Saves to PUT /admin/cheques/suppliers/{id}/credit-days;
// every due date, overdue figure and payment schedule then uses the new value.

import { useState } from "react";
import { CalendarClock } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { forgetManufacturers } from "@/components/admin/cheques/ManufacturerPicker";
import { Btn, Popover } from "@/components/admin/cheques/ui";
import { useChequeEdit } from "../access";

// days: the period in use; isDefault: it's the default, not one of its own.
// manufacturerId null (a Marg party not linked to a manufacturer) = read-only.
export default function CreditDays({ manufacturerId, name, days, isDefault, say, onSaved, dark = false }) {
  const canEdit = useChequeEdit() && !!manufacturerId;
  const label = days != null ? `${days} days credit${isDefault ? " (default)" : ""}` : "no credit period";
  const cls = dark ? "text-white/60 hover:text-white" : "text-gray-500 hover:text-indigo-700";
  if (!canEdit) return <span className={`inline-flex items-center gap-1 ${dark ? "text-white/60" : "text-gray-500"}`}><CalendarClock className="size-3" /> {label}</span>;
  return (
    <Popover align="left" width="w-72" button={({ toggle }) => (
      <button type="button" onClick={(e) => { e.stopPropagation(); toggle(); }} title="Change the credit period"
        className={`inline-flex items-center gap-1 underline decoration-dotted underline-offset-2 ${cls}`}>
        <CalendarClock className="size-3" /> {label}
      </button>
    )}>
      {({ close }) => <Form manufacturerId={manufacturerId} name={name} days={isDefault ? null : days} say={say} close={close} onSaved={onSaved} />}
    </Popover>
  );
}

function Form({ manufacturerId, name, days, say, close, onSaved }) {
  const [v, setV] = useState(days != null ? String(days) : "");
  const [busy, setBusy] = useState(false);
  const save = async (raw) => {
    const n = raw.trim() === "" ? null : Number(raw);
    if (n !== null && (!Number.isInteger(n) || n < 0 || n > 365)) return say("Days must be a whole number from 0 to 365", true);
    setBusy(true);
    try {
      await apiFetch(`/admin/cheques/suppliers/${manufacturerId}/credit-days`, { method: "PUT", body: JSON.stringify({ credit_days: n }) });
      forgetManufacturers();
      say(`${name}: ${n == null ? "back to the default credit period" : n + " days credit"}`);
      close();
      onSaved?.();
    } catch (e) {
      say(e.message || "Could not save", true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); save(v); }} className="text-gray-900">
      <p className="text-[13px] font-medium mb-1">Credit period for {name}</p>
      <p className="text-[12px] text-gray-500 mb-2.5">Days to pay, counted from the bill date. Leave blank for the default (75 days).</p>
      <div className="flex items-center gap-2">
        <div className="inline-flex items-center rounded-lg border border-gray-300 bg-white focus-within:ring-4 focus-within:ring-indigo-100 focus-within:border-indigo-500">
          <input autoFocus value={v} onChange={(e) => setV(e.target.value)} inputMode="numeric" placeholder="75"
            className="w-16 h-9 px-2 bg-transparent text-right text-[14px] tabular-nums focus:outline-none placeholder:text-gray-300" />
          <span className="pr-2.5 text-[13px] text-gray-500">days</span>
        </div>
        <Btn size="sm" variant="primary" busy={busy} type="submit">Save</Btn>
        {days != null && <button type="button" disabled={busy} onClick={() => save("")} className="text-[12px] text-gray-500 hover:text-gray-900">Use default</button>}
      </div>
    </form>
  );
}
