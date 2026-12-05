"use client";

// One payment, in a side panel: where the cheque is (a step tracker with
// the next step one click away), what it pays, remarks and history. Opens
// as a summary; Edit turns it into the form. A new payment opens as the form.

import { useEffect, useState } from "react";
import {
  ArrowRight, Ban, Check, ChevronDown, CirclePlus, FileMinus, Hourglass, Landmark, MessageSquare, Pencil, Receipt, Send, X,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import Loader from "@/components/Loader";
import InvoicePicker, { invoiceLabel, isNote, outstanding, toLinks } from "@/components/admin/cheques/InvoicePicker";
import ManufacturerPicker from "@/components/admin/cheques/ManufacturerPicker";
import {
  Btn, DateField, FLOW, Field, METHODS, Money, NEXT_STATUS, Popover, REGISTER_BANKS, STATUS, STATUS_KEYS, StatusBadge, inputCls,
} from "@/components/admin/cheques/ui";
import { fmtDate, fmtDateLong, fmtWhen, relDays, today } from "@/lib/chequeFormat";

const SOURCE = { import: "from the Invoice Tracker", print: "printed from Cheques" };

export default function PaymentDrawer({ id, draft, say, onClose, onSaved }) {
  const d0 = draft || {};
  const [p, setP] = useState(null);
  const [editing, setEditing] = useState(!id);
  const [form, setForm] = useState(() => (id ? null : {
    method: "cheque", bank: d0.bank || "", cheque_no: d0.cheque_no || "", payment_date: d0.payment_date || today(), payee: d0.payee || "",
    manufacturer_id: d0.manufacturer_id || null, other_payee: !!d0.other_payee, amount: d0.amount ? String(d0.amount) : "", status: d0.status || "made",
  }));
  const [links, setLinks] = useState(() => (id ? [] : (d0.invoices || []).map((inv) => ({ inv, amount: outstanding(inv).toFixed(2), own: 0 }))));
  const [remark, setRemark] = useState("");
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const load = () => setReload((n) => n + 1);

  useEffect(() => {
    const key = (e) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onClose]);

  const fill = (x) => {
    setForm({ method: x.method, bank: x.bank || "", cheque_no: x.cheque_no || "", payment_date: x.payment_date || "", payee: x.payee, manufacturer_id: x.manufacturer_id, other_payee: !x.manufacturer_id, amount: String(x.amount), status: x.status });
    setLinks(x.invoices.map((a) => ({ inv: a, amount: Math.abs(a.amount).toFixed(2), own: a.amount })));
  };
  useEffect(() => {
    if (!id) return;
    let off = false;
    (async () => {
      try {
        const x = await apiFetch(`/admin/cheques/register/${id}`);
        if (off) return;
        setP(x);
        fill(x);
      } catch (e) {
        if (off) return;
        say(e.message || "Could not load payment", true);
        onClose();
      }
    })();
    return () => {
      off = true;
    };
  }, [id, say, onClose, reload]);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const save = async () => {
    setBusy(true);
    try {
      const body = {
        ...form,
        // not a cheque: paid, or initiated (no cheque steps)
        status: !id && form.method !== "cheque" && form.status !== "made" ? "cleared" : form.status,
        amount: Number(form.amount),
        manufacturer_id: form.other_payee ? null : form.manufacturer_id,
        invoices: toLinks(links),
        remark: id ? "" : remark,
      };
      const out = await apiFetch(id ? `/admin/cheques/register/${id}` : "/admin/cheques/register", { method: id ? "PUT" : "POST", body: JSON.stringify(body) });
      say(id ? "Payment saved" : "Payment recorded");
      setRemark("");
      setEditing(false);
      onSaved(out);
      if (id) load();
    } catch (e) {
      say(e.message || "Could not save", true);
    } finally {
      setBusy(false);
    }
  };
  const setStatus = async (s) => {
    try {
      await apiFetch(`/admin/cheques/register/${id}/status`, { method: "POST", body: JSON.stringify({ status: s, note: remark }) });
      setRemark("");
      say(`Marked ${STATUS[s].label.toLowerCase()}`);
      onSaved({ id });
      load();
    } catch (e) {
      say(e.message || "Could not change status", true);
    }
  };
  const addRemark = async () => {
    if (!remark.trim()) return;
    try {
      await apiFetch(`/admin/cheques/register/${id}/remarks`, { method: "POST", body: JSON.stringify({ note: remark }) });
      setRemark("");
      onSaved({ id });
      load();
    } catch (e) {
      say(e.message || "Could not save remark", true);
    }
  };

  const title = !id ? "Record payment" : !p ? "" : p.method === "cheque" ? (p.cheque_no ? `Cheque #${p.cheque_no}` : "Cheque (not printed yet)") : `${METHODS[p.method] || ""} payment`;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-navy-900/30 backdrop-blur-[1px]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="w-full max-w-xl h-full bg-white shadow-2xl overflow-y-auto flex flex-col">
        <div className="sticky top-0 bg-white/95 backdrop-blur border-b border-gray-100 px-6 py-4 flex items-start gap-3 z-10">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2.5">
              <h3 className="text-[18px] font-semibold text-gray-900 truncate tabular-nums">{title}</h3>
              {p && <StatusBadge s={p.status} method={p.method} size="sm" />}
            </div>
            {p && <p className="text-[13px] text-gray-500 truncate">{p.manufacturer_name || p.payee}</p>}
          </div>
          {id && p && !editing && <Btn size="sm" icon={Pencil} onClick={() => setEditing(true)}>Edit</Btn>}
          <button type="button" onClick={onClose} className="size-8 inline-flex items-center justify-center rounded-lg text-gray-400 hover:text-gray-800 hover:bg-gray-100" aria-label="Close">
            <X className="size-5" />
          </button>
        </div>

        {!form || (id && !p) ? (
          <div className="p-10"><Loader /></div>
        ) : (
          <div className="p-6 space-y-6">
            {id && !editing && (p.method === "cheque"
              ? <StatusStepper status={p.status} onSet={setStatus} remark={remark} />
              : <NonChequeStatus p={p} onSet={setStatus} />)}

            {id && !editing ? (
              <Summary p={p} />
            ) : (
              <EditForm form={form} setForm={setForm} set={set} links={links} setLinks={setLinks} isNew={!id} />
            )}

            {(!id || !editing) && (
              <div>
                <div className="text-[13px] font-medium text-gray-700 mb-1.5">{id ? "Add a remark" : "Remark"}</div>
                <div className="relative">
                  <textarea value={remark} onChange={(e) => setRemark(e.target.value)} rows={2} placeholder="e.g. handed to Rajesh at the gate"
                    className={`${inputCls} h-auto py-2 pr-24 resize-none`} />
                  {id && (
                    <div className="absolute right-2 bottom-2">
                      <Btn size="sm" icon={Send} onClick={addRemark} disabled={!remark.trim()}>Add</Btn>
                    </div>
                  )}
                </div>
                {id && <p className="text-[12px] text-gray-500 mt-1">A remark typed here is also saved with a status change.</p>}
              </div>
            )}

            {editing && (
              <div className="flex gap-2 sticky bottom-0 bg-white py-3 -mb-3 border-t border-gray-100">
                <Btn variant="primary" icon={Check} busy={busy} onClick={save}>{id ? "Save changes" : "Record payment"}</Btn>
                <Btn onClick={() => (id ? (fill(p), setEditing(false)) : onClose())}>Cancel</Btn>
              </div>
            )}

            {id && !editing && p.events?.length > 0 && <Timeline p={p} />}
          </div>
        )}
      </div>
    </div>
  );
}

