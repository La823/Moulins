"use client";

// Payments partners send from the app (the amount and a screenshot of the
// transfer), to check against the bank. Used on Partners › Payments (every
// partner, with search) and on a partner's Payments tab (userId). Click a row
// to see the screenshot large and Verify / Reject / send back to checking.
// Backend: GET /admin/payments (?status, ?search, ?user_id), PUT …/{id}/verify.

import { useEffect, useState } from "react";
import Link from "next/link";
import { Ban, BadgeCheck, Check, ChevronLeft, ChevronRight, Hourglass, ImageOff, IndianRupee, RotateCcw, X } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Btn, Empty, SearchBox, cardCls, inputCls, thCls } from "@/components/admin/ui/kit";
import { ago, fmtWhen } from "@/lib/format";

export const PAY_STATUS = {
  pending: { label: "To check", icon: Hourglass, tone: "bg-amber-50 text-amber-800 ring-amber-200" },
  verified: { label: "Verified", icon: BadgeCheck, tone: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  rejected: { label: "Rejected", icon: Ban, tone: "bg-red-50 text-red-700 ring-red-200" },
};
export const rupees = (v) => "₹" + Number(v || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });
const nice = (s) => (!s || s !== s.toUpperCase() ? s : s.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase()));
const PER_PAGE = 20;

