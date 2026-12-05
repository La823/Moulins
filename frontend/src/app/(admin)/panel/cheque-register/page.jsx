"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarDays, Clock, Layers, Scale, Settings2, TriangleAlert, Wallet } from "lucide-react";
import { apiFetch } from "@/lib/api";
import BankCounter from "@/components/admin/cheques/BankCounter";
import { useChequeEdit } from "@/components/admin/cheques/access";
import ChequesNav, { setTabInUrl, tabFromUrl } from "@/components/admin/cheques/ChequesNav";
import { Segmented, StatCard, cardCls, useToast } from "@/components/admin/cheques/ui";
import ToPayTab from "@/components/admin/cheques/register/ToPay";
import PaymentsTab from "@/components/admin/cheques/register/Payments";
import PaymentDrawer from "@/components/admin/cheques/register/PaymentDrawer";
import SuppliersTab from "@/components/admin/cheques/register/Suppliers";
import AccountsView from "@/components/admin/cheques/register/Accounts";
import MonthsTab from "@/components/admin/cheques/register/Months";
import BookTab from "@/components/admin/cheques/register/Book";
import DebitNotesTab from "@/components/admin/cheques/register/DebitNotes";
import ActivityTab from "@/components/admin/cheques/register/Activity";
import { inrShort, today } from "@/lib/chequeFormat";
import { DateRangeButton } from "@/components/admin/ui/kit";
import { setChequeRange, useChequeRange } from "@/components/admin/cheques/range";

// Cheque register (admin only): every payment to a supplier — cheques and
// transfers, often post-dated — the Marg purchase bills each one pays (less
// any debit notes it takes off), where each cheque is (made, in the office,
// handed over, cleared), remarks against it, and the bills still to be paid,
// due by the supplier's credit period. With the Cheques page (print queue,
// writer, bank layouts) it shares one header (ChequesNav).
// Backend: internal/cheques/register.go, bills.go.

const TABS = ["topay", "payments", "suppliers", "months", "notes", "book", "activity"];

