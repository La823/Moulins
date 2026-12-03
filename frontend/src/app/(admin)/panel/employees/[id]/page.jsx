"use client";

// An employee's page. The navy band names them (phone, role, last login) with
// a ⋯ menu for making them an admin (or back) and deleting them (type
// "delete"), and three tabs:
//   Overview     — contact, app login (password shown on request, changed),
//                  partners assigned to them, meetings & requests
//   Permissions  — what they can see and do, by area (PermissionsEditor)
//   Activity     — the higher-signal things they did (deletes, credential,
//                  permission, product and partner changes)
// Admins can do everything, so they have no Permissions tab; the dispatch team
// logs in to the MPPL Team app only. ?tab= keeps the tab in the address.
// Backend: /admin/employees/{id} (+ /password, /email, /role, /permissions,
// /audit-log).

import { Suspense, useEffect, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft, BriefcaseBusiness, Check, Eye, EyeOff, History, KeyRound, MoreHorizontal, Pencil, Phone, ShieldCheck, ShieldMinus, SlidersHorizontal,
  Trash2, TriangleAlert, Truck, UserRound,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useBreadcrumbTitle } from "@/components/admin/Breadcrumbs";
import PageHeader, { bandGhostBtn, bandIconBtn } from "@/components/admin/ui/PageHeader";
import { Btn, Empty, Popover, cardCls, inputCls, useToast } from "@/components/admin/ui/kit";
import { ConfirmDialog } from "@/components/admin/products/ui";
import PermissionsEditor from "@/components/admin/employees/PermissionsEditor";
import UserMeetingsRequests from "@/components/admin/UserMeetingsRequests";
import AssignmentPanel from "@/components/admin/AssignmentPanel";
import PasswordRules, { isPasswordValid } from "@/components/admin/PasswordRules";
import { ago, fmtDateLong, fmtWhen } from "@/lib/format";

const nice = (s) => (!s || s !== s.toUpperCase() ? s : s.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase()));

export default function Page() {
  return (
    <Suspense fallback={null}>
      <Employee />
    </Suspense>
  );
}

