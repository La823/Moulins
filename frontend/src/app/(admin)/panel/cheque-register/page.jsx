"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Banknote, CalendarClock, Clock, Layers, Scale, Settings2, TriangleAlert, Wallet } from "lucide-react";
import { apiFetch } from "@/lib/api";
import BankCounter from "@/components/admin/cheques/BankCounter";
import ChequesNav, { setTabInUrl, tabFromUrl } from "@/components/admin/cheques/ChequesNav";
import { outstanding } from "@/components/admin/cheques/InvoicePicker";
import { Btn, Segmented, StatCard, useToast } from "@/components/admin/cheques/ui";
import ToPayTab from "@/components/admin/cheques/register/ToPay";
import PaymentsTab from "@/components/admin/cheques/register/Payments";
import PaymentDrawer from "@/components/admin/cheques/register/PaymentDrawer";
import SuppliersTab from "@/components/admin/cheques/register/Suppliers";
import AccountsView from "@/components/admin/cheques/register/Accounts";
import MonthsTab from "@/components/admin/cheques/register/Months";
import { addDays, inrShort, today } from "@/lib/chequeFormat";

// Cheque register (admin only): every payment to a supplier — cheques and
// transfers, often post-dated — the Marg purchase bills each one pays (less
// any debit notes it takes off), where each cheque is (made, in the office,
// handed over, cleared), remarks against it, and the bills still to be paid,
// due by the supplier's credit period. With the Cheques page (print queue,
// writer, bank layouts) it shares one header (ChequesNav).
// Backend: internal/cheques/register.go, bills.go.

const TABS = ["topay", "payments", "suppliers", "months"];