export default function ChequeRegisterPage() {
  const canEdit = useChequeEdit();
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
  // a supplier to open in Suppliers › Accounts (also from a link: ?account=m:<id>)
  const [account, setAccount] = useState(() => {
    if (typeof window === "undefined") return { n: 0, key: null };
    const k = new URLSearchParams(window.location.search).get("account");
    return { n: 0, key: k && /^[mp]:/.test(k) ? k : null };
  });
  const [toast, say] = useToast();
  const range = useChequeRange();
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

  // the summary cards, in one quick request (GET /admin/cheques/summary);
  // with a date range, worked out from the unpaid bills dated in it
  useEffect(() => {
    let off = false;
    const load = range.on
      ? Promise.all([apiFetch("/admin/cheques/bills?show=unpaid"), apiFetch("/admin/cheques/summary")]).then(([b, s]) => ({ ...rangeStats(b.bills || [], range), queue_count: s.queue_count, queue_total: s.queue_total }))
      : apiFetch("/admin/cheques/summary");
    load
      .then((d) => !off && setStats(d))
      .catch((e) => {
        if (off) return;
        setStats({ failed: true });
        say(`The totals could not load: ${e.message || "error"}`, true);
      });
    return () => {
      off = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh, say, range.from, range.to]);

  const billsFiltered = (f) => {
    setTab("topay");
    setView("bills");
    setIntent((x) => ({ n: x.n + 1, show: "unpaid", f, sort: "due" }));
  };
  const dueActive = tab === "topay" && view === "bills" && ["overdue", "7", "30"].includes(intent.f?.due) ? intent.f.due : null;
  const ok = stats && !stats.failed;

  return (
    <>
      <ChequesNav
        here="/panel/cheque-register" active={tab} onTab={setTab} queueCount={stats?.queue_count}
        aside={canEdit ? <BankCounter counter={counter} edit={counterEdit} setEdit={setCounterEdit} setCounter={setCounter} say={say} onOpen={(id) => setEditing({ id })} /> : null}
      />

      <div className="mb-4 flex flex-wrap items-center gap-2.5">
        <DateRangeButton label="Showing" from={range.from} to={range.to} onChange={setChequeRange} />
        {range.on ? (
          <>
            <span className="text-[13px] text-gray-600">Only this period, on every tab: bills by bill date, cheques by cheque date. Kept in this browser until you change it.</span>
            <button type="button" onClick={() => setChequeRange("", "")} className="text-[13px] font-medium text-indigo-700 hover:text-indigo-900">Show all dates</button>
          </>
        ) : (
          <span className="text-[13px] text-gray-500">Set a period to see only its bills and cheques everywhere here.</span>
        )}
      </div>

      {(tab === "topay" || tab === "payments") && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-5">
          <StatCard icon={Wallet} label={range.on ? "To pay · bills in the period" : "To pay"} value={!stats ? "…" : ok ? inrShort(stats.balance) : "—"} sub={ok && `${stats.suppliers} suppliers, less debit notes`}
            onClick={() => { setTab("topay"); setView("bills"); setIntent((x) => ({ n: x.n + 1 })); }} />
          <DueCard stats={ok ? stats : null} loading={!stats} active={dueActive} onPick={(due) => billsFiltered({ due })} />
          <StatCard icon={Layers} tone="indigo" label="In print queue" value={!stats ? "…" : ok ? String(stats.queue_count) : "—"} sub={ok && (stats.queue_count ? inrShort(stats.queue_total) : "nothing waiting")}
            onClick={() => router.push("/panel/cheques?tab=queue")} />
        </div>
      )}

      {tab === "topay" && (
        <ToPayTab
          view={view} setView={setView} intent={intent} counter={counter} setCounter={setCounter} openCounter={setCounterEdit}
          say={say} changed={changed} refresh={refresh} onOpen={(id) => setEditing({ id })} onRecord={(draft) => setEditing({ draft })}
          onOpenAccount={(key) => {
            setAccount((a) => ({ n: a.n + 1, key }));
            setTab("suppliers");
          }}
        />
      )}
      {tab === "payments" && <PaymentsTab key={`${intent.n}|${range.from}|${range.to}`} intent={intent} refresh={refresh} onOpen={(id) => setEditing({ id })} say={say} changed={changed} />}
      {tab === "suppliers" && <SuppliersArea key={account.n} openKey={account.key} say={say} refresh={refresh} onOpen={(id) => setEditing({ id })} />}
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

      {tab === "notes" && <DebitNotesTab say={say} refresh={refresh} changed={changed} />}
      {tab === "book" && <BookTab say={say} refresh={refresh} onOpen={(id) => setEditing({ id })} onRecord={(draft) => setEditing({ draft })} />}
      {tab === "activity" && <ActivityTab say={say} refresh={refresh} onOpen={(id) => setEditing({ id })} />}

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
function SuppliersArea({ say, refresh, onOpen, openKey }) {
  const [view, setView] = useState("accounts");
  return (
    <div className="space-y-4">
      <Segmented value={view} onChange={setView} options={[["accounts", "Accounts", null, Scale], ["settings", "Credit & Marg links", null, Settings2]]} />
      {view === "accounts" ? <AccountsView say={say} refresh={refresh} onOpen={onOpen} initialOpen={openKey} /> : <SuppliersTab say={say} />}
    </div>
  );
}

// What falls due: overdue, the next 7 days or the next 30, in one card. The
// small icons switch which it shows (remembered); the card opens those bills.
const DUE_MODES = {
  overdue: { label: "Overdue", icon: TriangleAlert, key: "overdue", tone: "text-red-600", well: "bg-red-50 text-red-600" },
  "7": { label: "Due in 7 days", icon: Clock, key: "due_7", tone: "text-gray-900", well: "bg-amber-50 text-amber-700" },
  "30": { label: "Due in 30 days", icon: CalendarDays, key: "due_30", tone: "text-gray-900", well: "bg-sky-50 text-sky-700" },
};
const DUE_MODE_KEY = "cheques.dueCard";

function DueCard({ stats, loading, active, onPick }) {
  const [mode, setModeState] = useState(() => {
    try {
      const m = localStorage.getItem(DUE_MODE_KEY);
      return DUE_MODES[m] ? m : "overdue";
    } catch {
      return "overdue";
    }
  });
  const setMode = (m) => {
    setModeState(m);
    try {
      localStorage.setItem(DUE_MODE_KEY, m);
    } catch {}
  };
  const M = DUE_MODES[mode];
  const b = stats?.[M.key];
  return (
    <div
      role="button" tabIndex={0} onClick={() => onPick(mode)} onKeyDown={(e) => e.key === "Enter" && onPick(mode)}
      className={`${cardCls} cursor-pointer text-left px-4 py-3 flex items-start gap-3 transition-all hover:border-gray-300 hover:shadow-md ${active === mode ? "ring-2 ring-indigo-500 border-transparent" : ""}`}
    >
      <span className={`size-9 shrink-0 rounded-lg flex items-center justify-center ${M.well}`}>
        <M.icon className="size-[18px]" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center justify-between gap-2">
          <span className="text-[12px] font-medium text-gray-500">{M.label}</span>
          {/* switch what the card shows, without opening the bills */}
          <span className="inline-flex p-0.5 rounded-md bg-gray-100" onClick={(e) => e.stopPropagation()}>
            {Object.entries(DUE_MODES).map(([k, x]) => (
              <button key={k} type="button" onClick={() => setMode(k)} title={x.label} aria-label={`Show ${x.label.toLowerCase()}`}
                className={`size-6 rounded inline-flex items-center justify-center text-[10px] font-bold transition-colors ${mode === k ? "bg-white text-gray-900 shadow-sm" : "text-gray-400 hover:text-gray-700"}`}>
                {k === "overdue" ? <TriangleAlert className="size-3.5" /> : k}
              </button>
            ))}
          </span>
        </span>
        <span className={`block text-[20px] leading-7 font-semibold tabular-nums tracking-tight ${M.tone}`}>{loading ? "…" : b ? inrShort(b.amount) : "—"}</span>
        <span className="block text-[12px] text-gray-500 truncate">
          {b ? `${b.bills} bill${b.bills === 1 ? "" : "s"} · ${b.suppliers} supplier${b.suppliers === 1 ? "" : "s"}` : ""}
        </span>
      </span>
    </div>
  );
}

// The cards for a date range: from the unpaid bills dated in it — what's
// left on them (debit notes take off), and when the invoices fall due.
function rangeStats(bills, range) {
  const now = today();
  const plus = (n) => {
    const d = new Date(`${now}T00:00:00`);
    d.setDate(d.getDate() + n);
    return d.toLocaleDateString("en-CA");
  };
  const bucket = () => ({ amount: 0, bills: 0, sups: new Set() });
  const s = { balance: 0, sups: new Set(), overdue: bucket(), due_7: bucket(), due_30: bucket() };
  const put = (k, b) => {
    s[k].amount += b.remaining;
    s[k].bills += 1;
    s[k].sups.add(b.supplier);
  };
  for (const b of bills) {
    if (!range.has(b.bill_date) || Math.abs(b.remaining) < 0.5) continue;
    if (b.kind === "debit_note") {
      s.balance -= Math.abs(b.remaining);
      continue;
    }
    s.balance += b.remaining;
    s.sups.add(b.supplier);
    if (!b.due_on) continue;
    if (b.due_on < now) put("overdue", b);
    else {
      if (b.due_on < plus(7)) put("due_7", b);
      if (b.due_on < plus(30)) put("due_30", b);
    }
  }
  const out = (x) => ({ amount: x.amount, bills: x.bills, suppliers: x.sups.size });
  return { balance: s.balance, suppliers: s.sups.size, overdue: out(s.overdue), due_7: out(s.due_7), due_30: out(s.due_30) };
}
