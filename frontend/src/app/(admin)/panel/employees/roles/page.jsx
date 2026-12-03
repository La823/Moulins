"use client";

// Team › Employees › Roles: named sets of permissions (Sales, Accounts,
// Purchase…) set up once and given to employees. A grid: every action in
// plain words down the side (See orders, Change cheques, Attendance: sync),
// grouped by area of work, and a column of checkboxes per role. Ticking a
// Change/Delete/special action ticks its See; unticking See clears the rest.
// Nothing saves until Save; everyone with a role gets its changes at once.
// Backend: /admin/staff-roles (GET, POST, PUT /{id}, DELETE /{id}).

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Check, MoreHorizontal, Pencil, Plus, RotateCcw, Save, Search, Trash2, UsersRound } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import PageHeader, { bandBtn } from "@/components/admin/ui/PageHeader";
import { Btn, Empty, Popover, cardCls, inputCls, useToast } from "@/components/admin/ui/kit";
import { ConfirmDialog } from "@/components/admin/products/ui";
import { actionsOf, sectionsFor } from "@/components/admin/employees/permissionAreas";

const same = (a, b) => a.size === b.size && [...a].every((x) => b.has(x));

export default function Roles() {
  const { user } = useAuth();
  const canEdit = user?.role === "admin" || (user?.permissions || []).includes("employees_edit");
  const [all, setAll] = useState(null);
  const [roles, setRoles] = useState(null);
  const [draft, setDraft] = useState({}); // role id -> Set of permissions
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(null);
  const [toast, say] = useToast();

  const load = useCallback(
    () =>
      apiFetch("/admin/staff-roles").then((d) => {
        const list = d.roles || [];
        setRoles(list);
        setDraft(Object.fromEntries(list.map((r) => [r.id, new Set(r.permissions)])));
      }),
    [],
  );
  useEffect(() => {
    apiFetch("/admin/permissions").then((d) => setAll(d.permissions || [])).catch(() => setAll([]));
    load().catch((e) => say(e.message || "Could not load the roles", true));
  }, [load, say]);

  const sections = useMemo(() => (all ? sectionsFor(all) : []), [all]);
  const dirtyRoles = (roles || []).filter((r) => draft[r.id] && !same(draft[r.id], new Set(r.permissions)));

  const toggle = (roleId, area, key) => {
    setDraft((d) => {
      const next = new Set(d[roleId]);
      if (next.has(key)) {
        next.delete(key);
        if (key === area.view) area.keys.forEach((k) => next.delete(k));
      } else {
        next.add(key);
        if (area.view && key !== area.view) next.add(area.view);
      }
      return { ...d, [roleId]: next };
    });
  };

  const saveAll = async () => {
    setBusy(true);
    try {
      for (const r of dirtyRoles) {
        await apiFetch(`/admin/staff-roles/${r.id}`, { method: "PUT", body: JSON.stringify({ name: r.name, description: r.description, permissions: [...draft[r.id]] }) });
      }
      const people = dirtyRoles.reduce((t, r) => t + r.members, 0);
      say(`Saved${people ? `. ${people} ${people === 1 ? "person gets" : "people get"} the change now` : ""}.`);
      await load();
    } catch (e) {
      say(e.message || "Could not save", true);
    } finally {
      setBusy(false);
    }
  };

  const create = async (name, description) => {
    try {
      await apiFetch("/admin/staff-roles", { method: "POST", body: JSON.stringify({ name, description, permissions: [] }) });
      say(`${name} added. Tick what it can do, then save.`);
      await load();
      return true;
    } catch (e) {
      say(e.message || "Could not add the role", true);
      return false;
    }
  };
  const rename = async (r, name, description) => {
    try {
      await apiFetch(`/admin/staff-roles/${r.id}`, { method: "PUT", body: JSON.stringify({ name, description, permissions: [...(draft[r.id] || r.permissions)] }) });
      say("Role saved.");
      await load();
      return true;
    } catch (e) {
      say(e.message || "Could not save the role", true);
      return false;
    }
  };
  const remove = (r) =>
    setAsk({
      tone: "danger",
      title: `Delete the ${r.name} role?`,
      body: r.members
        ? `${r.members} ${r.members === 1 ? "person has" : "people have"} it. They keep only their own permissions, so they may lose access to pages.`
        : "Nobody has this role.",
      confirm: "Delete role",
      run: async () => {
        try {
          await apiFetch(`/admin/staff-roles/${r.id}`, { method: "DELETE" });
          say(`${r.name} deleted.`);
          await load();
        } catch (e) {
          say(e.message || "Could not delete it", true);
        }
      },
    });

  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const match = (s, a, x) => !words.length || words.every((w) => `${s.label} ${a.label} ${x.text}`.toLowerCase().includes(w));

  return (
    <>
      <PageHeader
        above={
          <Link href="/panel/employees" className="inline-flex items-center gap-1 h-7 text-[13px] font-medium text-white/60 hover:text-white">
            <ArrowLeft className="size-3.5" /> Employees
          </Link>
        }
        icon={UsersRound}
        title="Roles"
        subtitle="Set up what each kind of job can do once, then give people a role. They can also have extras of their own."
        actions={canEdit && <NewRole onCreate={create} />}
      />

      {!roles || !all ? (
        <div className={`${cardCls} h-96 animate-pulse`} />
      ) : roles.length === 0 ? (
        <div className={cardCls}>
          <Empty icon={UsersRound} title="No roles yet">
            Add one with <b>New role</b>, e.g. Sales, Accounts or Purchase. Then tick what it can do and give it to people on their page.
          </Empty>
        </div>
      ) : (
        <section className={`${cardCls} pb-24`}>
          <div className="px-4 py-3 border-b border-gray-100 flex items-center gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="size-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find an action, e.g. cheques" className={`${inputCls} pl-9`} />
            </div>
            <span className="ml-auto text-[13px] text-gray-500">{roles.length} role{roles.length === 1 ? "" : "s"}</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-[14px]">
              <thead className="sticky top-14 z-10 bg-white">
                <tr className="border-b border-gray-200">
                  <th className="text-left px-5 py-3 text-[12px] font-semibold uppercase tracking-wide text-gray-500 min-w-72">Actions</th>
                  {roles.map((r) => (
                    <th key={r.id} className="px-3 py-3 text-center min-w-32 align-bottom">
                      <div className="inline-flex items-center gap-1">
                        <span className="text-[14px] font-semibold text-gray-900">{r.name}</span>
                        {canEdit && <RoleMenu r={r} onRename={rename} onDelete={remove} />}
                      </div>
                      <div className="text-[12px] font-normal text-gray-500">{r.members} {r.members === 1 ? "person" : "people"}</div>
                    </th>
                  ))}
                </tr>
              </thead>
              {sections.map((s) => {
                const rows = s.areas.flatMap((a) => actionsOf(a).filter((x) => match(s, a, x)).map((x) => ({ a, x })));
                if (!rows.length) return null;
                return (
                  <tbody key={s.key} className="divide-y divide-gray-100">
                    <tr className="bg-gray-50/80 border-y border-gray-100">
                      <td colSpan={roles.length + 1} className="px-5 py-2.5">
                        <span className="inline-flex items-center gap-2.5 text-[14px] font-semibold text-gray-900"><s.icon className="size-4 text-navy-800" /> {s.label}</span>
                      </td>
                    </tr>
                    {rows.map(({ a, x }) => (
                      <tr key={x.key} className="hover:bg-gray-50/60">
                        <td className={`px-5 py-2.5 text-gray-800 ${x.kind === "see" ? "" : "pl-9"}`}>
                          {x.kind === "see" ? <span className="font-medium">{x.text}</span> : x.text}
                        </td>
                        {roles.map((r) => {
                          const on = draft[r.id]?.has(x.key);
                          const changed = on !== r.permissions.includes(x.key);
                          return (
                            <td key={r.id} className="px-3 py-2.5 text-center">
                              <button type="button" role="checkbox" aria-checked={!!on} disabled={!canEdit} aria-label={`${r.name}: ${x.text}`}
                                onClick={() => toggle(r.id, a, x.key)}
                                className={`relative inline-flex items-center justify-center size-6 rounded-md border-2 align-middle transition-colors disabled:cursor-default ${on ? (x.kind === "delete" ? "bg-red-600 border-red-600 text-white" : "bg-navy-900 border-navy-900 text-white") : "bg-white border-gray-300 hover:border-navy-800"}`}>
                                {on && <Check className="size-4" strokeWidth={3} />}
                                {changed && <span className="absolute -top-1.5 -right-1.5 size-2.5 rounded-full bg-gold-400 ring-2 ring-white" title="Not saved yet" />}
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                );
              })}
            </table>
          </div>
        </section>
      )}

      {dirtyRoles.length > 0 && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 w-[min(94vw,640px)] flex flex-wrap items-center gap-2 bg-navy-900 text-white rounded-2xl shadow-2xl shadow-navy-950/30 pl-5 pr-2 py-2">
          <span className="mr-auto text-[14px] py-1">
            <span className="font-semibold">{dirtyRoles.map((r) => r.name).join(", ")}</span>
            <span className="text-white/60"> changed, not saved</span>
          </span>
          <button type="button" onClick={() => setDraft(Object.fromEntries(roles.map((r) => [r.id, new Set(r.permissions)])))} className="h-9 px-3 inline-flex items-center gap-1.5 rounded-lg text-[13px] font-medium hover:bg-white/10">
            <RotateCcw className="size-4" /> Undo
          </button>
          <button type="button" onClick={saveAll} disabled={busy} className="h-9 px-4 inline-flex items-center gap-1.5 rounded-lg bg-gold-400 text-navy-950 text-[13px] font-semibold hover:bg-gold-300 disabled:opacity-60">
            <Save className="size-4" /> {busy ? "Saving…" : "Save roles"}
          </button>
        </div>
      )}
      <ConfirmDialog ask={ask} onClose={() => setAsk(null)} />
      {toast}
    </>
  );
}

function RoleForm({ r, onSave, close }) {
  const [name, setName] = useState(r?.name || "");
  const [desc, setDesc] = useState(r?.description || "");
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (!name.trim()) return;
    setBusy(true);
    const ok = await onSave(name.trim(), desc.trim());
    setBusy(false);
    if (ok) close();
  };
  return (
    <div className="space-y-2.5 text-left">
      <div className="text-[14px] font-semibold text-gray-900">{r ? "Rename role" : "New role"}</div>
      <input value={name} onChange={(e) => setName(e.target.value)} autoFocus placeholder="e.g. Sales" className={inputCls} onKeyDown={(e) => e.key === "Enter" && go()} />
      <input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Who it's for (optional)" className={`${inputCls} text-[13px]`} onKeyDown={(e) => e.key === "Enter" && go()} />
      <div className="flex justify-end gap-2">
        <Btn size="sm" variant="ghost" onClick={close}>Cancel</Btn>
        <Btn size="sm" variant="primary" busy={busy} disabled={!name.trim()} onClick={go}>{r ? "Save" : "Add role"}</Btn>
      </div>
    </div>
  );
}

function NewRole({ onCreate }) {
  return (
    <Popover align="right" width="w-80" button={({ toggle }) => (
      <button type="button" onClick={toggle} className={bandBtn(false)}><Plus className="size-4" /> New role</button>
    )}>
      {({ close }) => <RoleForm onSave={onCreate} close={close} />}
    </Popover>
  );
}

function RoleMenu({ r, onRename, onDelete }) {
  const [mode, setMode] = useState("menu");
  return (
    <Popover align="right" width="w-72" button={({ toggle }) => (
      <button type="button" onClick={() => { setMode("menu"); toggle(); }} aria-label={`${r.name} options`} className="p-1 rounded-md text-gray-400 hover:text-gray-800 hover:bg-gray-100">
        <MoreHorizontal className="size-4" />
      </button>
    )}>
      {({ close }) =>
        mode === "rename" ? (
          <RoleForm r={r} onSave={(n, d) => onRename(r, n, d)} close={close} />
        ) : (
          <div className="-m-1.5 text-[14px] text-left font-normal">
            {r.description && <p className="px-2.5 pt-1 pb-2 text-[12px] text-gray-500">{r.description}</p>}
            <button type="button" onClick={() => setMode("rename")} className="w-full flex items-center gap-2 px-2.5 py-2 rounded-md hover:bg-gray-50 text-gray-800">
              <Pencil className="size-4 text-gray-400" /> Rename
            </button>
            <button type="button" onClick={() => { close(); onDelete(r); }} className="w-full flex items-center gap-2 px-2.5 py-2 rounded-md hover:bg-red-50 text-red-600">
              <Trash2 className="size-4" /> Delete role…
            </button>
          </div>
        )
      }
    </Popover>
  );
}
