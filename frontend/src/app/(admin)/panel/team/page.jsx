"use client";

// Team: the Team group's own page (sidebar › Team). A card for each Team page
// this person can open, with its number and anything waiting: who's in today
// and leave requests to decide (Attendance), staff, the dispatch team, admins;
// and, for an employee, their own attendance and leave.

import { useEffect, useState } from "react";
import { CalendarCheck, CalendarDays, CalendarOff, KeyRound, ShieldCheck, Truck, UserRound, Users } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import PageHeader from "@/components/admin/ui/PageHeader";
import HubCard from "@/components/admin/ui/HubCard";
import { today } from "@/lib/format";

// today's attendance from the month's rows: who's in, late, on leave, absent
function todayFrom(month) {
  const d = today();
  const rows = (month?.employees || []).map((e) => (e.days || []).find((x) => x.date === d)).filter(Boolean);
  const synced = rows.filter((r) => r.state !== "not_synced");
  const isIn = (r) => ["in", "present", "half_day"].includes(r.state) || (r.punches || []).length > 0 || !!r.in_time;
  return {
    staff: (month?.employees || []).length,
    synced: synced.length > 0,
    in: rows.filter(isIn).length,
    late: rows.filter((r) => isIn(r) && r.late_minutes > 0).length,
    leave: rows.filter((r) => r.leave || r.state === "leave").length,
  };
}

export default function Team() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const can = (k) => isAdmin || (user?.permissions || []).includes(k);
  const [employees, setEmployees] = useState(null);
  const [admins, setAdmins] = useState(null);
  const [att, setAtt] = useState(null);
  const [leaves, setLeaves] = useState(null);
  const [roles, setRoles] = useState(null);

  useEffect(() => {
    if (!user) return;
    let off = false;
    const set = (fn) => (v) => !off && fn(v);
    if (can("employees_view"))
      apiFetch("/admin/employees").then((d) => set(setEmployees)(Array.isArray(d) ? d : d?.employees || [])).catch(() => set(setEmployees)([]));
    if (can("employees_view")) apiFetch("/admin/staff-roles").then((d) => set(setRoles)(d.roles || [])).catch(() => set(setRoles)([]));
    if (can("admins_view"))
      apiFetch("/admin/admins").then((d) => set(setAdmins)(Array.isArray(d) ? d : d?.admins || [])).catch(() => set(setAdmins)([]));
    if (can("etime_view")) {
      apiFetch(`/admin/etime/month?month=${today().slice(0, 7)}`).then((d) => set(setAtt)(todayFrom(d))).catch(() => set(setAtt)({ staff: 0 }));
      apiFetch("/admin/etime/leaves?status=pending").then((d) => set(setLeaves)((d?.leaves || []).length)).catch(() => set(setLeaves)(0));
    }
    return () => {
      off = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const staff = employees?.filter((e) => e.staff_group !== "dispatch");
  const dispatch = employees?.filter((e) => e.staff_group === "dispatch");

  return (
    <>
      <PageHeader icon={Users} title="Team" subtitle="The people who work here: staff, attendance, the dispatch team and admins." />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {can("etime_view") && (
          <HubCard href="/panel/attendance" icon={CalendarCheck} tone="bg-emerald-50 text-emerald-700" title="Attendance"
            about="From the fingerprint scanner: today, the month, leave and missed punches."
            value={att ? (att.synced ? `${att.in} of ${att.staff}` : "—") : null}
            sub={att ? (att.synced ? `in today${att.late ? ` · ${att.late} late` : ""}${att.leave ? ` · ${att.leave} on leave` : ""}` : "today's punches aren't synced yet") : null}
            alert={leaves ? `${leaves} leave request${leaves === 1 ? "" : "s"} to decide` : null} />
        )}
        {can("employees_view") && (
          <HubCard href="/panel/employees" icon={UserRound} title="Employees"
            about="Staff logins, what each can see and do, and their profiles."
            value={staff ? staff.length : null} sub="staff" />
        )}
        {can("employees_view") && (
          <HubCard href="/panel/employees/roles" icon={KeyRound} tone="bg-amber-50 text-amber-700" title="Roles"
            about="What each kind of job can do: Sales, Accounts, Purchase… Give people a role on their page."
            value={roles ? roles.length : null} sub={roles ? `role${roles.length === 1 ? "" : "s"} · ${roles.reduce((t, r) => t + r.members, 0)} people have one` : null} />
        )}
        {can("employees_view") && (
          <HubCard href="/panel/dispatch-team" icon={Truck} tone="bg-sky-50 text-sky-700" title="Dispatch team"
            about="Packers and their logins for the MPPL Team app, and who packs next."
            value={dispatch ? dispatch.length : null} sub="in the dispatch team" />
        )}
        {can("admins_view") && (
          <HubCard href="/panel/admins" icon={ShieldCheck} tone="bg-violet-50 text-violet-700" title="Admins"
            about="Who has full access to the panel."
            value={admins ? admins.length : null} sub="admins" />
        )}
        {!isAdmin && (
          <>
            <HubCard href="/panel/my-attendance" icon={CalendarDays} title="My attendance" about="Your punches and days this month." value="Open" />
            <HubCard href="/panel/my-leaves" icon={CalendarOff} title="My leaves & missed punch" about="Ask for leave, or report a missed punch." value="Open" />
          </>
        )}
      </div>
    </>
  );
}