// A payment not by cheque: paid, or initiated and waiting to be confirmed.
function NonChequeStatus({ p, onSet }) {
  return (
    <div className="rounded-xl border border-gray-200 p-4 flex flex-wrap items-center gap-3">
      <StatusBadge s={p.status} method={p.method} />
      <span className="text-[13px] text-gray-500">{METHODS[p.method] || p.method} · {fmtDateLong(p.payment_date)}</span>
      <div className="ml-auto flex items-center gap-2">
        {p.status === "made" && <Btn size="sm" variant="primary" icon={Check} onClick={() => onSet("cleared")}>Confirm paid</Btn>}
        {p.status === "cleared" && <Btn size="sm" variant="ghost" onClick={() => onSet("made")}>Mark initiated</Btn>}
        {p.status !== "cancelled" && <Btn size="sm" variant="ghost" icon={Ban} onClick={() => onSet("cancelled")} className="text-red-600 hover:bg-red-50">Cancel</Btn>}
      </div>
    </div>
  );
}

// Made → In office → Handed over → Cleared, with the next step as a button
// and every other status under "More".
function StatusStepper({ status, onSet }) {
  const at = FLOW.indexOf(status);
  const next = NEXT_STATUS[status];
  const off = status === "queued" || status === "cancelled";
  return (
    <div className="rounded-xl border border-gray-200 p-4">
      {off ? (
        <div className={`flex items-center gap-2 text-[14px] ${status === "queued" ? "text-slate-700" : "text-gray-500"}`}>
          {status === "queued" ? <Hourglass className="size-4" /> : <Ban className="size-4" />}
          {status === "queued" ? "In the print queue — printing gives it its number and marks it Made." : "Cancelled."}
        </div>
      ) : (
        <ol className="flex items-start">
          {FLOW.map((k, i) => {
            const Icon = STATUS[k].icon;
            const done = i < at, cur = i === at;
            return (
              <li key={k} className="flex-1 flex flex-col items-center relative">
                {i > 0 && <span className={`absolute top-4 right-1/2 w-full h-0.5 -z-0 ${i <= at ? "bg-emerald-500" : "bg-gray-200"}`} />}
                <span className={`relative z-10 size-8 rounded-full flex items-center justify-center ring-4 ring-white ${done ? "bg-emerald-500 text-white" : cur ? "bg-navy-900 text-white" : "bg-gray-100 text-gray-400"}`}>
                  {done ? <Check className="size-4" strokeWidth={2.5} /> : <Icon className="size-4" />}
                </span>
                <span className={`mt-1.5 text-[12px] ${cur ? "font-semibold text-gray-900" : done ? "text-gray-700" : "text-gray-400"}`}>{STATUS[k].label}</span>
              </li>
            );
          })}
        </ol>
      )}
      <div className="flex items-center gap-2 mt-4">
        {next && <Btn size="sm" variant="primary" icon={ArrowRight} onClick={() => onSet(next)}>Mark {STATUS[next].label.toLowerCase()}</Btn>}
        <Popover
          button={({ toggle }) => (
            <Btn size="sm" variant="ghost" onClick={toggle}>More <ChevronDown className="size-4" /></Btn>
          )}
          width="w-52"
        >
          {({ close }) => (
            <div className="space-y-0.5">
              {STATUS_KEYS.filter((k) => k !== status).map((k) => {
                const Icon = STATUS[k].icon;
                return (
                  <button key={k} type="button" onClick={() => { close(); onSet(k); }}
                    className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md text-[13px] text-left hover:bg-gray-100 ${k === "cancelled" ? "text-red-600" : "text-gray-700"}`}>
                    <Icon className="size-4" /> {k === "cancelled" ? "Cancel this payment" : `Mark ${STATUS[k].label.toLowerCase()}`}
                  </button>
                );
              })}
            </div>
          )}
        </Popover>
      </div>
    </div>
  );
}

function Summary({ p }) {
  const now = today();
  const pd = p.payment_date > now && !["cleared", "cancelled"].includes(p.status);
  const rows = [
    ["Paid to", <span key="v">{p.manufacturer_name || p.payee}{!p.manufacturer_id && <span className="text-gray-500"> · other payee</span>}</span>],
    ["Paid by", METHODS[p.method] || p.method],
    p.bank && ["Bank", <span key="v" className="inline-flex items-center gap-1.5"><Landmark className="size-4 text-gray-400" />{p.bank}</span>],
    ["Date", <span key="v">{fmtDateLong(p.payment_date)}{pd && <span className="ml-2 text-[12px] font-medium text-sky-700 bg-sky-50 ring-1 ring-inset ring-sky-200 px-2 py-0.5 rounded-full">post-dated · {relDays(p.payment_date, now)}</span>}</span>],
  ].filter(Boolean);
  return (
    <>
      <div className="rounded-xl bg-gradient-to-br from-gray-50 to-white border border-gray-200 p-5">
        <div className="text-[12px] font-medium uppercase tracking-wide text-gray-500">Amount</div>
        <Money v={p.amount} className="block text-[30px] leading-9 font-semibold text-gray-900 tracking-tight" />
        <dl className="mt-4 grid grid-cols-[100px_1fr] gap-y-2 text-[14px]">
          {rows.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-gray-500">{k}</dt>
              <dd className="text-gray-900">{v}</dd>
            </div>
          ))}
        </dl>
      </div>
      <div>
        <div className="flex items-center gap-2 mb-2">
          <Receipt className="size-4 text-gray-400" />
          <span className="text-[14px] font-semibold text-gray-900">Bills this pays</span>
        </div>
        {p.invoices.length === 0 ? (
          <p className="text-[13px] text-amber-800 bg-amber-50 ring-1 ring-inset ring-amber-200 rounded-lg px-3 py-2">Not linked to a bill yet — Edit to link the bills it pays.</p>
        ) : (
          <ul className="rounded-xl border border-gray-200 divide-y divide-gray-100">
            {p.invoices.map((a) => (
              <li key={a.invoice_key} className="flex items-center gap-3 px-4 py-2.5">
                {isNote(a) ? <FileMinus className="size-4 text-emerald-600" /> : <Receipt className="size-4 text-gray-300" />}
                <div className="flex-1 min-w-0">
                  <div className={`text-[14px] truncate ${isNote(a) ? "text-emerald-700" : "text-gray-900"}`}>{invoiceLabel(a)}</div>
                  <div className="text-[12px] text-gray-500 truncate">{[a.marg_no, a.bill_date && fmtDate(a.bill_date)].filter(Boolean).join(" · ")}</div>
                </div>
                <Money v={Math.abs(a.amount)} neg={isNote(a)} className={isNote(a) ? "text-emerald-700" : "text-gray-900"} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}

function EditForm({ form, setForm, set, links, setLinks, isNew }) {
  return (
    <div>
      <div className="grid grid-cols-2 gap-x-3">
        <Field label="Paid by">
          <select value={form.method} onChange={set("method")} className={inputCls}>
            {Object.entries(METHODS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </Field>
        <Field label="Bank">
          {/* a list, so one bank is never two names (an old odd name stays pickable) */}
          <select value={form.bank} onChange={set("bank")} className={inputCls}>
            <option value="">—</option>
            {[...new Set([...REGISTER_BANKS, form.bank].filter(Boolean))].map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
        </Field>
        {form.method === "cheque" && (
          <Field label="Cheque no."><input value={form.cheque_no} onChange={set("cheque_no")} inputMode="numeric" className={`${inputCls} tabular-nums`} /></Field>
        )}
        <Field label="Amount">
          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">₹</span>
            <input value={form.amount} onChange={set("amount")} inputMode="decimal" className={`${inputCls} pl-7 tabular-nums`} />
          </div>
        </Field>
        {isNew && (
          <Field label="Status">
            {form.method === "cheque" ? (
              <select value={form.status} onChange={set("status")} className={inputCls}>
                {STATUS_KEYS.map((k) => <option key={k} value={k}>{STATUS[k].label}</option>)}
              </select>
            ) : (
              <select value={form.status === "made" ? "made" : "cleared"} onChange={set("status")} className={inputCls}>
                <option value="cleared">Paid</option>
                <option value="made">Initiated, not confirmed yet</option>
              </select>
            )}
          </Field>
        )}
      </div>
      <Field label={form.method === "cheque" ? "Cheque date" : "Date"}>
        <DateField value={form.payment_date} onChange={(v) => setForm((f) => ({ ...f, payment_date: v }))} quick={form.method === "cheque" ? [0, 15, 30, 45, 60] : [0, -1, -2]} />
      </Field>
      <Field label="Paid to">
        <ManufacturerPicker value={{ manufacturer_id: form.manufacturer_id, payee: form.payee, other_payee: form.other_payee }} onChange={(v) => setForm((f) => ({ ...f, ...v }))} />
      </Field>
      <Field label="Bills this pays">
        <InvoicePicker links={links} setLinks={setLinks} total={form.amount} manufacturerId={form.other_payee ? null : form.manufacturer_id} />
      </Field>
    </div>
  );
}

function Timeline({ p }) {
  return (
    <div>
      <div className="text-[14px] font-semibold text-gray-900 mb-3">History</div>
      <ol className="relative border-l border-gray-200 ml-3 space-y-4">
        {[...p.events].reverse().map((e) => {
          const st = e.status && STATUS[e.status];
          const Icon = e.kind === "remark" ? MessageSquare : e.kind === "status" ? st?.icon || ArrowRight : e.kind === "created" ? CirclePlus : Pencil;
          return (
            <li key={e.id} className="ml-5">
              <span className="absolute -left-3 size-6 rounded-full bg-white ring-1 ring-gray-200 flex items-center justify-center">
                <Icon className="size-3.5 text-gray-500" />
              </span>
              <div className="text-[14px] text-gray-800">
                {e.kind === "remark" ? <span className="whitespace-pre-wrap">{e.note}</span>
                  : e.kind === "status" ? <>Marked <b className="font-semibold">{st?.label || e.status}</b>{e.note ? <span className="text-gray-600"> — {e.note}</span> : ""}</>
                  : e.kind === "created" ? <>Recorded{st ? <> as <b className="font-semibold">{st.label}</b></> : ""}{SOURCE[p.source] ? `, ${SOURCE[p.source]}` : ""}{e.note ? <span className="text-gray-600"> — {e.note}</span> : ""}</>
                  : "Details or bills changed"}
              </div>
              <div className="text-[12px] text-gray-500">{e.actor || "—"} · {fmtWhen(e.created_at)}</div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
