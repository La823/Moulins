"use client";

// Employees: the staff who log in to the panel and the MPPL Team app (the
// dispatch team has its own list). Tabs by what's worth acting on — never
// logged in, no role yet — with search, and a row per person showing their
// role and how much they can do; a row opens their page, the access cell
// opens straight on its Permissions tab. Roles, Attendance and the dispatch
// team open from the header; admins add employees in a drawer (creating a
// staff login stays admin-only on the server).
// Backend: GET /admin/employees, GET /admin/employees/{id}/permissions
// (their own permissions and their staff role), POST /admin/createuser.

import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { BriefcaseBusiness, CalendarCheck, Clock, KeyRound, Plus, ShieldOff, Truck, UserRound, UsersRound, X } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import PageHeader, { bandBtn, bandGhostBtn } from "@/components/admin/ui/PageHeader";
import { Btn, Empty, Field, SearchBox, cardCls, inputCls, thCls, useToast } from "@/components/admin/ui/kit";
import PasswordRules, { isPasswordValid } from "@/components/admin/PasswordRules";
import { ago, fmtDate } from "@/lib/format";

// everything they can do: their own permissions and their role's
const access = (e) => new Set([...(e.permissions || []), ...(e.staff_role?.permissions || [])]);

const TABS = {
  "": { label: "All employees", test: () => true },
  in: { label: "Logged in", icon: UserRound, test: (e) => !!e.last_login_at },
  never: { label: "Never logged in", icon: Clock, test: (e) => !e.last_login_at },
  norole: { label: "Without a role", icon: ShieldOff, test: (e) => !e.staff_role },
};

export default function Page() {
  return (
    <Suspense fallback={null}>
      <Employees />
    </Suspense>
  );
}