export default function PaymentsList({ status = "", userId, say, onChanged }) {
  const { user } = useAuth();
  const canEdit = user?.role === "admin" || (user?.permissions || []).includes("payments_edit");
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState("");
  const [open, setOpen] = useState(null);
  const [reload, setReload] = useState(0);

  // wait for a pause in typing
  useEffect(() => {
    const t = setTimeout(() => {
      setQ(typed.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [typed]);

  const p = new URLSearchParams({ page: String(page), limit: String(PER_PAGE) });
  if (status) p.set("status", status);
  if (q) p.set("search", q);
  if (userId) p.set("user_id", userId);
  const want = p.toString();

  useEffect(() => {
    let off = false;
    apiFetch(`/admin/payments?${want}`)
      .then((d) => !off && (setData({ ...d, want }), setFailed("")))
      .catch((e) => !off && setFailed(e.message || "Could not load the payments"));
    return () => {
      off = true;
    };
  }, [want, reload]);

  const decide = async (pay, next, reason) => {
    try {
      await apiFetch(`/admin/payments/${pay.id}/verify`, { method: "PUT", body: JSON.stringify({ status: next, rejection_reason: reason || null }) });
      say?.(next === "verified" ? `${rupees(pay.amount)} from ${nice(pay.user_name) || "the partner"} verified.` : next === "rejected" ? "Payment rejected. They see why in the app." : "Back to checking.");
      setOpen(null);
      setReload((n) => n + 1);
      onChanged?.();
      return true;
    } catch (e) {
      say?.(e.message || "Could not save it", true);
      return false;
    }
  };

  const rows = data?.payments || [];
  const pages = Math.max(1, Math.ceil((data?.total || 0) / PER_PAGE));
  const stale = data && data.want !== want;

  return (
    <div className={cardCls}>
      {!userId && (
        <div className="px-4 py-3 border-b border-gray-100 flex items-center gap-3">
          <SearchBox value={typed} onChange={setTyped} placeholder="Partner name or phone" className="flex-1 max-w-md" />
          {data && <span className="ml-auto text-[13px] text-gray-500 tabular-nums">{data.total} payment{data.total === 1 ? "" : "s"}</span>}
        </div>
      )}
      {failed ? (
        <Empty icon={IndianRupee} title="Couldn't load the payments">{failed}</Empty>
      ) : !data ? (
        <div className="p-4 space-y-2 animate-pulse">{[0, 1, 2, 3].map((i) => <div key={i} className="h-12 rounded bg-gray-50" />)}</div>
      ) : rows.length === 0 ? (
        <Empty icon={IndianRupee} title={q ? "No payment matches" : status === "pending" ? "Nothing to check" : "No payments here"}>
          {!q && !status ? "Partners send payments from the app with a screenshot of the transfer." : null}
        </Empty>
      ) : (
        <table className={`w-full text-[14px] ${stale ? "opacity-60" : ""}`}>
          <thead className="bg-gray-50/80 border-b border-gray-200">
            <tr>
              {!userId && <th className={`${thCls} text-left`}>Partner</th>}
              <th className={`${thCls} text-right`}>Amount</th>
              <th className={`${thCls} text-left`}>Sent</th>
              <th className={`${thCls} text-left`}>Status</th>
              <th className={`${thCls} text-left`}>Checked</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {rows.map((r) => {
              const s = PAY_STATUS[r.status] || PAY_STATUS.pending;
              return (
                <tr key={r.id} onClick={() => setOpen(r)} className="cursor-pointer hover:bg-gray-50/70">
                  {!userId && (
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-gray-900">{nice(r.user_name) || "No name"}</div>
                      <div className="text-[12px] text-gray-500 tabular-nums">{r.user_phone}</div>
                    </td>
                  )}
                  <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-gray-900">{rupees(r.amount)}</td>
                  <td className="px-4 py-2.5 whitespace-nowrap">
                    <div className="text-gray-900">{ago(r.created_at)}</div>
                    <div className="text-[12px] text-gray-500">{fmtWhen(r.created_at)}</div>
                  </td>
                  <td className="px-4 py-2.5">
                    <span className={`inline-flex items-center gap-1 h-6 px-2 rounded-full ring-1 ring-inset text-[12px] font-medium ${s.tone}`}><s.icon className="size-3" /> {s.label}</span>
                    {r.status === "rejected" && r.rejection_reason && <div className="text-[12px] text-gray-500 mt-0.5 max-w-56 truncate" title={r.rejection_reason}>{r.rejection_reason}</div>}
                  </td>
                  <td className="px-4 py-2.5 text-[13px] text-gray-600 whitespace-nowrap">{r.verified_at ? fmtWhen(r.verified_at) : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {pages > 1 && (
        <div className="px-4 py-3 border-t border-gray-100 flex items-center justify-between text-[13px] text-gray-600">
          <span className="tabular-nums">Page {page} of {pages}</span>
          <div className="flex gap-2">
            <Btn size="sm" icon={ChevronLeft} disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Btn>
            <Btn size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next <ChevronRight className="size-4" /></Btn>
          </div>
        </div>
      )}
      {open && <Review pay={open} canEdit={canEdit} showPartner={!userId} onClose={() => setOpen(null)} decide={decide} />}
    </div>
  );
}

// the screenshot large, and the decision
function Review({ pay, canEdit, showPartner, onClose, decide }) {
  const [rejecting, setRejecting] = useState(false);
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState(false);
  const s = PAY_STATUS[pay.status] || PAY_STATUS.pending;
  const go = async (next, reason) => {
    setBusy(true);
    const ok = await decide(pay, next, reason);
    if (!ok) setBusy(false);
  };
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-navy-950/60" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="w-full max-w-4xl max-h-[92vh] rounded-2xl bg-white shadow-2xl overflow-hidden grid md:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="bg-gray-900 flex items-center justify-center min-h-64 max-h-[92vh] overflow-auto">
          {pay.screenshot_url ? (
            <a href={pay.screenshot_url} target="_blank" rel="noopener noreferrer" title="Open full size">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={pay.screenshot_url} alt="Payment screenshot" className="max-h-[88vh] w-auto object-contain" />
            </a>
          ) : (
            <span className="text-white/60 text-[14px] inline-flex items-center gap-2"><ImageOff className="size-5" /> No screenshot</span>
          )}
        </div>
        <div className="p-5 flex flex-col">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-[28px] leading-8 font-semibold tabular-nums text-gray-900">{rupees(pay.amount)}</div>
              <span className={`mt-1.5 inline-flex items-center gap-1 h-6 px-2 rounded-full ring-1 ring-inset text-[12px] font-medium ${s.tone}`}><s.icon className="size-3" /> {s.label}</span>
            </div>
            <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 -m-1 rounded-lg text-gray-400 hover:text-gray-800 hover:bg-gray-100"><X className="size-5" /></button>
          </div>
          <dl className="mt-4 space-y-2.5 text-[14px]">
            {showPartner && (
              <div>
                <dt className="text-[12px] text-gray-500">From</dt>
                <dd><Link href={`/panel/users/${pay.user_id}`} className="font-medium text-gray-900 hover:text-indigo-700">{nice(pay.user_name) || "No name"}</Link> <span className="text-gray-500 tabular-nums">· {pay.user_phone}</span></dd>
              </div>
            )}
            <div><dt className="text-[12px] text-gray-500">Sent</dt><dd className="text-gray-900">{fmtWhen(pay.created_at)}</dd></div>
            {pay.notes && <div><dt className="text-[12px] text-gray-500">Their note</dt><dd className="text-gray-900 whitespace-pre-wrap">{pay.notes}</dd></div>}
            {pay.verified_at && <div><dt className="text-[12px] text-gray-500">Checked</dt><dd className="text-gray-900">{fmtWhen(pay.verified_at)}</dd></div>}
            {pay.rejection_reason && <div><dt className="text-[12px] text-gray-500">Why rejected</dt><dd className="text-red-700">{pay.rejection_reason}</dd></div>}
          </dl>
          {canEdit && (
            <div className="mt-auto pt-5 space-y-2">
              {rejecting ? (
                <>
                  <textarea value={why} onChange={(e) => setWhy(e.target.value)} rows={3} autoFocus placeholder="Why? They see this in the app (optional)" className={`${inputCls} h-auto py-2 text-[13px]`} />
                  <div className="flex gap-2">
                    <Btn variant="ghost" onClick={() => setRejecting(false)} disabled={busy}>Back</Btn>
                    <Btn variant="danger" icon={Ban} busy={busy} onClick={() => go("rejected", why.trim())} className="flex-1">Reject</Btn>
                  </div>
                </>
              ) : (
                <>
                  {pay.status !== "verified" && <Btn variant="primary" icon={Check} busy={busy} onClick={() => go("verified")} className="w-full">Verify</Btn>}
                  {pay.status !== "rejected" && <Btn variant="danger" icon={Ban} disabled={busy} onClick={() => setRejecting(true)} className="w-full">Reject</Btn>}
                  {pay.status !== "pending" && <Btn variant="ghost" icon={RotateCcw} busy={busy} onClick={() => go("pending")} className="w-full">Back to checking</Btn>}
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
