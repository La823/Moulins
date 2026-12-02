"use client";

// Partners: every partner account (the chemists and distributors who order in
// the app). Tabs by what staff act on — using the app, never logged in,
// documents waiting to be checked — with search, a "no pincode" filter, and a
// row that opens the partner. Marg Parties (the Marg ledger accounts partners
// are made from) opens from the header. New partners are added in a drawer.
// Backend: GET /admin/partners, POST /admin/createuser.

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { BookUser, ChevronDown, CircleCheck, Inbox, IndianRupee, Clock, FileCheck2, FileWarning, List, Map as MapIcon, MapPinOff, Plus, Smartphone, Sparkles, UserRound, UserRoundX, Users, X } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import PageHeader, { bandBtn, bandGhostBtn } from "@/components/admin/ui/PageHeader";
import { Btn, Chip, Empty, Field, Popover, SearchBox, Segmented, cardCls, inputCls, thCls, useToast } from "@/components/admin/ui/kit";
import PartnersMap from "@/components/admin/partners/PartnersMap";
import PasswordRules, { isPasswordValid } from "@/components/admin/PasswordRules";
import { ago, fmtDate } from "@/lib/format";

const hasPin = (p) => !!(p.pincode && p.pincode.trim());
const docs = (p) => [p.doc_summary?.gst, ...(p.doc_summary?.licenses || [])].filter((d) => d && (d.uploaded ?? true) && d.status);
const toCheck = (p) => docs(p).some((d) => d.status === "pending");

const TABS = {
  "": { label: "All partners", test: () => true },
  app: { label: "Using the app", icon: Smartphone, test: (p) => !!p.last_login_at },
  never: { label: "Never logged in", icon: Clock, test: (p) => !p.last_login_at },
  docs: { label: "Documents to check", icon: FileWarning, test: toCheck },
};

export default function Page() {
  return (
    <Suspense fallback={null}>
      <Partners />
    </Suspense>
  );
}