export default function ChequeRegisterPage() {
  const router = useRouter();
  // the tab in the address (old links: ?tab=bills / dues); To pay opens on
  // the bill list
  const [tab, setTabState] = useState(() => {
    const t = tabFromUrl([...TABS, "bills", "dues"], "topay");
    return TABS.includes(t) ? t : "topay";
  });
  const [view, setView] = useState(() => (tabFromUrl(["dues"], "") ? "supplier" : "bills"));
  const [intent, setIntent] = useState({ n: 0 }); // filters a summary card asked for
  const [editing, setEditing] = useState(null); // { id } or { draft }
  const [refresh, setRefresh] = useState(0);
  const [counter, setCounter] = useState(null); // the bill list's bank + next cheque no.
  const [counterEdit, setCounterEdit] = useState(null);
  const [stats, setStats] = useState(null);
  const [toast, say] = useToast();
  const changed = useCallback(() => setRefresh((n) => n + 1), []);
  const close = useCallback(() => setEditing(null), []);

  const setTab = (t) => {
    setTabState(t);
    setTabInUrl(t);
  };

  useEffect(() => {
    apiFetch("/admin/cheques/bills/settings")
      .then(setCounter)
      .catch((e) => say(e.message || "Could not load the cheque counter", true));
  }, [say, refresh]);

  // the summary cards: what is owed and when, the print queue, post-dated cheques
  useEffect(() => {
    let off = false;
    (async () => {
      // each part on its own, so one slow or failed call doesn't hold the rest
      const [d, qu, reg] = await Promise.allSettled([
        apiFetch("/admin/cheques/dues"), apiFetch("/admin/cheques/queue"), apiFetch("/admin/cheques/register?page=1"),
      ]);
      if (off) return;
      const st = { failed: [d, qu, reg].some((x) => x.status === "rejected") };
      if (d.status === "fulfilled") {
        const now = today(), wk = addDays(now, 6);
        const dues = d.value.dues || [];
        let week = 0, weekN = 0;
        for (const s of dues) for (const v of s.invoices) if (v.due_on && v.due_on >= now && v.due_on <= wk) { week += outstanding(v); weekN++; }
        Object.assign(st, {
          dues: true, balance: dues.reduce((t, s) => t + s.balance, 0), suppliers: dues.length,
          overdue: dues.reduce((t, s) => t + s.overdue, 0), overdueN: dues.filter((s) => s.overdue > 0.5).length, week, weekN,
        });
      }
      if (qu.status === "fulfilled") {
        const queue = qu.value.queue || [];
        Object.assign(st, { queue: true, queueN: queue.length, queueTotal: queue.reduce((t, x) => t + x.amount, 0) });
      }
      if (reg.status === "fulfilled") Object.assign(st, { reg: true, postDated: reg.value.counts?.post_dated || 0, handed: reg.value.counts?.handed_over || 0 });
      setStats(st);
      const why = [d, qu, reg].find((x) => x.status === "rejected");
      if (why) say(`Some totals could not load: ${why.reason?.message || "error"}`, true);
    })();
    return () => {
      off = true;
    };
  }, [refresh, say]);

  const billsFiltered = (f) => {
    setTab("topay");
    setView("bills");
    setIntent((x) => ({ n: x.n + 1, show: "unpaid", f, sort: "due" }));
  };
  const active = (k) =>
    (k === "overdue" && tab === "topay" && view === "bills" && intent.f?.due === "overdue") ||
    (k === "week" && tab === "topay" && view === "bills" && intent.f?.due === "7");

  return (
    <>
      <ChequesNav
        here="/panel/cheque-register" active={tab} onTab={setTab} queueCount={stats?.queueN}
        actions={<Btn icon={Banknote} onClick={() => setEditing({ draft: {} })} title="Record a payment already made: NEFT, cash, or a cheque written by hand">Record payment</Btn>}
        aside={<BankCounter counter={counter} edit={counterEdit} setEdit={setCounterEdit} setCounter={setCounter} say={say} onOpen={(id) => setEditing({ id })} />}
      />

      {(tab === "topay" || tab === "payments") && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-5">
          <StatCard icon={Wallet} label="To pay" value={!stats ? "…" : stats.dues ? inrShort(stats.balance) : "—"} sub={stats?.dues && `${stats.suppliers} suppliers, less debit notes`}
            onClick={() => { setTab("topay"); setView("bills"); setIntent((x) => ({ n: x.n + 1 })); }} />
          <StatCard icon={TriangleAlert} tone="red" label="Overdue" value={!stats ? "…" : stats.dues ? inrShort(stats.overdue) : "—"} sub={stats?.dues && `${stats.overdueN} supplier${stats.overdueN === 1 ? "" : "s"}`}
            onClick={() => billsFiltered({ due: "overdue" })} active={active("overdue")} />
          <StatCard icon={Clock} tone="amber" label="Due in 7 days" value={!stats ? "…" : stats.dues ? inrShort(stats.week) : "—"} sub={stats?.dues && `${stats.weekN} bill${stats.weekN === 1 ? "" : "s"}`}
            onClick={() => billsFiltered({ due: "7" })} active={active("week")} />
          <StatCard icon={Layers} tone="indigo" label="In print queue" value={!stats ? "…" : stats.queue ? String(stats.queueN) : "—"} sub={stats?.queue && (stats.queueN ? inrShort(stats.queueTotal) : "nothing waiting")}
            onClick={() => router.push("/panel/cheques?tab=queue")} />
          <StatCard icon={CalendarClock} tone="sky" label="Post-dated" value={!stats ? "…" : stats.reg ? String(stats.postDated) : "—"} sub={stats?.reg && `${stats.handed} handed over, not cleared`}
            onClick={() => { setTab("payments"); setIntent((x) => ({ n: x.n + 1, postDated: true })); }} active={tab === "payments" && intent.postDated} />
        </div>
      )}

      {tab === "topay" && (
        <ToPayTab
          view={view} setView={setView} intent={intent} counter={counter} setCounter={setCounter} openCounter={setCounterEdit}
          say={say} changed={changed} refresh={refresh} onOpen={(id) => setEditing({ id })} onRecord={(draft) => setEditing({ draft })}
        />
      )}
      {tab === "payments" && <PaymentsTab key={intent.n} intent={intent} refresh={refresh} onOpen={(id) => setEditing({ id })} say={say} changed={changed} />}
      {tab === "suppliers" && <SuppliersArea say={say} refresh={refresh} onOpen={(id) => setEditing({ id })} />}
      {tab === "months" && (
        <MonthsTab
          say={say} refresh={refresh}
          onMonth={(from, to) => {
            setTab("topay");
            setView("bills");
            setIntent((x) => ({ n: x.n + 1, show: "", f: { from, to } }));
          }}
        />
      )}

      {editing && (
        <PaymentDrawer
          key={editing.id ?? "new"}
          id={editing.id}
          draft={editing.draft}
          say={say}
          onClose={close}
          onSaved={(p) => {
            changed();
            setEditing({ id: p.id });
          }}
        />
      )}

      {toast}
    </>
  );
}

// Suppliers: each supplier's account (bills, cheques, the check against
// Marg), and the settings behind them (credit periods, Marg links).
function SuppliersArea({ say, refresh, onOpen }) {
  const [view, setView] = useState("accounts");
  return (
    <div className="space-y-4">
      <Segmented value={view} onChange={setView} options={[["accounts", "Accounts", null, Scale], ["settings", "Credit & Marg links", null, Settings2]]} />
      {view === "accounts" ? <AccountsView say={say} refresh={refresh} onOpen={onOpen} /> : <SuppliersTab say={say} />}
    </div>
  );
}
