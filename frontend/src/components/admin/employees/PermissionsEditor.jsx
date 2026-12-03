"use client";

// An employee's permissions as a grid: a section per area of work, a row per
// thing (Orders, Cheques…) and aligned checkbox columns See · Change · Delete
// · Also (the special action, like Sync or Approve).
//  - Their role (Sales, Accounts…) is picked on top. What it gives shows as
//    locked ticks marked with the role's name; their own extras are the
//    normal checkboxes. What they can do = role + extras.
//  - A plain summary of what they can do; click a name to jump to its row.
//  - Ticking Change, Delete or Also ticks See; unticking See clears the row.
//  - Search, "only what they have", copy someone's extras, quick sets.
//  - Nothing is saved until Save (the role saves at once); Undo puts it back.
// Backend: GET /admin/permissions, /admin/staff-roles,
// PUT /admin/employees/{id}/permissions and /staff-role.

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Check, ChevronDown, Copy, Lock, RotateCcw, Save, Search, Settings2, ShieldBan, Eye, UsersRound, X } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { Btn, Popover, cardCls } from "@/components/admin/ui/kit";
import { sectionsFor } from "./permissionAreas";

const COLS = [
  ["view", "See"],
  ["edit", "Change"],
  ["del", "Delete"],
];

export default function PermissionsEditor({ employeeId, employeeName, saved, role, onSaved, onRole, say }) {
  const [all, setAll] = useState(null);
  const [roles, setRoles] = useState(null);
  const [own, setOwn] = useState(() => new Set(saved));
  const [q, setQ] = useState("");
  const [onlyOn, setOnlyOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState("");
  const refs = useRef({});

  useEffect(() => {
    apiFetch("/admin/permissions").then((d) => setAll(d.permissions || [])).catch(() => setAll([]));
    apiFetch("/admin/staff-roles").then((d) => setRoles(d.roles || [])).catch(() => setRoles([]));
  }, []);

  const sections = useMemo(() => (all ? sectionsFor(all) : []), [all]);
  const label = useMemo(() => Object.fromEntries((all || []).map((p) => [p.key, p.label])), [all]);
  const fromRole = useMemo(() => new Set(role?.permissions || []), [role]);
  const savedSet = useMemo(() => new Set(saved), [saved]);
  const has = (k) => own.has(k) || fromRole.has(k);
  const added = [...own].filter((k) => !savedSet.has(k));
  const removed = [...savedSet].filter((k) => !own.has(k));
  const dirty = added.length + removed.length > 0;
  const who = employeeName || "They";

  // tick or untick one of their own; the row stays sensible
  const toggle = (a, k) => {
    const next = new Set(own);
    if (next.has(k)) {
      next.delete(k);
      if (k === a.view) a.keys.forEach((x) => next.delete(x));
    } else {
      next.add(k);
      if (a.view && k !== a.view && !fromRole.has(a.view)) next.add(a.view);
    }
    setOwn(next);
  };

  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const visible = (s, a) => {
    if (onlyOn && !a.keys.some(has)) return false;
    if (!words.length) return true;
    const text = `${s.label} ${a.label} ${a.about || ""} ${a.keys.map((k) => label[k] || k).join(" ")}`.toLowerCase();
    return words.every((w) => text.includes(w));
  };
  const jump = (id) => {
    refs.current[id]?.scrollIntoView({ behavior: "smooth", block: "center" });
    setFlash(id);
    setTimeout(() => setFlash(""), 1400);
  };

  // what they can do, in words
  const summary = useMemo(() => {
    const by = { full: [], change: [], see: [], extra: [] };
    sections.forEach((s) =>
      s.areas.forEach((a) => {
        const x = { id: `${s.key}:${a.label}`, label: a.label };
        const h = (k) => k && (own.has(k) || fromRole.has(k));
        if (h(a.del)) by.full.push(x);
        else if (h(a.edit)) by.change.push(x);
        else if (h(a.view)) by.see.push(x);
        else if ((a.extra || []).some(([k]) => h(k))) by.extra.push(x);
      }),
    );
    return by;
  }, [sections, own, fromRole]);

  const pickRole = async (r) => {
    try {
      const d = await apiFetch(`/admin/employees/${employeeId}/staff-role`, { method: "PUT", body: JSON.stringify({ role_id: r ? r.id : null }) });
      onRole(d.staff_role || null);
      say(r ? `${who} now has the ${r.name} role.` : `${who} has no role now, only their own permissions.`);
    } catch (e) {
      say(e.message || "Could not change the role", true);
    }
  };

  const save = async () => {
    setBusy(true);
    try {
      const list = [...own];
      await apiFetch(`/admin/employees/${employeeId}/permissions`, { method: "PUT", body: JSON.stringify({ permissions: list }) });
      onSaved(list);
      say(`Saved. ${who} gets it within a few minutes.`);
    } catch (e) {
      say(e.message || "Could not save the permissions", true);
    } finally {
      setBusy(false);
    }
  };

  if (!all) return <div className="space-y-4 animate-pulse">{[0, 1, 2].map((i) => <div key={i} className={`${cardCls} h-44`} />)}</div>;
  const anyShown = sections.some((s) => s.areas.some((a) => visible(s, a)));

  return (
    <div className="pb-28 space-y-5">
      {/* role + summary */}
      <section className={`${cardCls} overflow-hidden`}>
        <div className="flex flex-wrap items-center gap-3 px-5 py-4 border-b border-gray-100">
          <span className="size-10 rounded-xl bg-navy-900 text-gold-300 flex items-center justify-center"><UsersRound className="size-5" /></span>
          <div className="flex-1 min-w-0">
            <div className="text-[12px] font-medium text-gray-500">Role</div>
            <div className="text-[16px] font-semibold text-gray-900">{role ? role.name : "No role"}</div>
            <div className="text-[12px] text-gray-500 truncate">{role ? role.description || `${role.permissions.length} permissions` : "Only the permissions ticked for them below"}</div>
          </div>
          <Popover align="right" width="w-72" button={({ toggle }) => <Btn onClick={toggle}>{role ? "Change role" : "Give a role"} <ChevronDown className="size-4" /></Btn>}>
            {({ close }) => (
              <div className="-m-1.5">
                {!roles ? (
                  <div className="h-16 m-2 rounded bg-gray-50 animate-pulse" />
                ) : (
                  <ul className="max-h-72 overflow-y-auto text-[14px]">
                    {roles.map((r) => (
                      <li key={r.id}>
                        <button type="button" onClick={() => { close(); pickRole(r); }} className="w-full flex items-start gap-2 px-2.5 py-2 rounded-md text-left hover:bg-gray-50">
                          <Check className={`size-4 mt-0.5 ${role?.id === r.id ? "text-navy-900" : "text-transparent"}`} />
                          <span className="min-w-0">
                            <span className="block font-medium text-gray-900">{r.name}</span>
                            <span className="block text-[12px] text-gray-500">{r.permissions.length} permissions · {r.members} {r.members === 1 ? "person" : "people"}</span>
                          </span>
                        </button>
                      </li>
                    ))}
                    {roles.length === 0 && <li className="px-2.5 py-2 text-[13px] text-gray-500">No roles yet.</li>}
                    {role && (
                      <li><button type="button" onClick={() => { close(); pickRole(null); }} className="w-full px-2.5 py-2 rounded-md text-left text-red-600 hover:bg-red-50">Take the role away</button></li>
                    )}
                    <li className="border-t border-gray-100 mt-1 pt-1">
                      <Link href="/panel/employees/roles" className="flex items-center gap-2 px-2.5 py-2 rounded-md text-indigo-700 hover:bg-indigo-50"><Settings2 className="size-4" /> Set up roles</Link>
                    </li>
                  </ul>
                )}
              </div>
            )}
          </Popover>
        </div>
        <Summary who={who} by={summary} onJump={jump} />
      </section>

      {/* tools */}
      <div className={`${cardCls} p-3 flex flex-wrap items-center gap-2 lg:sticky lg:top-16 z-10`}>
        <div className="relative flex-1 min-w-56">
          <Search className="size-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find, e.g. cheques or attendance"
            className="h-10 w-full pl-9 pr-8 rounded-lg border border-gray-300 bg-white text-[14px] focus:outline-none focus:ring-4 focus:ring-indigo-100 focus:border-indigo-500" />
          {q && <button type="button" onClick={() => setQ("")} className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-gray-700" aria-label="Clear"><X className="size-3.5" /></button>}
        </div>
        <label className="h-10 inline-flex items-center gap-2 px-3 rounded-lg border border-gray-300 bg-white text-[13px] text-gray-700 cursor-pointer select-none">
          <input type="checkbox" checked={onlyOn} onChange={(e) => setOnlyOn(e.target.checked)} className="size-4 accent-navy-900" /> Only what they have
        </label>
        <CopyFrom employeeId={employeeId} onPick={(list, name) => { setOwn(new Set(list)); say(`Copied ${name}'s own permissions. Check them, then save.`); }} />
        <Popover align="right" width="w-64" button={({ toggle }) => <Btn onClick={toggle}>Quick set <ChevronDown className="size-4" /></Btn>}>
          {({ close }) => (
            <div className="-m-1.5 text-[14px]">
              <button type="button" className="w-full flex items-start gap-2 px-2.5 py-2 rounded-md hover:bg-gray-50 text-left text-gray-800"
                onClick={() => { close(); setOwn(new Set(sections.flatMap((s) => s.areas.map((a) => a.view).filter(Boolean)))); }}>
                <Eye className="size-4 mt-0.5 text-sky-600" /><span>See everything<span className="block text-[12px] text-gray-500">Read-only everywhere</span></span>
              </button>
              <button type="button" className="w-full flex items-start gap-2 px-2.5 py-2 rounded-md hover:bg-red-50 text-left text-red-600"
                onClick={() => { close(); setOwn(new Set()); }}>
                <ShieldBan className="size-4 mt-0.5" /><span>No extras<span className="block text-[12px] text-red-500/80">Only what their role gives</span></span>
              </button>
            </div>
          )}
        </Popover>
      </div>

      {/* the grid */}
      {!anyShown && <div className={`${cardCls} p-10 text-center text-[14px] text-gray-500`}>{onlyOn && !words.length ? `${who} has no permissions yet.` : "No permission matches."}</div>}
      {sections.map((s) => {
        const rows = s.areas.filter((a) => visible(s, a));
        if (!rows.length) return null;
        const hasAlso = s.areas.some((a) => (a.extra || []).length);
        return (
          <section key={s.key} className={`${cardCls} overflow-hidden`}>
            <table className="w-full text-[14px]">
              <thead>
                <tr className="bg-gray-50/70 border-b border-gray-100">
                  <th className="text-left px-5 py-3">
                    <span className="inline-flex items-center gap-2.5 text-[15px] font-semibold text-gray-900"><s.icon className="size-[18px] text-navy-800" /> {s.label}</span>
                  </th>
                  {COLS.map(([, l]) => <th key={l} className="w-20 px-2 py-3 text-center text-[12px] font-semibold uppercase tracking-wide text-gray-500">{l}</th>)}
                  <th className={`px-3 py-3 text-left text-[12px] font-semibold uppercase tracking-wide text-gray-500 ${hasAlso ? "w-44" : "w-4"}`}>{hasAlso ? "Also" : ""}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {rows.map((a) => {
                  const id = `${s.key}:${a.label}`;
                  const changed = a.keys.some((k) => own.has(k) !== savedSet.has(k));
                  const extra = (a.extra || []).filter(([k]) => a.keys.includes(k));
                  return (
                    <tr key={a.label} ref={(el) => (refs.current[id] = el)}
                      className={`transition-colors ${flash === id ? "bg-gold-400/15" : changed ? "bg-amber-50/50" : "hover:bg-gray-50/60"}`}>
                      <td className="px-5 py-2.5 relative">
                        {changed && <span className="absolute left-0 top-2 bottom-2 w-1 rounded-r bg-gold-400" title="Not saved yet" />}
                        <div className="flex items-center gap-3">
                          <a.icon className={`size-4 shrink-0 ${a.keys.some(has) ? "text-navy-800" : "text-gray-300"}`} />
                          <div className="min-w-0">
                            <div className="font-medium text-gray-900">{a.label}</div>
                            {a.about && <div className="text-[12px] text-gray-500">{a.about}</div>}
                          </div>
                        </div>
                      </td>
                      {COLS.map(([f]) => (
                        <td key={f} className="px-2 py-2.5 text-center">
                          {a[f] && a.keys.includes(a[f]) ? (
                            <Box k={a[f]} own={own} role={fromRole} roleName={role?.name} label={label[a[f]]} onClick={() => toggle(a, a[f])} />
                          ) : (
                            <span className="text-gray-300" aria-hidden>—</span>
                          )}
                        </td>
                      ))}
                      <td className="px-3 py-2.5">
                        {extra.map(([k, l]) => (
                          <label key={k} className="inline-flex items-center gap-2 text-[13px] text-gray-700 cursor-pointer select-none">
                            <Box k={k} own={own} role={fromRole} roleName={role?.name} label={label[k]} onClick={() => toggle(a, k)} /> {l}
                          </label>
                        ))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        );
      })}

      {dirty && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 w-[min(94vw,720px)] flex flex-wrap items-center gap-2 bg-navy-900 text-white rounded-2xl shadow-2xl shadow-navy-950/30 pl-5 pr-2 py-2">
          <Popover align="left" width="w-80" button={({ toggle }) => (
            <button type="button" onClick={toggle} className="mr-auto text-[14px] py-1 text-left hover:underline underline-offset-4">
              <span className="font-semibold">{added.length + removed.length} change{added.length + removed.length === 1 ? "" : "s"} not saved</span>
              <span className="text-white/60"> · see them</span>
            </button>
          )}>
            <div className="max-h-72 overflow-y-auto text-[13px] space-y-1">
              {added.map((k) => <div key={k} className="text-emerald-700">+ {label[k] || k}</div>)}
              {removed.map((k) => <div key={k} className="text-red-600">− {label[k] || k}</div>)}
            </div>
          </Popover>
          <button type="button" onClick={() => setOwn(new Set(saved))} className="h-9 px-3 inline-flex items-center gap-1.5 rounded-lg text-[13px] font-medium hover:bg-white/10">
            <RotateCcw className="size-4" /> Undo
          </button>
          <button type="button" onClick={save} disabled={busy} className="h-9 px-4 inline-flex items-center gap-1.5 rounded-lg bg-gold-400 text-navy-950 text-[13px] font-semibold hover:bg-gold-300 disabled:opacity-60">
            <Save className="size-4" /> {busy ? "Saving…" : "Save permissions"}
          </button>
        </div>
      )}
    </div>
  );
}

// a checkbox cell: theirs (navy tick), from their role (locked, pale), or off
function Box({ k, own, role, roleName, label, onClick }) {
  if (role.has(k) && !own.has(k))
    return (
      <span title={`${label}: from the ${roleName} role`} className="inline-flex items-center justify-center size-6 rounded-md bg-navy-100 text-navy-800 align-middle">
        <Lock className="size-3.5" />
      </span>
    );
  const on = own.has(k);
  return (
    <button type="button" role="checkbox" aria-checked={on} aria-label={label} title={label} onClick={onClick}
      className={`inline-flex items-center justify-center size-6 rounded-md border-2 align-middle transition-colors ${on ? "bg-navy-900 border-navy-900 text-white" : "bg-white border-gray-300 hover:border-navy-800"}`}>
      {on && <Check className="size-4" strokeWidth={3} />}
    </button>
  );
}

// what they can do, in plain words; each name jumps to its row
function Summary({ who, by, onJump }) {
  const lines = [
    ["full", "Can change & delete", "text-red-700", "bg-red-50 ring-red-200 text-red-800"],
    ["change", "Can change", "text-navy-900", "bg-navy-50 ring-navy-100 text-navy-900"],
    ["see", "Can only see", "text-sky-700", "bg-sky-50 ring-sky-200 text-sky-800"],
    ["extra", "Special actions only", "text-gray-700", "bg-gray-50 ring-gray-200 text-gray-800"],
  ].filter(([k]) => by[k].length);
  return (
    <div className="px-5 py-4">
      <h3 className="text-[14px] font-semibold text-gray-900">What {who === "They" ? "they" : who} can do</h3>
      {lines.length === 0 ? (
        <p className="mt-1 text-[14px] text-gray-600">Nothing yet: only their own attendance and leave. Give them a role, or tick below.</p>
      ) : (
        <dl className="mt-3 space-y-2.5">
          {lines.map(([k, title, tone, chip]) => (
            <div key={k} className="grid sm:grid-cols-[11rem_minmax(0,1fr)] gap-x-3 gap-y-1">
              <dt className={`text-[13px] font-semibold ${tone}`}>{title} <span className="font-normal text-gray-400 tabular-nums">{by[k].length}</span></dt>
              <dd className="flex flex-wrap gap-1.5">
                {by[k].map((x) => (
                  <button key={x.id} type="button" onClick={() => onJump(x.id)} className={`h-6 px-2 rounded-md ring-1 ring-inset text-[12px] font-medium hover:brightness-95 ${chip}`}>{x.label}</button>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

// start from another employee's own permissions
function CopyFrom({ employeeId, onPick }) {
  const [list, setList] = useState(null);
  const [busy, setBusy] = useState("");
  const load = () => {
    if (list) return;
    apiFetch("/admin/employees")
      .then((d) => setList((Array.isArray(d) ? d : d?.employees || []).filter((e) => e.id !== employeeId && e.role === "employee" && e.staff_group !== "dispatch")))
      .catch(() => setList([]));
  };
  const pick = async (e, close) => {
    setBusy(e.id);
    try {
      const d = await apiFetch(`/admin/employees/${e.id}/permissions`);
      close();
      onPick(Array.isArray(d) ? d : d?.permissions || [], e.username || e.phone_number);
    } finally {
      setBusy("");
    }
  };
  return (
    <Popover align="right" width="w-72" button={({ toggle }) => <Btn icon={Copy} onClick={() => { load(); toggle(); }}>Copy from</Btn>}>
      {({ close }) => (
        <div className="-m-1.5">
          <p className="px-2.5 pt-1 pb-2 text-[12px] text-gray-500">Start from someone who does the same job. Nothing is saved until you press Save.</p>
          {!list ? (
            <div className="h-16 mx-2 rounded bg-gray-50 animate-pulse" />
          ) : list.length === 0 ? (
            <p className="px-2.5 pb-2 text-[13px] text-gray-500">No other employees.</p>
          ) : (
            <ul className="max-h-64 overflow-y-auto">
              {list.map((e) => (
                <li key={e.id}>
                  <button type="button" disabled={!!busy} onClick={() => pick(e, close)} className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-md text-left text-[14px] text-gray-800 hover:bg-gray-50">
                    <span className="truncate">{e.username || e.phone_number}</span>
                    {busy === e.id && <span className="text-[12px] text-gray-400">…</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Popover>
  );
}