function Employee() {
  const { id } = useParams();
  const router = useRouter();
  const params = useSearchParams();
  const [emp, setEmp] = useState(null);
  const [missing, setMissing] = useState(false);
  const [log, setLog] = useState(null);
  const [tab, setTabRaw] = useState(params.get("tab") || "overview");
  const [ask, setAsk] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [toast, say] = useToast();
  useBreadcrumbTitle(emp ? nice(emp.username) || emp.phone_number : null);

  useEffect(() => {
    apiFetch(`/admin/employees/${id}`).then(setEmp).catch(() => setMissing(true));
    apiFetch(`/admin/employees/${id}/audit-log`).then((d) => setLog(d.entries || [])).catch(() => setLog([]));
  }, [id]);

  const setTab = (k) => {
    setTabRaw(k);
    const u = new URL(window.location.href);
    if (k === "overview") u.searchParams.delete("tab");
    else u.searchParams.set("tab", k);
    window.history.replaceState(window.history.state, "", u);
  };

  if (missing)
    return (
      <div className={cardCls}>
        <Empty icon={UserRound} title="Employee not found"><Link href="/panel/employees" className="text-indigo-700 font-medium">Back to employees</Link></Empty>
      </div>
    );
  if (!emp)
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-40 rounded-2xl bg-navy-900/80" />
        <div className={`${cardCls} h-64`} />
      </div>
    );

  const isAdmin = emp.role === "admin";
  const dispatch = emp.staff_group === "dispatch";
  const name = nice(emp.username) || emp.phone_number;
  const perms = emp.permissions || [];
  const TABS = [
    { k: "overview", label: "Overview", icon: UserRound },
    ...(!isAdmin && !dispatch ? [{ k: "permissions", label: "Permissions", icon: SlidersHorizontal, count: perms.length }] : []),
    { k: "activity", label: "Activity", icon: History },
  ];
  const active = TABS.some((t) => t.k === tab) ? tab : "overview";

  const changeRole = (role) =>
    setAsk({
      title: role === "admin" ? `Make ${name} an admin?` : `Make ${name} an employee again?`,
      body: role === "admin"
        ? "Admins can see and do everything in the panel, whatever their permissions. They need to log in again for it to take effect."
        : "They go back to only what their permissions allow. They need to log in again for it to take effect.",
      confirm: role === "admin" ? "Make admin" : "Make employee",
      run: async () => {
        try {
          await apiFetch(`/admin/employees/${id}/role`, { method: "PUT", body: JSON.stringify({ role }) });
          setEmp((e) => ({ ...e, role }));
          say(role === "admin" ? `${name} is now an admin.` : `${name} is an employee again.`);
        } catch (e) {
          say(e.message || "Could not change it", true);
        }
      },
    });

  return (
    <>
      <PageHeader
        above={
          <Link href="/panel/employees" className="inline-flex items-center gap-1 h-7 text-[13px] font-medium text-white/60 hover:text-white">
            <ArrowLeft className="size-3.5" /> Employees
          </Link>
        }
        icon={dispatch ? Truck : isAdmin ? ShieldCheck : BriefcaseBusiness}
        title={name}
        subtitle={
          <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="inline-flex items-center gap-1 tabular-nums"><Phone className="size-3.5" /> {emp.phone_number}</span>
            <span>{dispatch ? "Dispatch team" : isAdmin ? "Admin" : emp.staff_role ? emp.staff_role.name : "Employee"}</span>
            <span>{emp.last_login_at ? `last logged in ${ago(emp.last_login_at)}` : "never logged in"}</span>
          </span>
        }
        actions={
          <>
            <a href={`tel:${emp.phone_number}`} className={bandGhostBtn(false)}><Phone className="size-4" /> Call</a>
            {!dispatch && (
              <Popover align="right" width="w-64" button={({ toggle }) => (
                <button type="button" onClick={toggle} aria-label="More" className={bandIconBtn(false)}><MoreHorizontal className="size-[18px]" /></button>
              )}>
                {({ close }) => (
                  <div className="-m-1.5 text-[14px]">
                    <button type="button" onClick={() => { close(); changeRole(isAdmin ? "employee" : "admin"); }}
                      className="w-full flex items-center gap-2 px-2.5 py-2 rounded-md hover:bg-gray-50 text-gray-800">
                      {isAdmin ? <ShieldMinus className="size-4 text-gray-400" /> : <ShieldCheck className="size-4 text-gray-400" />}
                      {isAdmin ? "Make an employee again" : "Make an admin…"}
                    </button>
                    {!isAdmin && (
                      <button type="button" onClick={() => { close(); setDeleting(true); }}
                        className="w-full flex items-center gap-2 px-2.5 py-2 rounded-md text-red-600 hover:bg-red-50">
                        <Trash2 className="size-4" /> Delete this employee…
                      </button>
                    )}
                    <p className="px-2.5 pt-1 pb-1.5 text-[11px] text-gray-400 font-mono break-all">ID {emp.id}</p>
                  </div>
                )}
              </Popover>
            )}
          </>
        }
        tabs={TABS}
        active={active}
        onTab={setTab}
      />

      {active === "overview" && <Overview emp={emp} setEmp={setEmp} say={say} isAdmin={isAdmin} dispatch={dispatch} perms={perms} setTab={setTab} />}
      {active === "permissions" && (
        <PermissionsEditor key={perms.join(",")} employeeId={emp.id} employeeName={name} saved={perms} role={emp.staff_role || null} say={say}
          onSaved={(list) => setEmp((e) => ({ ...e, permissions: list }))} onRole={(r) => setEmp((e) => ({ ...e, staff_role: r }))} />
      )}
      {active === "activity" && <Activity log={log} />}

      {deleting && <DeleteEmployee emp={emp} name={name} onClose={() => setDeleting(false)} onDeleted={() => router.push("/panel/employees")} />}
      <ConfirmDialog ask={ask} onClose={() => setAsk(null)} />
      {toast}
    </>
  );
}

// ---- overview -------------------------------------------------------------------

