"use client";

// Partners › Requests, two kinds as the header's tabs:
//   From partners     — what partners ask for in the app's Requests screen
//                       (was Others › Requests, /panel/requests): Waiting →
//                       Working on it → Done / Turned down, with a note
//   Become a partner  — visitors who signed up with Google and asked to join
//                       (was /panel/partnership-requests): New → Contacted →
//                       Now a partner / Declined, with a staff note
// ?kind=app|join opens one. Backend: /admin/requests (requests_view/_edit),
// /admin/partnership-requests (partners_view/_edit).

import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Ban, Check, CircleCheck, Hourglass, Inbox, Loader, Mail, MapPin, MessageSquareText, Phone, PhoneCall, RotateCcw, Sparkles, UserPlus } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import PageHeader from "@/components/admin/ui/PageHeader";
import { Btn, Empty, Segmented, cardCls, inputCls, useToast } from "@/components/admin/ui/kit";
import { ago, fmtWhen } from "@/lib/format";

const STATUS = {
  new: { label: "New", icon: Sparkles, tone: "bg-sky-50 text-sky-800 ring-sky-200" },
  contacted: { label: "Contacted", icon: PhoneCall, tone: "bg-amber-50 text-amber-800 ring-amber-200" },
  converted: { label: "Now a partner", icon: CircleCheck, tone: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  declined: { label: "Declined", icon: Ban, tone: "bg-gray-100 text-gray-600 ring-gray-200" },
};

export default function Page() {
  return (
    <Suspense fallback={null}>
      <Requests />
    </Suspense>
  );
}

// the two kinds of request, as the header's tabs
function Requests() {
  const params = useSearchParams();
  const { user } = useAuth();
  const can = (k) => user?.role === "admin" || (user?.permissions || []).includes(k);
  const canApp = can("requests_view");
  const [kind, setKindRaw] = useState(params.get("kind") === "join" || !canApp ? "join" : "app");
  const [counts, setCounts] = useState({ app: 0, join: 0 });
  const [toast, say] = useToast();
  const setKind = (k) => {
    setKindRaw(k);
    const u = new URL(window.location.href);
    u.searchParams.set("kind", k);
    window.history.replaceState(window.history.state, "", u);
  };
  const setCount = useCallback((k, n) => setCounts((c) => (c[k] === n ? c : { ...c, [k]: n })), []);

  return (
    <>
      <PageHeader
        above={
          <Link href="/panel/users" className="inline-flex items-center gap-1 h-7 text-[13px] font-medium text-white/60 hover:text-white">
            <ArrowLeft className="size-3.5" /> Partners
          </Link>
        }
        icon={Inbox}
        title="Requests"
        subtitle="What partners ask for in the app, and visitors who asked to become a partner."
        tabs={[
          ...(canApp ? [{ k: "app", label: "From partners", icon: MessageSquareText, count: counts.app }] : []),
          { k: "join", label: "Become a partner", icon: UserPlus, count: counts.join },
        ]}
        active={kind}
        onTab={setKind}
      />
      <div className="max-w-4xl">
        {kind === "app" && canApp ? (
          <AppRequests say={say} canEdit={can("requests_edit")} onCount={(n) => setCount("app", n)} />
        ) : (
          <PartnershipRequests say={say} canEdit={can("partners_edit")} onCount={(n) => setCount("join", n)} />
        )}
      </div>
      {/* the other tab's count, so both show from the start */}
      {canApp && kind === "join" && <CountOnly url="/admin/requests?status=pending&limit=1" pick={totalOf} onCount={(n) => setCount("app", n)} />}
      {kind === "app" && <CountOnly url="/admin/partnership-requests?status=new" pick={lengthOf} onCount={(n) => setCount("join", n)} />}
      {toast}
    </>
  );
}

const totalOf = (d) => d?.total || 0;
const lengthOf = (d) => (Array.isArray(d) ? d.length : 0);

function CountOnly({ url, pick, onCount }) {
  useEffect(() => {
    let off = false;
    apiFetch(url).then((d) => !off && onCount(pick(d))).catch(() => {});
    return () => {
      off = true;
    };
  }, [url, pick, onCount]);
  return null;
}

// ---- from partners (in the app) ---------------------------------------------------

const APP_STATUS = {
  pending: { label: "Waiting", icon: Hourglass, tone: "bg-amber-50 text-amber-800 ring-amber-200" },
  in_progress: { label: "Working on it", icon: Loader, tone: "bg-sky-50 text-sky-800 ring-sky-200" },
  fulfilled: { label: "Done", icon: CircleCheck, tone: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  rejected: { label: "Turned down", icon: Ban, tone: "bg-gray-100 text-gray-600 ring-gray-200" },
};
const PER_PAGE = 30;

function AppRequests({ say, canEdit, onCount }) {
  const [status, setStatus] = useState("pending");
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let off = false;
    const p = new URLSearchParams({ page: String(page), limit: String(PER_PAGE) });
    if (status) p.set("status", status);
    apiFetch(`/admin/requests?${p}`)
      .then((d) => {
        if (off) return;
        setData({ ...d, key: `${status}:${page}` });
        if (status === "pending") onCount(d.total || 0);
      })
      .catch((e) => !off && setFailed(e.message || "Could not load the requests"));
    return () => {
      off = true;
    };
  }, [status, page, reload, onCount]);

  const update = async (r, body, msg) => {
    try {
      await apiFetch(`/admin/requests/${r.id}/status`, { method: "PUT", body: JSON.stringify({ status: body.status ?? r.status, admin_notes: body.admin_notes ?? r.admin_notes ?? null }) });
      say(msg);
      setReload((n) => n + 1);
      return true;
    } catch (e) {
      say(e.message || "Could not save it", true);
      return false;
    }
  };

  const rows = data?.requests || [];
  const pages = Math.max(1, Math.ceil((data?.total || 0) / PER_PAGE));
  const stale = data && data.key !== `${status}:${page}`;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Segmented value={status} onChange={(v) => { setStatus(v); setPage(1); }}
          options={[["pending", "Waiting"], ["in_progress", "Working on it"], ["fulfilled", "Done"], ["rejected", "Turned down"], ["", "All"]]} />
        {data && <span className="text-[13px] text-gray-500 tabular-nums">{data.total} request{data.total === 1 ? "" : "s"}</span>}
      </div>
      {failed ? (
        <div className={cardCls}><Empty icon={Inbox} title="Couldn't load the requests">{failed}</Empty></div>
      ) : !data ? (
        <div className="space-y-3 animate-pulse">{[0, 1].map((i) => <div key={i} className={`${cardCls} h-32`} />)}</div>
      ) : rows.length === 0 ? (
        <div className={cardCls}><Empty icon={Inbox} title={status ? `Nothing ${APP_STATUS[status].label.toLowerCase()}` : "No requests yet"}>Partners send these from the app&apos;s Requests screen.</Empty></div>
      ) : (
        <div className={`space-y-3 ${stale ? "opacity-60" : ""}`}>
          {rows.map((r) => <AppRequestCard key={r.id} r={r} canEdit={canEdit} update={update} />)}
        </div>
      )}
      {pages > 1 && (
        <div className="mt-4 flex items-center justify-between text-[13px] text-gray-600">
          <span className="tabular-nums">Page {page} of {pages}</span>
          <div className="flex gap-2">
            <Btn size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Btn>
            <Btn size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</Btn>
          </div>
        </div>
      )}
    </>
  );
}

