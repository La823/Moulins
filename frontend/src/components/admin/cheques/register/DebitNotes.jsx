"use client";

// Debit notes made here, across every supplier — the accountant's list of
// what to enter in Marg. "To enter in Marg" are the open ones; once Marg has
// a note of the same supplier and amount it links itself (or link it by hand
// in the supplier panel) and moves to "In Marg". Copy gives the open list as
// plain lines to paste or send.
// Backend: GET /admin/cheques/debit-notes?status=.

import { useEffect, useState } from "react";
import { CircleCheck, Copy, FileMinus, Hourglass, X } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { Btn, Empty, Money, Segmented, cardCls, thCls } from "@/components/admin/cheques/ui";
import { fmtDate, inr } from "@/lib/format";
import Loader from "@/components/Loader";
import { useChequeRange } from "../range";
import SupplierPanel from "./SupplierPanel";

const STATUS = {
  open: { label: "To enter in Marg", cls: "bg-amber-50 text-amber-800 ring-amber-200", icon: Hourglass },
  in_marg: { label: "In Marg", cls: "bg-emerald-50 text-emerald-700 ring-emerald-200", icon: CircleCheck },
  cancelled: { label: "Cancelled", cls: "bg-gray-100 text-gray-500 ring-gray-200", icon: X },
};

export default function DebitNotesTab({ say, refresh, changed }) {
  const [status, setStatus] = useState("open");
  const [list, setList] = useState(null);
  const [panel, setPanel] = useState(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let off = false;
    apiFetch(`/admin/cheques/debit-notes?status=${status === "all" ? "" : status}`)
      .then((d) => !off && setList(d.notes || []))
      .catch((e) => !off && say(e.message || "Could not load the debit notes", true));
    return () => {
      off = true;
    };
  }, [status, refresh, reload, say]);

  const range = useChequeRange();
  const notes = list && list.filter((n) => range.has(n.note_date));
  const total = (notes || []).reduce((t, n) => t + n.amount, 0);
  const copy = () => {
    const lines = (notes || []).map((n) => `${fmtDate(n.note_date)} · ${n.supplier}${n.against_label ? ` · bill ${n.against_label}` : ""} · ${inr(n.amount)} · ${n.reason}`);
    navigator.clipboard?.writeText(`Debit notes to enter in Marg (${lines.length}):\n` + lines.join("\n"));
    say(`Copied ${lines.length} debit note${lines.length === 1 ? "" : "s"}`);
  };

  return (
    <div className={cardCls}>
      <div className="px-4 py-3 border-b border-gray-100 flex flex-wrap items-center gap-2.5">
        <Segmented value={status} onChange={setStatus} options={[["open", "To enter in Marg"], ["in_marg", "In Marg"], ["cancelled", "Cancelled"], ["all", "All"]]} />
        {notes && notes.length > 0 && (
          <span className="text-[13px] text-gray-600 tabular-nums">{notes.length} note{notes.length === 1 ? "" : "s"} · <Money v={total} strong className="text-gray-900" /></span>
        )}
        {status === "open" && notes?.length > 0 && <Btn size="sm" icon={Copy} onClick={copy} className="ml-auto">Copy for the accountant</Btn>}
      </div>
      {status === "open" && (
        <p className="px-4 py-2.5 text-[13px] text-gray-600 bg-amber-50/40 border-b border-amber-100">
          These debit notes are already taken off the cheques. Enter each in Marg; when Marg has one from the same supplier for the same amount, it links itself and moves to “In Marg”.
        </p>
      )}
      {!list ? (
        <div className="p-10"><Loader /></div>
      ) : notes.length === 0 ? (
        <Empty icon={FileMinus} title={status === "open" ? "Nothing waiting to be entered in Marg" : "No debit notes here"}>
          Make one from a bill in To pay, or from a supplier&apos;s panel.
        </Empty>
      ) : (
        <table className="w-full">
          <thead className="bg-gray-50/80 border-b border-gray-100">
            <tr>
              <th className={`${thCls} text-left`}>Date</th>
              <th className={`${thCls} text-left`}>Supplier</th>
              <th className={`${thCls} text-left`}>Against</th>
              <th className={`${thCls} text-right`}>Amount</th>
              <th className={`${thCls} text-left`}>For</th>
              <th className={`${thCls} text-left`}>Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {notes.map((n) => {
              const S = STATUS[n.status];
              return (
                <tr key={n.id} className={n.status === "cancelled" ? "opacity-60" : ""}>
                  <td className="px-4 py-2.5 text-[13px] text-gray-600 whitespace-nowrap tabular-nums">{fmtDate(n.note_date)}</td>
                  <td className="px-4 py-2.5">
                    <button type="button" onClick={() => setPanel(n.supplier_key)} className="text-[14px] font-medium text-gray-900 hover:text-indigo-700 hover:underline underline-offset-2 text-left">{n.supplier}</button>
                    <div className="text-[12px] text-gray-500">by {n.by || "—"}</div>
                  </td>
                  <td className="px-4 py-2.5 text-[13px] text-gray-700 tabular-nums">{n.against_label ? `Bill ${n.against_label}` : <span className="text-gray-400">The supplier</span>}</td>
                  <td className="px-4 py-2.5 text-right">
                    <Money v={n.amount} className="text-gray-900 font-medium" />
                    {n.used > 0.5 && <div className="text-[11px] text-emerald-700">taken off a cheque</div>}
                  </td>
                  <td className="px-4 py-2.5 text-[13px] text-gray-700">{n.reason}</td>
                  <td className="px-4 py-2.5">
                    <span className={`inline-flex items-center gap-1 h-6 px-2 rounded-full ring-1 ring-inset text-[12px] font-medium ${S.cls}`}>
                      <S.icon className="size-3.5" /> {S.label}{n.marg_no ? ` · ${n.marg_no}` : ""}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {panel && <SupplierPanel key={panel} supplierKey={panel} onClose={() => setPanel(null)} say={say} changed={() => { setReload((x) => x + 1); changed?.(); }} />}
    </div>
  );
}