function Overview({ emp, setEmp, say, isAdmin, dispatch, perms, setTab }) {
  return (
    <div className="grid gap-5 lg:grid-cols-3 items-start">
      <div className="lg:col-span-2 space-y-5">
        <section className={cardCls}>
          <h3 className="px-5 pt-4 pb-1 text-[15px] font-semibold text-gray-900">Details</h3>
          <div className="divide-y divide-gray-100 px-5 pb-2">
            <Row label="Phone"><span className="text-[14px] font-mono tabular-nums text-gray-900">{emp.phone_number}</span></Row>
            <EmailRow emp={emp} setEmp={setEmp} say={say} />
            <Row label="Role">
              <span className="text-[14px] text-gray-900">{dispatch ? "Dispatch team: logs in to the MPPL Team app" : isAdmin ? "Admin: can see and do everything" : "Employee: what their permissions allow"}</span>
            </Row>
            <Row label="Joined"><span className="text-[14px] text-gray-900">{fmtDateLong(emp.created_at.slice(0, 10))}</span></Row>
            <Row label="Last logged in"><span className="text-[14px] text-gray-900">{emp.last_login_at ? fmtWhen(emp.last_login_at) : "Never"}</span></Row>
          </div>
        </section>

        {!isAdmin && !dispatch && (
          <button type="button" onClick={() => setTab("permissions")} className={`${cardCls} w-full p-5 flex items-center gap-4 text-left hover:border-gray-300 hover:shadow-md transition`}>
            <span className="size-10 rounded-xl bg-navy-900 text-gold-300 flex items-center justify-center"><SlidersHorizontal className="size-5" /></span>
            <span className="flex-1">
              <span className="block text-[15px] font-semibold text-gray-900">Permissions</span>
              <span className="block text-[13px] text-gray-600">
                {emp.staff_role ? <><b className="font-medium text-gray-900">{emp.staff_role.name}</b> role{perms.length ? ` + ${perms.length} of their own` : ""}. </> : perms.length ? `${perms.length} on. ` : "No role or permissions yet. "}
                See and change what they can open and do.
              </span>
            </span>
            <Pencil className="size-4 text-gray-400" />
          </button>
        )}
        {dispatch && (
          <section className={`${cardCls} p-5 text-[14px] text-gray-700`}>
            The dispatch team logs in to the MPPL Team app to pack orders and add freight bills. Attendance and leave work as for everyone:
            link them to their scanner employee in Attendance.
          </section>
        )}

        {!isAdmin && !dispatch && <div className="[&>.mt-5]:mt-0"><AssignmentPanel mode="employee" userId={emp.id} /></div>}
        <div className={`${cardCls} p-5`}><UserMeetingsRequests userId={emp.id} /></div>
      </div>

      <Login emp={emp} setEmp={setEmp} say={say} />
    </div>
  );
}

function Row({ label, hint, children }) {
  return (
    <div className="py-3 grid sm:grid-cols-[9rem_minmax(0,1fr)] gap-x-4 gap-y-1 items-start">
      <div className="text-[13px] font-medium text-gray-500 pt-0.5">{label}</div>
      <div>
        {children}
        {hint && <p className="text-[12px] text-gray-500 mt-1">{hint}</p>}
      </div>
    </div>
  );
}

function EmailRow({ emp, setEmp, say }) {
  const [editing, setEditing] = useState(false);
  const [v, setV] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await apiFetch(`/admin/employees/${emp.id}/email`, { method: "PUT", body: JSON.stringify({ email: v.trim() }) });
      setEmp((e) => ({ ...e, email: v.trim() || null }));
      setEditing(false);
      say("Email saved.");
    } catch (e) {
      say(e.message || "Could not save it", true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Row label="Email">
      {editing ? (
        <div className="space-y-2">
          <input value={v} onChange={(e) => setV(e.target.value)} type="email" autoFocus className={inputCls}
            onKeyDown={(e) => { if (e.key === "Enter") save(); if (e.key === "Escape") setEditing(false); }} />
          <div className="flex gap-2">
            <Btn size="sm" variant="primary" icon={Check} busy={busy} onClick={save}>Save</Btn>
            <Btn size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Btn>
          </div>
        </div>
      ) : (
        <div className="group flex items-center justify-between gap-3">
          <span className={`text-[14px] ${emp.email ? "text-gray-900" : "text-gray-400"}`}>{emp.email || "Not set"}</span>
          <button type="button" onClick={() => { setV(emp.email || ""); setEditing(true); }} aria-label="Change email"
            className="p-1.5 -m-1 rounded-lg text-gray-400 hover:text-gray-900 hover:bg-gray-100 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100">
            <Pencil className="size-4" />
          </button>
        </div>
      )}
    </Row>
  );
}