function Employees() {
  const router = useRouter();
  const params = useSearchParams();
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const can = (k) => isAdmin || (user?.permissions || []).includes(k);
  const [rows, setRows] = useState(null);
  const [failed, setFailed] = useState("");
  const [tab, setTab] = useState(TABS[params.get("tab")] ? params.get("tab") : "");
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const [reload, setReload] = useState(0);
  const [toast, say] = useToast();

  useEffect(() => {
    let off = false;
    apiFetch("/admin/employees")
      .then(async (data) => {
        // the dispatch team has its own list (/panel/dispatch-team)
        const emps = (Array.isArray(data) ? data : []).filter((e) => e.staff_group !== "dispatch");
        const full = await Promise.all(
          emps.map((e) =>
            apiFetch(`/admin/employees/${e.id}/permissions`)
              .then((r) => ({ ...e, permissions: r.permissions || [], staff_role: r.staff_role || null }))
              .catch(() => ({ ...e, permissions: [], staff_role: null })),
          ),
        );
        if (!off) setRows(full);
      })
      .catch((e) => !off && setFailed(e.message || "Could not load the employees"));
    return () => {
      off = true;
    };
  }, [reload]);

  const all = useMemo(() => rows || [], [rows]);
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return all
      .filter(TABS[tab].test)
      .filter((e) => !s || [e.username, e.phone_number, e.email, e.staff_role?.name].some((v) => (v || "").toLowerCase().includes(s)))
      .sort((a, b) => (a.username || "~").localeCompare(b.username || "~"));
  }, [all, tab, q]);

  return (
    <>
      <PageHeader
        icon={BriefcaseBusiness}
        title="Employees"
        subtitle="Staff who log in to the panel and the MPPL Team app. Open someone to change what they can do."
        actions={
          <>
            <button type="button" onClick={() => router.push("/panel/employees/roles")} className={bandGhostBtn(false)} title="What each kind of job can do">
              <KeyRound className="size-4" /> Roles
            </button>
            {can("etime_view") && (
              <button type="button" onClick={() => router.push("/panel/attendance")} className={bandGhostBtn(false)}>
                <CalendarCheck className="size-4" /> Attendance
              </button>
            )}
            <button type="button" onClick={() => router.push("/panel/dispatch-team")} className={bandGhostBtn(false)} title="The packing and dispatch staff, listed apart">
              <Truck className="size-4" /> Dispatch team
            </button>
            {isAdmin && (
              <button type="button" onClick={() => setAdding(true)} className={bandBtn(false)}>
                <Plus className="size-4" /> Add employee
              </button>
            )}
          </>
        }
        tabs={Object.entries(TABS).map(([k, t]) => ({ k, label: t.label, icon: t.icon, count: rows ? all.filter(t.test).length : 0 }))}
        active={tab}
        onTab={setTab}
      />

      <div className={cardCls}>
        <div className="px-4 py-3 border-b border-gray-100 flex flex-wrap items-center gap-2">
          <SearchBox value={q} onChange={setQ} placeholder="Name, phone, email or role" className="flex-1 min-w-64" />
        </div>

        {failed ? (
          <Empty icon={X} title="Couldn't load the employees">{failed}</Empty>
        ) : !rows ? (
          <div className="divide-y divide-gray-100 animate-pulse">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3 px-4 py-3">
                <div className="size-9 rounded-full bg-gray-100" />
                <div className="space-y-1.5"><div className="h-3.5 w-48 rounded bg-gray-100" /><div className="h-3 w-32 rounded bg-gray-100" /></div>
              </div>
            ))}
          </div>
        ) : shown.length === 0 ? (
          <Empty icon={UsersRound} title={q ? "No employee matches" : tab === "norole" ? "Everyone has a role" : "No employees here"}>
            {q ? "Clear the search." : tab === "" && isAdmin ? "Add the first one with Add employee." : null}
          </Empty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[14px]">
              <thead className="bg-gray-50/80 border-b border-gray-200">
                <tr>
                  <th className={`${thCls} text-left`}>Employee</th>
                  <th className={`${thCls} text-left`}>Role</th>
                  <th className={`${thCls} text-left`}>Can do</th>
                  <th className={`${thCls} text-left`}>Last login</th>
                  <th className={`${thCls} text-right`}>Joined</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {shown.map((e) => {
                  const n = access(e).size;
                  const own = (e.permissions || []).filter((p) => !(e.staff_role?.permissions || []).includes(p)).length;
                  return (
                    <tr key={e.id} onClick={() => router.push(`/panel/employees/${e.id}`)} className="cursor-pointer hover:bg-gray-50/70">
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-3">
                          <span className="size-9 shrink-0 rounded-full bg-navy-50 text-navy-800 ring-1 ring-inset ring-navy-100 flex items-center justify-center text-[13px] font-semibold">
                            {(e.username || e.phone_number || "?").charAt(0).toUpperCase()}
                          </span>
                          <div className="min-w-0">
                            <div className="font-medium text-gray-900 truncate">{e.username || "No name"}</div>
                            <div className="text-[12px] text-gray-500 tabular-nums truncate">
                              {e.phone_number}
                              {e.email ? ` · ${e.email}` : ""}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        {e.staff_role ? (
                          <span className="inline-flex items-center gap-1 h-6 px-2 rounded-full bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200 text-[12px] font-medium">
                            <KeyRound className="size-3" /> {e.staff_role.name}
                          </span>
                        ) : (
                          <span className="text-[13px] text-gray-400">No role</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            router.push(`/panel/employees/${e.id}?tab=permissions`);
                          }}
                          className="text-left group"
                          title="Open their permissions"
                        >
                          {n ? (
                            <>
                              <div className="text-[13px] font-medium text-gray-900 group-hover:text-indigo-700 tabular-nums">
                                {n} permission{n === 1 ? "" : "s"}
                              </div>
                              <div className="text-[12px] text-gray-500">
                                {e.staff_role ? (own ? `role + ${own} of their own` : "all from the role") : "all their own"}
                              </div>
                            </>
                          ) : (
                            <span className="text-[13px] text-amber-700 group-hover:text-indigo-700">Nothing yet · set up</span>
                          )}
                        </button>
                      </td>
                      <td className="px-4 py-2.5 text-[13px] whitespace-nowrap">
                        {e.last_login_at ? (
                          <span className="inline-flex items-center gap-1.5 text-gray-800" title={fmtDate(e.last_login_at.slice(0, 10))}>
                            <span className="size-2 rounded-full bg-emerald-500" /> {ago(e.last_login_at)}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-gray-500">
                            <span className="size-2 rounded-full bg-gray-300" /> Never logged in
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right text-[13px] text-gray-600 whitespace-nowrap tabular-nums">{fmtDate(e.created_at.slice(0, 10))}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {rows && shown.length > 0 && (
          <div className="px-4 py-2.5 border-t border-gray-100 text-[13px] text-gray-600 tabular-nums">
            {shown.length} of {all.length} employees
          </div>
        )}
      </div>

      {adding && (
        <AddEmployee
          onClose={() => setAdding(false)}
          onDone={(name) => {
            setAdding(false);
            setReload((n) => n + 1);
            say(`${name} added. Open them to give a role or permissions.`);
          }}
        />
      )}
      {toast}
    </>
  );
}

// ---- add employee -------------------------------------------------------------

const BLANK = { username: "", phone_number: "", password: "" };

function AddEmployee({ onClose, onDone }) {
  const [f, setF] = useState(BLANK);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const ok = f.phone_number.trim() && isPasswordValid(f.password);

  const save = async () => {
    setErr("");
    setBusy(true);
    try {
      await apiFetch("/admin/createuser", {
        method: "POST",
        body: JSON.stringify({
          phone_number: f.phone_number.trim(),
          password: f.password,
          username: f.username.trim() || undefined,
          role: "employee",
        }),
      });
      onDone(f.username.trim() || f.phone_number.trim());
    } catch (e) {
      setErr(e.message || "Could not add the employee");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-navy-950/30" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <aside className="w-full max-w-md h-full bg-paper shadow-2xl flex flex-col">
        <header className="px-5 py-4 bg-white border-b border-stone-200 flex items-center justify-between">
          <div>
            <h3 className="text-[17px] font-semibold text-gray-900">Add an employee</h3>
            <p className="text-[13px] text-gray-500">They log in with this phone number and password. They can do nothing until you give them a role or permissions.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg text-gray-400 hover:text-gray-800 hover:bg-gray-100"><X className="size-5" /></button>
        </header>
        <div className="flex-1 overflow-y-auto p-5">
          <Field label="Name"><input value={f.username} onChange={set("username")} autoFocus placeholder="Their name" className={inputCls} /></Field>
          <Field label="Phone number"><input value={f.phone_number} onChange={set("phone_number")} inputMode="tel" placeholder="+919876543210" className={`${inputCls} tabular-nums`} /></Field>
          <Field label="Password">
            <input type="password" value={f.password} onChange={set("password")} placeholder="Set a password" className={`${inputCls} font-mono`} />
            <PasswordRules password={f.password} />
          </Field>
          {err && <p className="text-[14px] text-red-600">{err}</p>}
        </div>
        <footer className="px-5 py-3 bg-white border-t border-stone-200 flex justify-end gap-2">
          <Btn onClick={onClose} disabled={busy}>Cancel</Btn>
          <Btn variant="primary" onClick={save} disabled={!ok || busy}>{busy ? "Adding…" : "Add employee"}</Btn>
        </footer>
      </aside>
    </div>
  );
}