function AppRequestCard({ r, canEdit, update }) {
  const [note, setNote] = useState(r.admin_notes || "");
  const [busy, setBusy] = useState(false);
  const s = APP_STATUS[r.status] || APP_STATUS.pending;
  const who = r.user_name || "A partner";
  const move = async (status, msg) => {
    setBusy(true);
    await update(r, { status }, msg);
    setBusy(false);
  };
  const saveNote = async () => {
    setBusy(true);
    await update(r, { admin_notes: note.trim() || null }, "Note saved.");
    setBusy(false);
  };
  return (
    <section className={`${cardCls} p-5`}>
      <div className="flex flex-wrap items-center gap-2">
        {r.user_id ? (
          <Link href={`/panel/users/${r.user_id}`} className="text-[16px] font-semibold text-gray-900 hover:text-indigo-700">{nice(who)}</Link>
        ) : (
          <span className="text-[16px] font-semibold text-gray-900">{nice(who)}</span>
        )}
        <span className={`inline-flex items-center gap-1 h-6 px-2 rounded-full ring-1 ring-inset text-[12px] font-medium ${s.tone}`}><s.icon className="size-3" /> {s.label}</span>
        <span className="ml-auto text-[12px] text-gray-500" title={fmtWhen(r.created_at)}>Asked {ago(r.created_at)}</span>
      </div>
      <p className="mt-2 text-[15px] text-gray-800 whitespace-pre-wrap">{r.description}</p>
      {canEdit ? (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {r.status === "pending" && <Btn variant="primary" icon={Loader} busy={busy} onClick={() => move("in_progress", "Marked as being worked on.")}>Start on it</Btn>}
            {(r.status === "pending" || r.status === "in_progress") && (
              <>
                <Btn icon={Check} busy={busy} onClick={() => move("fulfilled", `Done: ${nice(who)} sees it as done in the app.`)}>Done</Btn>
                <Btn variant="ghost" icon={Ban} busy={busy} onClick={() => move("rejected", "Turned down.")}>Turn down</Btn>
              </>
            )}
            {(r.status === "fulfilled" || r.status === "rejected") && <Btn variant="ghost" icon={RotateCcw} busy={busy} onClick={() => move("in_progress", "Reopened.")}>Reopen</Btn>}
          </div>
          <div className="mt-3 flex items-center gap-2">
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="A note, e.g. images added on 12 Dec"
              onKeyDown={(e) => e.key === "Enter" && note !== (r.admin_notes || "") && saveNote()} className={`${inputCls} text-[13px]`} />
            {note !== (r.admin_notes || "") && <Btn variant="primary" busy={busy} onClick={saveNote}>Save note</Btn>}
          </div>
        </>
      ) : (
        r.admin_notes && <p className="mt-3 text-[13px] text-gray-600">Note: {r.admin_notes}</p>
      )}
    </section>
  );
}