function Login({ emp, setEmp, say }) {
  const [show, setShow] = useState(false);
  const [editing, setEditing] = useState(false);
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await apiFetch(`/admin/employees/${emp.id}/password`, { method: "PUT", body: JSON.stringify({ password: pw }) });
      setEmp((e) => ({ ...e, plain_password: pw }));
      setEditing(false);
      setPw("");
      say("Password changed.");
    } catch (e) {
      say(e.message || "Could not change it", true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className={`${cardCls} p-5`}>
      <h3 className="text-[15px] font-semibold text-gray-900 flex items-center gap-2"><KeyRound className="size-4 text-gray-400" /> Login</h3>
      <dl className="mt-3 space-y-3">
        <div>
          <dt className="text-[12px] font-medium text-gray-500">Phone</dt>
          <dd className="text-[15px] font-mono tabular-nums text-gray-900">{emp.phone_number}</dd>
        </div>
        <div>
          <dt className="text-[12px] font-medium text-gray-500">Password</dt>
          {editing ? (
            <dd className="mt-1 space-y-2">
              <input value={pw} onChange={(e) => setPw(e.target.value)} autoFocus placeholder="New password" className={`${inputCls} font-mono`} />
              <PasswordRules password={pw} />
              <div className="flex gap-2">
                <Btn size="sm" variant="primary" busy={busy} disabled={!isPasswordValid(pw)} onClick={save}>Save</Btn>
                <Btn size="sm" variant="ghost" onClick={() => { setEditing(false); setPw(""); }}>Cancel</Btn>
              </div>
            </dd>
          ) : (
            <dd className="flex items-center justify-between gap-2">
              <span className="text-[15px] font-mono text-gray-900">{show ? emp.plain_password || "Not available" : "••••••••••"}</span>
              <span className="flex gap-0.5">
                <button type="button" onClick={() => setShow(!show)} aria-label={show ? "Hide password" : "Show password"} className="p-1.5 rounded-lg text-gray-400 hover:text-gray-900 hover:bg-gray-100">
                  {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
                <button type="button" onClick={() => setEditing(true)} aria-label="Change password" className="p-1.5 rounded-lg text-gray-400 hover:text-gray-900 hover:bg-gray-100">
                  <Pencil className="size-4" />
                </button>
              </span>
            </dd>
          )}
        </div>
      </dl>
    </section>
  );
}

// ---- activity -------------------------------------------------------------------

function Activity({ log }) {
  return (
    <section className={`${cardCls} max-w-3xl overflow-hidden`}>
      <header className="px-5 pt-4 pb-2">
        <h3 className="text-[15px] font-semibold text-gray-900">What they did lately</h3>
        <p className="text-[13px] text-gray-500">Deletes, logins and permissions changed, and product and partner edits. Not every click.</p>
      </header>
      {log == null ? (
        <div className="mx-5 mb-5 h-24 rounded-lg bg-gray-50 animate-pulse" />
      ) : log.length === 0 ? (
        <Empty icon={History} title="Nothing recorded yet" />
      ) : (
        <ol className="divide-y divide-gray-100 border-t border-gray-100">
          {log.map((e) => (
            <li key={e.id} className="px-5 py-2.5 flex items-start justify-between gap-4">
              <span className="text-[14px] text-gray-800">{e.description}</span>
              <span className="text-[12px] text-gray-500 whitespace-nowrap" title={fmtWhen(e.created_at)}>{ago(e.created_at)}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

// ---- delete ---------------------------------------------------------------------

// asks for the word "delete" typed out, so it can't happen by a stray click
function DeleteEmployee({ emp, name, onClose, onDeleted }) {
  const [word, setWord] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const ok = word.trim().toLowerCase() === "delete";
  const go = async () => {
    if (!ok) return;
    setBusy(true);
    setErr("");
    try {
      await apiFetch(`/admin/employees/${emp.id}`, { method: "DELETE" });
      onDeleted();
    } catch (e) {
      setErr(e.message || "Could not delete the employee");
      setBusy(false);
    }
  };
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-navy-950/50" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl p-5">
        <div className="flex items-start gap-3">
          <span className="size-10 shrink-0 rounded-full bg-red-50 text-red-600 flex items-center justify-center"><TriangleAlert className="size-5" /></span>
          <div className="min-w-0">
            <h3 className="text-[17px] font-semibold text-gray-900">Delete {name}?</h3>
            <p className="text-[14px] text-gray-600 mt-1">Their login and everything linked to it are deleted for good. They can&apos;t log in again, and this can&apos;t be undone.</p>
          </div>
        </div>
        <label className="block mt-4">
          <span className="block text-[13px] text-gray-700 mb-1.5">Type <span className="font-mono font-semibold text-red-600">delete</span> to confirm</span>
          <input value={word} onChange={(e) => setWord(e.target.value)} autoFocus autoComplete="off" spellCheck={false} placeholder="delete"
            onKeyDown={(e) => { if (e.key === "Enter") go(); if (e.key === "Escape" && !busy) onClose(); }}
            className={`${inputCls} font-mono ${ok ? "!border-red-400" : ""}`} />
        </label>
        {err && <p className="mt-2 text-[13px] text-red-600">{err}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <Btn onClick={onClose} disabled={busy}>Keep them</Btn>
          <button type="button" onClick={go} disabled={!ok || busy}
            className="h-10 inline-flex items-center gap-2 px-4 rounded-lg text-[14px] font-semibold bg-red-600 text-white hover:bg-red-700 disabled:opacity-40 disabled:cursor-not-allowed">
            <Trash2 className="size-4" /> {busy ? "Deleting…" : "Delete employee"}
          </button>
        </div>
      </div>
    </div>
  );
}
