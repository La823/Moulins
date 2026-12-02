"use client";

// Partners › Deletion requests (was /panel/deletion-requests): partners and
// team members who asked in the app for their account to be removed. Approve
// deletes the account for good (asks first); Decline takes an optional reason. Backend: GET /admin/deletion-requests,
// PUT /admin/deletion-requests/{id}/approve | /reject.

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, CircleCheck, Phone, Trash2, UserRoundX } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import PageHeader from "@/components/admin/ui/PageHeader";
import { ConfirmDialog } from "@/components/admin/products/ui";
import { Btn, Empty, Popover, cardCls, inputCls, useToast } from "@/components/admin/ui/kit";
import { ago, fmtWhen } from "@/lib/format";

const ROLE = { partner: "Partner", employee: "Team member", admin: "Admin" };

export default function DeletionRequests() {
  const { user } = useAuth();
  const canAct = user?.role === "admin" || (user?.permissions || []).includes("deletion_requests_edit");
  const [list, setList] = useState(null);
  const [failed, setFailed] = useState("");
  const [busy, setBusy] = useState(null);
  const [ask, setAsk] = useState(null);
  const [reload, setReload] = useState(0);
  const [toast, say] = useToast();

  useEffect(() => {
    let off = false;
    apiFetch("/admin/deletion-requests")
      .then((d) => !off && setList(d.requests || []))
      .catch((e) => !off && setFailed(e.message || "Could not load the requests"));
    return () => {
      off = true;
    };
  }, [reload]);

  const who = (r) => r.user_name || r.user_phone;
  const approve = (r) =>
    setAsk({
      tone: "danger",
      title: `Delete ${who(r)}'s account?`,
      body: "Their login and account are removed for good. This can't be undone.",
      confirm: "Delete account",
      run: async () => {
        try {
          await apiFetch(`/admin/deletion-requests/${r.id}/approve`, { method: "PUT" });
          say(`${who(r)}'s account is deleted.`);
          setReload((n) => n + 1);
        } catch (e) {
          say(e.message || "Could not delete it", true);
        }
      },
    });
  const decline = async (r, notes) => {
    setBusy(r.id);
    try {
      await apiFetch(`/admin/deletion-requests/${r.id}/reject`, { method: "PUT", body: JSON.stringify({ notes }) });
      say(`Declined. ${who(r)}'s account stays.`);
      setReload((n) => n + 1);
    } catch (e) {
      say(e.message || "Could not decline it", true);
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <PageHeader
        above={
          <Link href="/panel/users" className="inline-flex items-center gap-1 h-7 text-[13px] font-medium text-white/60 hover:text-white">
            <ArrowLeft className="size-3.5" /> Partners
          </Link>
        }
        icon={UserRoundX}
        title="Deletion requests"
        subtitle="Partners and team members who asked in the app for their account to be removed."
      />

      <div className="max-w-3xl">
        {failed ? (
          <div className={cardCls}><Empty icon={UserRoundX} title="Couldn't load the requests">{failed}</Empty></div>
        ) : !list ? (
          <div className="space-y-3 animate-pulse">{[0, 1].map((i) => <div key={i} className={`${cardCls} h-28`} />)}</div>
        ) : list.length === 0 ? (
          <div className={cardCls}>
            <Empty icon={CircleCheck} title="No requests waiting">When someone asks to delete their account in the app, it shows here.</Empty>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-[14px] text-gray-700"><span className="font-semibold text-gray-900">{list.length}</span> waiting for a decision</p>
            {list.map((r) => (
              <div key={r.id} className={`${cardCls} p-5`}>
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[16px] font-semibold text-gray-900">{r.user_name || "No name"}</span>
                      <span className="h-6 inline-flex items-center px-2 rounded-full bg-gray-100 text-gray-700 text-[12px] font-medium">{ROLE[r.user_role] || r.user_role}</span>
                    </div>
                    <div className="mt-0.5 text-[13px] text-gray-600 inline-flex items-center gap-1.5 tabular-nums"><Phone className="size-3.5 text-gray-400" /> {r.user_phone}</div>
                    <div className="text-[12px] text-gray-500 mt-1" title={fmtWhen(r.requested_at)}>Asked {ago(r.requested_at)}</div>
                  </div>
                  {canAct && (
                    <div className="flex gap-2 shrink-0">
                      <Popover align="right" width="w-80" button={({ toggle }) => <Btn onClick={toggle} busy={busy === r.id}>Decline</Btn>}>
                        {({ close }) => <DeclineForm onSend={(notes) => { close(); decline(r, notes); }} />}
                      </Popover>
                      <Btn variant="danger" icon={Trash2} disabled={busy === r.id} onClick={() => approve(r)}>Delete account</Btn>
                    </div>
                  )}
                </div>
                {r.reason && (
                  <blockquote className="mt-3 rounded-lg bg-gray-50 ring-1 ring-inset ring-gray-100 px-3 py-2 text-[14px] text-gray-800">
                    &ldquo;{r.reason}&rdquo;
                  </blockquote>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <ConfirmDialog ask={ask} onClose={() => setAsk(null)} />
      {toast}
    </>
  );
}

function DeclineForm({ onSend }) {
  const [notes, setNotes] = useState("");
  return (
    <div className="space-y-2.5">
      <div className="text-[14px] font-semibold text-gray-900">Decline the request</div>
      <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} autoFocus placeholder="Why (optional)" className={`${inputCls} h-auto py-2 text-[13px]`} />
      <div className="flex justify-end">
        <Btn size="sm" variant="primary" onClick={() => onSend(notes.trim())}>Decline</Btn>
      </div>
    </div>
  );
}