// ---- become a partner (visitors) ---------------------------------------------------

function PartnershipRequests({ say, canEdit, onCount }) {
  const [tab, setTab] = useState("");
  const [all, setAll] = useState(null);
  const [failed, setFailed] = useState("");

  // every request once; the filter is here so its counts are right
  const load = useCallback(
    () =>
      apiFetch("/admin/partnership-requests")
        .then((d) => {
          const list = Array.isArray(d) ? d : [];
          setAll(list);
          onCount(list.filter((r) => r.status === "new").length);
        })
        .catch((e) => setFailed(e.message || "Could not load the requests")),
    [onCount],
  );
  useEffect(() => {
    load();
  }, [load]);

  const update = async (r, body, msg) => {
    try {
      await apiFetch(`/admin/partnership-requests/${r.id}`, { method: "PATCH", body: JSON.stringify(body) });
      say(msg);
      load();
      return true;
    } catch (e) {
      say(e.message || "Could not save it", true);
      return false;
    }
  };

  const rows = (all || []).filter((r) => !tab || r.status === tab);
  const count = (k) => (all || []).filter((r) => r.status === k).length;

  return (
    <>
      <div className="mb-4">
        <Segmented value={tab} onChange={setTab}
          options={[["", "All", all?.length], ...Object.entries(STATUS).map(([k, s]) => [k, s.label, count(k)])]} />
      </div>
      {failed ? (
        <div className={cardCls}><Empty icon={Inbox} title="Couldn't load the requests">{failed}</Empty></div>
      ) : !all ? (
        <div className="space-y-3 animate-pulse">{[0, 1].map((i) => <div key={i} className={`${cardCls} h-36`} />)}</div>
      ) : rows.length === 0 ? (
        <div className={cardCls}>
          <Empty icon={Inbox} title={tab ? `Nothing marked ${STATUS[tab].label.toLowerCase()}` : "No requests yet"}>
            {tab ? null : "When a visitor taps “Become a partner” in the app or on the website, it shows here."}
          </Empty>
        </div>
      ) : (
        <div className="space-y-3">
          {rows.map((r) => <RequestCard key={r.id} r={r} canEdit={canEdit} update={update} />)}
        </div>
      )}
    </>
  );
}