function Partners() {
  const router = useRouter();
  const params = useSearchParams();
  const { user } = useAuth();
  const can = (k) => user?.role === "admin" || (user?.permissions || []).includes(k);
  const canMarg = can("marg_master_view");
  const canDeletions = can("deletion_requests_view");
  const [deletions, setDeletions] = useState(0);
  const [newRequests, setNewRequests] = useState(0);
  const canPayments = can("payments_view");
  const [payToCheck, setPayToCheck] = useState(0);
  useEffect(() => {
    if (!canPayments) return;
    let off = false;
    apiFetch("/admin/payments?status=pending&limit=1").then((d) => !off && setPayToCheck(d?.total || 0)).catch(() => {});
    return () => {
      off = true;
    };
  }, [canPayments]);
  const [rows, setRows] = useState(null);
  const [failed, setFailed] = useState("");
  const [tab, setTab] = useState(TABS[params.get("tab")] ? params.get("tab") : "");
  const [q, setQ] = useState("");
  const [noPin, setNoPin] = useState(false);
  const view = params.get("view") === "map" ? "map" : "list";
  const setView = (v) => router.replace(`/panel/users${v === "map" ? "?view=map" : ""}`, { scroll: false });
  const [adding, setAdding] = useState(false);
  const [reload, setReload] = useState(0);
  const [toast, say] = useToast();

  useEffect(() => {
    let off = false;
    apiFetch("/admin/partners")
      .then((d) => !off && setRows(Array.isArray(d) ? d : []))
      .catch((e) => !off && setFailed(e.message || "Could not load the partners"));
    return () => {
      off = true;
    };
  }, [reload]);

  // how many deletion requests are waiting, for the header button
  useEffect(() => {
    if (!canDeletions) return;
    let off = false;
    apiFetch("/admin/deletion-requests")
      .then((d) => !off && setDeletions((d.requests || []).length))
      .catch(() => {});
    return () => {
      off = true;
    };
  }, [canDeletions]);

  // how many partnership requests are new, for the header button
  useEffect(() => {
    let off = false;
    Promise.all([
      apiFetch("/admin/partnership-requests?status=new").then((d) => (Array.isArray(d) ? d.length : 0)).catch(() => 0),
      can("requests_view") ? apiFetch("/admin/requests?status=pending&limit=1").then((d) => d?.total || 0).catch(() => 0) : 0,
    ]).then(([a, b]) => !off && setNewRequests(a + b));
    return () => {
      off = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const all = useMemo(() => rows || [], [rows]);
  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return all
      .filter(TABS[tab].test)
      .filter((p) => view === "map" || !noPin || !hasPin(p))
      .filter((p) => !s || [p.username, p.phone_number, p.email, p.rid, p.city, p.pincode].some((v) => (v || "").toLowerCase().includes(s)))
      .sort((a, b) => (b.last_login_at || "").localeCompare(a.last_login_at || "") || (a.username || "").localeCompare(b.username || ""));
  }, [all, tab, q, noPin, view]);
  const noPinN = all.filter((p) => !hasPin(p)).length;

  return (
    <>
      <PageHeader
        icon={Users}
        title="Partners"
        subtitle="The chemists and distributors who order from us in the app."
        actions={
          <>
            <button type="button" onClick={() => router.push("/panel/users/requests")} className={bandGhostBtn(false)}
              title={newRequests ? `${newRequests} waiting` : "What partners ask for, and visitors who want to join"}>
              <Inbox className="size-4" /> Requests
              {newRequests > 0 && <Badge n={newRequests} />}
            </button>
            {canPayments && (
              <button type="button" onClick={() => router.push("/panel/users/payments")} className={bandGhostBtn(false)}
                title={payToCheck ? `${payToCheck} to check` : "Payments partners sent from the app"}>
                <IndianRupee className="size-4" /> Payments
                {payToCheck > 0 && <Badge n={payToCheck} />}
              </button>
            )}
            {(canMarg || canDeletions) && (
              <Popover align="right" width="w-64" button={({ toggle }) => (
                <button type="button" onClick={toggle} className={bandGhostBtn(false)}>
                  More <ChevronDown className="size-4" />
                  {deletions > 0 && <Badge n={deletions} red />}
                </button>
              )}>
                {() => (
                  <div className="-m-1.5 text-[14px]">
                    {canMarg && (
                      <Link href="/panel/marg-parties" className="flex items-center gap-2.5 px-2.5 py-2 rounded-md hover:bg-gray-50 text-gray-800">
                        <BookUser className="size-4 text-gray-400" /> Marg parties
                      </Link>
                    )}
                    {canDeletions && (
                      <Link href="/panel/users/deletion-requests" className="flex items-center gap-2.5 px-2.5 py-2 rounded-md hover:bg-gray-50 text-gray-800">
                        <UserRoundX className="size-4 text-gray-400" /> Deletion requests
                        {deletions > 0 && <span className="ml-auto min-w-5 h-5 px-1.5 rounded-full bg-red-500 text-white text-[11px] font-bold flex items-center justify-center tabular-nums">{deletions}</span>}
                      </Link>
                    )}
                  </div>
                )}
              </Popover>
            )}
            <button type="button" onClick={() => setAdding(true)} className={bandBtn(false)}>
              <Plus className="size-4" /> Add partner
            </button>
          </>
        }
        tabs={Object.entries(TABS).map(([k, t]) => ({ k, label: t.label, icon: t.icon, count: rows ? all.filter(t.test).length : 0 }))}
        active={tab}
        onTab={setTab}
      />

      <div className={cardCls}>
        <div className="px-4 py-3 border-b border-gray-100 flex flex-wrap items-center gap-2">
          <Segmented value={view} onChange={setView} options={[["list", "List", null, List], ["map", "Map", null, MapIcon]]} />
          <SearchBox value={q} onChange={setQ} placeholder="Name, phone, email, city, pincode or Marg RID" className="flex-1 min-w-64" />
          {view === "list" && <Btn icon={MapPinOff} onClick={() => setNoPin(!noPin)} className={noPin ? "!border-indigo-300 !bg-indigo-50 !text-indigo-800" : ""}
            title="Partners with no pincode can't be placed on the partner map">
            No pincode <span className="tabular-nums text-gray-500">{noPinN}</span>
          </Btn>}
        </div>
        {view === "list" && noPin && (
          <div className="px-4 py-2 border-b border-gray-100 flex flex-wrap gap-1.5">
            <Chip onRemove={() => setNoPin(false)}>No pincode</Chip>
          </div>
        )}

        {view === "map" && rows && !failed ? (
          <div className="p-4 bg-paper/60 rounded-b-2xl"><PartnersMap partners={shown} nice={nice} /></div>
        ) : failed ? (
          <Empty icon={X} title="Couldn't load the partners">{failed}</Empty>
        ) : !rows ? (
          <div className="divide-y divide-gray-100 animate-pulse">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3 px-4 py-3">
                <div className="size-9 rounded-full bg-gray-100" />
                <div className="space-y-1.5"><div className="h-3.5 w-56 rounded bg-gray-100" /><div className="h-3 w-36 rounded bg-gray-100" /></div>
              </div>
            ))}
          </div>
        ) : shown.length === 0 ? (
          <Empty icon={UserRound} title={q || noPin ? "No partner matches" : tab === "docs" ? "No documents waiting" : "No partners here"}>
            {q || noPin ? "Clear the search or the filter." : tab === "" ? "Add the first one with Add partner." : null}
          </Empty>
        ) : (
          <table className="w-full text-[14px]">
            <thead className="bg-gray-50/80 border-b border-gray-200">
              <tr>
                <th className={`${thCls} text-left`}>Partner</th>
                <th className={`${thCls} text-left`}>Place</th>
                <th className={`${thCls} text-left`}>App</th>
                <th className={`${thCls} text-left`}>Documents</th>
                <th className={`${thCls} text-right`}>Joined</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {shown.map((p) => (
                <tr key={p.id} onClick={() => router.push(`/panel/users/${p.id}`)} className="cursor-pointer hover:bg-gray-50/70">
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-3">
                      <span className="size-9 shrink-0 rounded-full bg-navy-50 text-navy-800 ring-1 ring-inset ring-navy-100 flex items-center justify-center text-[13px] font-semibold">
                        {(p.username || p.phone_number || "?").charAt(0).toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <div className="font-medium text-gray-900 flex items-center gap-1.5">
                          <span className="truncate">{nice(p.username) || "No name"}</span>
                          {p.customer_type === "special" && (
                            <span className="inline-flex items-center gap-0.5 h-5 px-1.5 rounded-full bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200 text-[11px] font-semibold" title="Special partner">
                              <Sparkles className="size-3" /> Special
                            </span>
                          )}
                        </div>
                        <div className="text-[12px] text-gray-500 tabular-nums">
                          {p.phone_number}{p.rid ? ` · Marg RID ${p.rid}` : ""}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-2.5 text-[13px] whitespace-nowrap">
                    {hasPin(p) ? (
                      <>
                        <div className="text-gray-800">{nice(p.city) || "—"}</div>
                        <div className="text-[12px] text-gray-500 tabular-nums">{p.pincode}{p.state ? ` · ${nice(p.state)}` : ""}</div>
                      </>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-amber-700"><MapPinOff className="size-3.5" /> No pincode</span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-[13px] whitespace-nowrap">
                    {p.last_login_at ? (
                      <span className="inline-flex items-center gap-1.5 text-gray-800" title={`Last logged in ${fmtDate(p.last_login_at.slice(0, 10))}`}>
                        <span className="size-2 rounded-full bg-emerald-500" /> {ago(p.last_login_at)}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-gray-500"><span className="size-2 rounded-full bg-gray-300" /> Never logged in</span>
                    )}
                  </td>
                  <td className="px-4 py-2.5"><DocsCell p={p} /></td>
                  <td className="px-4 py-2.5 text-right text-[13px] text-gray-600 whitespace-nowrap tabular-nums">{fmtDate(p.created_at.slice(0, 10))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {view === "list" && rows && shown.length > 0 && (
          <div className="px-4 py-2.5 border-t border-gray-100 text-[13px] text-gray-600 tabular-nums">
            {shown.length} of {all.length} partners
          </div>
        )}
      </div>

      {adding && (
        <AddPartner
          onClose={() => setAdding(false)}
          onDone={(name) => {
            setAdding(false);
            setReload((n) => n + 1);
            say(`${name} added as a partner.`);
          }}
        />
      )}
      {toast}
    </>
  );
}

function Badge({ n, red }) {
  return <span className={`min-w-5 h-5 px-1.5 rounded-full text-[11px] font-bold flex items-center justify-center tabular-nums ${red ? "bg-red-500 text-white" : "bg-gold-400 text-navy-950"}`}>{n}</span>;
}

// Marg names come in capitals: "D D PHARMA JAMMU" → "D D Pharma Jammu"
function nice(s) {
  if (!s) return s;
  if (s !== s.toUpperCase()) return s;
  return s.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase());
}

// GST and licences in one cell: what's uploaded and where it stands
function DocsCell({ p }) {
  const gst = p.doc_summary?.gst;
  const lic = p.doc_summary?.licenses || [];
  if (!gst?.uploaded && !lic.length) return <span className="text-[13px] text-gray-400">None uploaded</span>;
  const all = [gst?.uploaded ? { label: "GST", status: gst.status } : null, ...lic].filter(Boolean);
  const n = (s) => all.filter((d) => d.status === s).length;
  const title = all.map((d) => `${d.label}: ${d.status}`).join(", ");
  return (
    <div className="flex flex-wrap gap-1" title={title}>
      {n("pending") > 0 && <Pill tone="amber" icon={FileWarning}>{n("pending")} to check</Pill>}
      {n("verified") > 0 && <Pill tone="green" icon={FileCheck2}>{n("verified")} verified</Pill>}
      {n("rejected") > 0 && <Pill tone="red" icon={X}>{n("rejected")} rejected</Pill>}
    </div>
  );
}

function Pill({ tone, icon: Icon, children }) {
  const t = { amber: "bg-amber-50 text-amber-800 ring-amber-200", green: "bg-emerald-50 text-emerald-700 ring-emerald-200", red: "bg-red-50 text-red-700 ring-red-200" }[tone];
  return (
    <span className={`inline-flex items-center gap-1 h-6 px-2 rounded-full ring-1 ring-inset text-[12px] font-medium ${t}`}>
      <Icon className="size-3" /> {children}
    </span>
  );
}

// ---- add partner --------------------------------------------------------------

const BLANK = { username: "", phone_number: "", password: "", pincode: "", city: "", state: "" };

function AddPartner({ onClose, onDone }) {
  const [f, setF] = useState(BLANK);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [looking, setLooking] = useState(false);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));

  // city and state from the pincode, as it's typed
  useEffect(() => {
    if (!/^\d{6}$/.test(f.pincode)) return;
    let off = false;
    const t = setTimeout(() => {
      setLooking(true);
      apiFetch(`/admin/geocode/pincode?pincode=${f.pincode}`)
        .then((r) => !off && r?.found && setF((x) => ({ ...x, city: r.city || x.city, state: r.state || x.state })))
        .catch(() => {})
        .finally(() => !off && setLooking(false));
    }, 400);
    return () => {
      off = true;
      clearTimeout(t);
    };
  }, [f.pincode]);

  const ok = f.username.trim() && f.phone_number.trim() && isPasswordValid(f.password);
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
          role: "partner",
          pincode: f.pincode || undefined,
          city: f.city || undefined,
          state: f.state || undefined,
        }),
      });
      onDone(f.username.trim() || f.phone_number.trim());
    } catch (e) {
      setErr(e.message || "Could not add the partner");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-navy-950/30" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <aside className="w-full max-w-md h-full bg-paper shadow-2xl flex flex-col">
        <header className="px-5 py-4 bg-white border-b border-stone-200 flex items-center justify-between">
          <div>
            <h3 className="text-[17px] font-semibold text-gray-900">Add a partner</h3>
            <p className="text-[13px] text-gray-500">They log in to the app with this phone number and password.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg text-gray-400 hover:text-gray-800 hover:bg-gray-100"><X className="size-5" /></button>
        </header>
        <div className="flex-1 overflow-y-auto p-5">
          <Field label="Name"><input value={f.username} onChange={set("username")} autoFocus placeholder="Shop or partner name" className={inputCls} /></Field>
          <Field label="Phone number"><input value={f.phone_number} onChange={set("phone_number")} inputMode="tel" placeholder="9876543210" className={`${inputCls} tabular-nums`} /></Field>
          <Field label="Password" hint="You can see it later on the partner's page.">
            <input value={f.password} onChange={set("password")} placeholder="Set a password" className={`${inputCls} font-mono`} />
            <PasswordRules password={f.password} />
          </Field>
          <Field label="Pincode" hint={looking ? "Finding the city…" : "Puts them on the partner map, and fills in the city and state."}>
            <input value={f.pincode} onChange={set("pincode")} maxLength={6} inputMode="numeric" placeholder="110001" className={`${inputCls} tabular-nums`} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="City"><input value={f.city} onChange={set("city")} className={inputCls} /></Field>
            <Field label="State"><input value={f.state} onChange={set("state")} className={inputCls} /></Field>
          </div>
          {err && <p className="text-[14px] text-red-600">{err}</p>}
        </div>
        <footer className="px-5 py-3 bg-white border-t border-stone-200 flex justify-end gap-2">
          <Btn onClick={onClose} disabled={busy}>Cancel</Btn>
          <Btn variant="primary" icon={CircleCheck} busy={busy} disabled={!ok} onClick={save}>Add partner</Btn>
        </footer>
      </aside>
    </div>
  );
}