const nice = (s) => (!s || s !== s.toUpperCase() ? s : s.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase()));

function RequestCard({ r, canEdit, update }) {
  const [note, setNote] = useState(r.staff_note || "");
  const [busy, setBusy] = useState(false);
  const s = STATUS[r.status] || STATUS.new;
  const name = r.firm_name || r.contact_name || r.visitor_name || "No name";

  const move = async (status, msg) => {
    setBusy(true);
    await update(r, { status }, msg);
    setBusy(false);
  };
  const saveNote = async () => {
    setBusy(true);
    await update(r, { staff_note: note }, "Note saved.");
    setBusy(false);
  };

  return (
    <section className={`${cardCls} p-5`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[16px] font-semibold text-gray-900">{name}</h3>
            <span className={`inline-flex items-center gap-1 h-6 px-2 rounded-full ring-1 ring-inset text-[12px] font-medium ${s.tone}`}><s.icon className="size-3" /> {s.label}</span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-[14px] text-gray-700">
            {(r.contact_name || r.visitor_name) && r.firm_name && <span>{r.contact_name || r.visitor_name}</span>}
            {r.phone && <a href={`tel:${r.phone}`} className="inline-flex items-center gap-1 text-indigo-700 font-medium hover:underline tabular-nums"><Phone className="size-3.5" /> {r.phone}</a>}
            {r.city && <span className="inline-flex items-center gap-1 text-gray-600"><MapPin className="size-3.5" /> {r.city}</span>}
            {r.visitor_email && <span className="inline-flex items-center gap-1 text-gray-600"><Mail className="size-3.5" /> {r.visitor_email}</span>}
          </div>
          <p className="mt-1 text-[12px] text-gray-500">
            <span title={fmtWhen(r.created_at)}>Asked {ago(r.created_at)}</span>
            {r.handled_by_name && <> · last moved by {r.handled_by_name}, {ago(r.updated_at)}</>}
          </p>
        </div>
      </div>

      {r.message && <blockquote className="mt-3 rounded-lg bg-gray-50 ring-1 ring-inset ring-gray-100 px-3 py-2 text-[14px] text-gray-800 whitespace-pre-wrap">{r.message}</blockquote>}

      {canEdit && (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {r.status === "new" && <Btn variant="primary" icon={PhoneCall} busy={busy} onClick={() => move("contacted", `${name}: marked contacted.`)}>Mark contacted</Btn>}
            {(r.status === "new" || r.status === "contacted") && (
              <>
                <Link href="/panel/users" className="h-10 inline-flex items-center gap-2 px-4 rounded-lg border border-gray-300 bg-white text-[14px] font-medium text-gray-800 hover:bg-gray-50" title="Make their account with Add partner on the Partners page">
                  <UserPlus className="size-4" /> Make their partner account
                </Link>
                <Btn icon={Check} busy={busy} onClick={() => move("converted", `${name} is now a partner.`)}>They&apos;re a partner now</Btn>
                <Btn variant="ghost" icon={Ban} busy={busy} onClick={() => move("declined", `${name}: declined.`)}>Decline</Btn>
              </>
            )}
            {(r.status === "converted" || r.status === "declined") && (
              <Btn variant="ghost" icon={RotateCcw} busy={busy} onClick={() => move("contacted", `${name}: back to contacted.`)}>Reopen</Btn>
            )}
          </div>
          <div className="mt-3 flex items-center gap-2">
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="A note for staff, e.g. call back Monday"
              onKeyDown={(e) => e.key === "Enter" && note !== (r.staff_note || "") && saveNote()}
              className={`${inputCls} text-[13px]`} />
            {note !== (r.staff_note || "") && <Btn variant="primary" busy={busy} onClick={saveNote}>Save note</Btn>}
          </div>
        </>
      )}
      {!canEdit && r.staff_note && <p className="mt-3 text-[13px] text-gray-600">Note: {r.staff_note}</p>}
    </section>
  );
}
