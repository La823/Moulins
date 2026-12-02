"use client";

// A partner's page. The navy band names them (phone, place, Marg RID) and
// holds the tabs:
//   Overview        — app use, orders, cart and documents at a glance; contact
//                     details edited in place (pencil → Save); login (password
//                     shown on request, changed, sent by email); partner type
//                     and Marg RID; sign-up steps; delete, tucked at the bottom
//   Documents       — licences and GST: add one, check it on the portal,
//                     approve or reject
//   Orders & cart   — every order (opens it) and what's in their cart
//   Payments        — what they paid from the app; verify or reject (payments_view)
//   Products        — their third-party catalogue and hidden/exclusive products
//   Activity        — staff assigned, meetings & requests, account ledger
//   Bills & reports — their Marg bills (partner_bills_view)
// ?tab= keeps the tab in the address. Backend: /admin/partners/{id} and its
// sub-routes (password, phone, email, address, pincode, rid, customer-type,
// special-tile-image, send-email, send-log, cart, verify-document).

import { Suspense, useCallback, useEffect, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft, BadgeCheck, IndianRupee, Check, CircleAlert, ClipboardList, Eye, EyeOff, FileText, FileWarning, Hourglass, ImagePlus, KeyRound, Mail, MapPin, Pencil,
  MoreHorizontal, Phone, Pill, ScanSearch, TriangleAlert, ShoppingCart, Smartphone, Sparkles, Trash2, UserRound, Users, X,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { useBreadcrumbTitle } from "@/components/admin/Breadcrumbs";
import PageHeader, { bandGhostBtn, bandIconBtn } from "@/components/admin/ui/PageHeader";
import { Btn, Empty, Popover, Segmented, StatCard, StatusBadge, cardCls, inputCls, thCls, useToast } from "@/components/admin/ui/kit";
import { ORDER_STATUS } from "@/components/admin/orders/status";
import AddPartnerDocument from "@/components/admin/AddPartnerDocument";
import UserMeetingsRequests from "@/components/admin/UserMeetingsRequests";
import AssignmentPanel from "@/components/admin/AssignmentPanel";
import LedgerPanel from "@/components/admin/LedgerPanel";
import MargPartnerBills from "@/components/admin/MargPartnerBills";
import PasswordRules, { isPasswordValid } from "@/components/admin/PasswordRules";
import SpecialProductsPanel from "@/components/admin/SpecialProductsPanel";
import PartnerVisibility from "@/components/admin/partners/PartnerVisibility";
import PaymentsList from "@/components/admin/partners/PaymentsList";
import { GstVerifyModal, DlVerifyModal, ScrapedDetails } from "@/components/shared/DocVerifyModals";
import { ago, fmtDate, fmtDateLong, fmtWhen } from "@/lib/format";

const LICENCE_TYPES = ["LICENSE", "LICENSE_20B", "LICENSE_21B", "DRUG_LICENSE"];
const isLicence = (d) => LICENCE_TYPES.includes(d.doc_type) || d.doc_type.startsWith("LICENSE_");
const docName = (d) => (d.doc_type === "GST" ? "GST certificate" : d.license_label ? `Drug licence (${d.license_label})` : "Drug licence");
const docState = (d) => (d.is_verified ? "verified" : d.rejection_reason ? "rejected" : "pending");

// Marg names come in capitals: "D D PHARMA JAMMU" → "D D Pharma Jammu"
const nice = (s) => (!s || s !== s.toUpperCase() ? s : s.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase()));

export default function Page() {
  return (
    <Suspense fallback={null}>
      <PartnerProfile />
    </Suspense>
  );
}

function PartnerProfile() {
  const { id } = useParams();
  const router = useRouter();
  const params = useSearchParams();
  const { user } = useAuth();
  const can = (k) => user?.role === "admin" || (user?.permissions || []).includes(k);
  const canCreds = can("partners_credentials");
  const canEdit = can("partners_edit");
  const canBills = can("partner_bills_view");
  const canDelete = can("partners_delete");
  const canPayments = can("payments_view");

  const [partner, setPartner] = useState(null);
  const [missing, setMissing] = useState(false);
  const [cart, setCart] = useState(null);
  const [sendLog, setSendLog] = useState([]);
  const [tab, setTabRaw] = useState(params.get("tab") || "overview");
  const [deleting, setDeleting] = useState(false);
  const [toast, say] = useToast();
  useBreadcrumbTitle(partner ? nice(partner.username) || partner.phone_number : null);

  const reload = useCallback(
    () =>
      apiFetch(`/admin/partners/${id}`)
        .then(setPartner)
        .catch(() => setMissing(true)),
    [id],
  );
  const loadSendLog = useCallback(() => apiFetch(`/admin/partners/${id}/send-log`).then((d) => setSendLog(d.entries || [])).catch(() => {}), [id]);
  useEffect(() => {
    reload();
    loadSendLog();
    apiFetch(`/admin/partners/${id}/cart`).then((d) => setCart(d.items || [])).catch(() => setCart([]));
  }, [id, reload, loadSendLog]);

  const setTab = (k) => {
    setTabRaw(k);
    const u = new URL(window.location.href);
    if (k === "overview") u.searchParams.delete("tab");
    else u.searchParams.set("tab", k);
    window.history.replaceState(window.history.state, "", u);
  };

  // one PUT to a partner sub-route; patch the page on success
  const save = async (path, body, patch, msg = "Saved.") => {
    try {
      await apiFetch(`/admin/partners/${id}/${path}`, { method: "PUT", body: JSON.stringify(body) });
      setPartner((p) => ({ ...p, ...patch }));
      say(msg);
      return true;
    } catch (e) {
      say(e.message || "Could not save it", true);
      return false;
    }
  };

  if (missing)
    return (
      <div className={cardCls}>
        <Empty icon={UserRound} title="Partner not found">
          <Link href="/panel/users" className="text-indigo-700 font-medium">Back to partners</Link>
        </Empty>
      </div>
    );
  if (!partner)
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-40 rounded-2xl bg-navy-900/80" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">{[0, 1, 2, 3].map((i) => <div key={i} className={`${cardCls} h-20`} />)}</div>
        <div className={`${cardCls} h-64`} />
      </div>
    );

  const orders = partner.orders || [];
  const documents = partner.documents || [];
  const toCheck = documents.filter((d) => docState(d) === "pending").length;
  const special = (partner.customer_type || "normal") === "special";
  const place = [nice(partner.city), nice(partner.state)].filter(Boolean).join(", ");

  const TABS = [
    { k: "overview", label: "Overview", icon: UserRound },
    { k: "documents", label: "Documents", icon: FileText, count: toCheck },
    { k: "orders", label: "Orders & cart", icon: ClipboardList, count: orders.length },
    ...(canPayments ? [{ k: "payments", label: "Payments", icon: IndianRupee }] : []),
    { k: "products", label: "Products", icon: Pill },
    { k: "activity", label: "Activity", icon: Users },
    ...(canBills ? [{ k: "bills", label: "Bills & reports", icon: FileText }] : []),
  ];
  const active = TABS.some((t) => t.k === tab) ? tab : "overview";

  return (
    <>
      <PageHeader
        above={
          <Link href="/panel/users" className="inline-flex items-center gap-1 h-7 text-[13px] font-medium text-white/60 hover:text-white">
            <ArrowLeft className="size-3.5" /> Partners
          </Link>
        }
        icon={UserRound}
        title={nice(partner.username) || "No name"}
        subtitle={
          <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="inline-flex items-center gap-1 tabular-nums"><Phone className="size-3.5" /> {partner.phone_number}</span>
            {place && <span className="inline-flex items-center gap-1"><MapPin className="size-3.5" /> {place}</span>}
            {partner.rid && <span className="tabular-nums">Marg RID {partner.rid}</span>}
            {special && <span className="inline-flex items-center gap-1 text-gold-300"><Sparkles className="size-3.5" /> Third party</span>}
          </span>
        }
        actions={
          <>
            <a href={`tel:${partner.phone_number}`} className={bandGhostBtn(false)}>
              <Phone className="size-4" /> Call
            </a>
            {canDelete && (
              <Popover align="right" width="w-64" button={({ toggle }) => (
                <button type="button" onClick={toggle} aria-label="More" className={bandIconBtn(false)}><MoreHorizontal className="size-[18px]" /></button>
              )}>
                {({ close }) => (
                  <div className="-m-1.5 text-[14px]">
                    <button type="button" onClick={() => { close(); setDeleting(true); }}
                      className="w-full flex items-center gap-2 px-2.5 py-2 rounded-md text-red-600 hover:bg-red-50">
                      <Trash2 className="size-4" /> Delete this partner…
                    </button>
                    <p className="px-2.5 pt-1 pb-1.5 text-[11px] text-gray-400 font-mono break-all">ID {partner.id}</p>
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

      {active === "overview" && (
        <Overview
          partner={partner} setPartner={setPartner} reload={reload} save={save} say={say}
          cart={cart} orders={orders} documents={documents} toCheck={toCheck} setTab={setTab}
          canCreds={canCreds} sendLog={sendLog} loadSendLog={loadSendLog}
        />
      )}
      {active === "documents" && <Documents partner={partner} documents={documents} reload={reload} canEdit={canEdit} say={say} />}
      {active === "orders" && <OrdersAndCart orders={orders} cart={cart} router={router} />}
      {active === "products" && (
        <div className="space-y-5">
          {special ? (
            <SpecialProductsPanel customerId={partner.id} />
          ) : (
            <div className={`${cardCls} px-5 py-4 text-[14px] text-gray-600`}>
              A normal partner sees the regular catalogue. Make them <span className="font-medium text-gray-900">Third party</span> on the Overview tab to give them their own catalogue.
            </div>
          )}
          {partner.role === "partner" && (
            <div>
              <div className="mb-3 flex items-baseline justify-between gap-3">
                <h3 className="text-[17px] font-semibold text-gray-900">Which products they see</h3>
                <Link href={`/panel/products/visibility?partner=${partner.id}`} className="text-[13px] font-medium text-indigo-700 hover:underline">All partners&apos; visibility →</Link>
              </div>
              <PartnerVisibility partnerId={partner.id} partnerName={nice(partner.username)} say={say} />
            </div>
          )}
        </div>
      )}
      {active === "payments" && canPayments && <PaymentsList userId={partner.id} say={say} />}
      {active === "activity" && (
        <div className="grid gap-5 lg:grid-cols-2 items-start [&>.mt-5]:mt-0">
          <AssignmentPanel mode="client" userId={partner.id} />
          <LedgerPanel partnerId={partner.id} />
          <div className={`${cardCls} p-5 lg:col-span-2`}><UserMeetingsRequests userId={partner.id} /></div>
        </div>
      )}
      {active === "bills" && canBills && <MargPartnerBills partnerId={partner.id} partnerName={partner.username} />}

      {deleting && <DeletePartner partner={partner} onClose={() => setDeleting(false)} onDeleted={() => router.push("/panel/users")} />}
      {toast}
    </>
  );
}

// Deleting asks for the word "delete" typed out, so it can't happen by a
// stray click.
function DeletePartner({ partner, onClose, onDeleted }) {
  const [word, setWord] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const ok = word.trim().toLowerCase() === "delete";
  const go = async () => {
    if (!ok) return;
    setBusy(true);
    setErr("");
    try {
      await apiFetch(`/admin/partners/${partner.id}`, { method: "DELETE" });
      onDeleted();
    } catch (e) {
      setErr(e.message || "Could not delete the partner");
      setBusy(false);
    }
  };
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-navy-950/50" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl p-5">
        <div className="flex items-start gap-3">
          <span className="size-10 shrink-0 rounded-full bg-red-50 text-red-600 flex items-center justify-center"><TriangleAlert className="size-5" /></span>
          <div className="min-w-0">
            <h3 className="text-[17px] font-semibold text-gray-900">Delete {nice(partner.username) || partner.phone_number}?</h3>
            <p className="text-[14px] text-gray-600 mt-1">Their account and everything linked to it are deleted for good. They can&apos;t log in again, and this can&apos;t be undone.</p>
          </div>
        </div>
        <label className="block mt-4">
          <span className="block text-[13px] text-gray-700 mb-1.5">Type <span className="font-mono font-semibold text-red-600">delete</span> to confirm</span>
          <input value={word} onChange={(e) => setWord(e.target.value)} autoFocus autoComplete="off" spellCheck={false}
            onKeyDown={(e) => { if (e.key === "Enter") go(); if (e.key === "Escape" && !busy) onClose(); }}
            className={`${inputCls} font-mono ${ok ? "!border-red-400 focus:!ring-red-100" : ""}`} placeholder="delete" />
        </label>
        {err && <p className="mt-2 text-[13px] text-red-600">{err}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <Btn onClick={onClose} disabled={busy}>Keep the partner</Btn>
          <button type="button" onClick={go} disabled={!ok || busy}
            className="h-10 inline-flex items-center gap-2 px-4 rounded-lg text-[14px] font-semibold bg-red-600 text-white hover:bg-red-700 disabled:opacity-40 disabled:cursor-not-allowed">
            <Trash2 className="size-4" /> {busy ? "Deleting…" : "Delete partner"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ---- overview -------------------------------------------------------------------

function Overview({ partner, setPartner, reload, save, say, cart, orders, documents, toCheck, setTab, canCreds, sendLog, loadSendLog }) {
  const id = partner.id;
  const special = (partner.customer_type || "normal") === "special";
  const verified = documents.filter((d) => d.is_verified).length;
  const lastOrder = orders[0];


  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard icon={Smartphone} tone={partner.last_login_at ? "sky" : "gray"} label="App"
          value={partner.last_login_at ? ago(partner.last_login_at) : "Never"} sub={partner.last_login_at ? "last logged in" : "hasn't logged in yet"} />
        <StatCard icon={ClipboardList} tone="indigo" label="Orders" value={orders.length}
          sub={lastOrder ? `last ${fmtDate(lastOrder.created_at.slice(0, 10))}` : "none yet"} onClick={() => setTab("orders")} />
        <StatCard icon={ShoppingCart} tone="gray" label="In the cart" value={cart == null ? "…" : cart.length}
          sub={cart?.length ? `${cart.reduce((t, i) => t + i.quantity, 0)} units` : "empty"} onClick={() => setTab("orders")} />
        <StatCard icon={toCheck ? FileWarning : BadgeCheck} tone={toCheck ? "amber" : "gray"} label="Documents"
          value={documents.length ? `${verified} of ${documents.length}` : "None"} sub={toCheck ? `${toCheck} to check` : documents.length ? "verified" : "not uploaded"} onClick={() => setTab("documents")} />
      </div>

      <div className="grid gap-5 lg:grid-cols-3 items-start">
        <div className="lg:col-span-2 space-y-5">
          <Section title="Contact & address">
            <EditRow label="Phone" hint="Also what they log in with." value={partner.phone_number} mono canEdit={canCreds}
              onSave={(v) => (v.trim() ? save("phone", { phone_number: v.trim() }, { phone_number: v.trim() }, "Phone saved. They log in with it now.") : (say("A phone number is needed", true), false))} />
            <EditRow label="Email" value={partner.email} empty="Not set" canEdit={canCreds} type="email"
              onSave={(v) => save("email", { email: v.trim() }, { email: v.trim() || null }, "Email saved.")} />
            <EditRow label="Pincode" value={partner.pincode} empty="Not set — they're not on the map" display={partner.pincode ? `${partner.pincode}${partner.city || partner.state ? ` · ${[nice(partner.city), nice(partner.state)].filter(Boolean).join(", ")}` : ""}` : null}
              hint="Sets the city, state and their place on the partner map." inputMode="numeric"
              onSave={async (v) => { const ok = await save("pincode", { pincode: v.trim() }, { pincode: v.trim() || null }, "Pincode saved."); if (ok) reload(); return ok; }} />
            <EditRow label="Billing address" value={partner.billing_address} empty="Not set" multiline
              onSave={(v) => save("address", { billing_address: v, shipping_address: partner.shipping_address || "" }, { billing_address: v || null }, "Billing address saved.")} />
            <EditRow label="Shipping address" value={partner.shipping_address} empty="Not set" multiline
              display={partner.shipping_address && partner.shipping_address === partner.billing_address ? "Same as billing" : null}
              onSave={(v) => save("address", { billing_address: partner.billing_address || "", shipping_address: v }, { shipping_address: v || null }, "Shipping address saved.")} />
          </Section>

          <Section title="Account">
            <Row label="Partner type" hint={special ? "Has their own private catalogue (Products tab)." : "Sees the regular catalogue."}>
              <Segmented size="sm" value={partner.customer_type || "normal"}
                onChange={(v) => v !== (partner.customer_type || "normal") && save("customer-type", { customer_type: v }, { customer_type: v }, v === "special" ? "Now a third-party partner." : "Now a normal partner.")}
                options={[["normal", "Normal"], ["special", "Third party"]]} />
            </Row>
            {special && <TileImage partner={partner} setPartner={setPartner} say={say} />}
            <EditRow label="Marg RID" value={partner.rid} empty="Not linked" mono hint="Links them to their Marg ledger account; find it under Partners › Marg parties."
              onSave={(v) => save("rid", { rid: v.trim() }, { rid: v.trim() || null }, "Marg RID saved.")} />
            <Row label="Joined"><span className="text-[14px] text-gray-900">{fmtDateLong(partner.created_at.slice(0, 10))}</span></Row>
            <Row label="Last logged in"><span className="text-[14px] text-gray-900">{partner.last_login_at ? fmtWhen(partner.last_login_at) : "Never"}</span></Row>
          </Section>
        </div>

        <div className="space-y-5">
          <Login partner={partner} setPartner={setPartner} canCreds={canCreds} say={say} sendLog={sendLog} loadSendLog={loadSendLog} />
          <SignUpSteps partner={partner} documents={documents} />
        </div>
      </div>
    </div>
  );
}

function Section({ title, children, actions }) {
  return (
    <section className={cardCls}>
      <header className="flex items-center justify-between px-5 pt-4 pb-1">
        <h3 className="text-[15px] font-semibold text-gray-900">{title}</h3>
        {actions}
      </header>
      <div className="divide-y divide-gray-100 px-5 pb-2">{children}</div>
    </section>
  );
}

function Row({ label, hint, children }) {
  return (
    <div className="py-3 grid sm:grid-cols-[10rem_minmax(0,1fr)] gap-x-4 gap-y-1 items-start">
      <div className="text-[13px] font-medium text-gray-500 pt-1">{label}</div>
      <div>
        {children}
        {hint && <p className="text-[12px] text-gray-500 mt-1">{hint}</p>}
      </div>
    </div>
  );
}

// a value with a pencil: click it to change it in place
function EditRow({ label, value, display, empty = "—", hint, mono, multiline, type = "text", inputMode, canEdit = true, onSave }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const start = () => {
    setDraft(value || "");
    setEditing(true);
  };
  const done = async () => {
    setBusy(true);
    const ok = await onSave(draft);
    setBusy(false);
    if (ok !== false) setEditing(false);
  };
  const Input = multiline ? "textarea" : "input";
  return (
    <Row label={label} hint={editing ? hint : null}>
      {editing ? (
        <div className="space-y-2">
          <Input value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus type={multiline ? undefined : type} inputMode={inputMode} rows={multiline ? 3 : undefined}
            onKeyDown={(e) => { if (e.key === "Escape") setEditing(false); if (e.key === "Enter" && !multiline) done(); }}
            className={`${inputCls} ${multiline ? "h-auto py-2" : ""} ${mono ? "font-mono tabular-nums" : ""}`} />
          <div className="flex gap-2">
            <Btn size="sm" variant="primary" icon={Check} busy={busy} onClick={done}>Save</Btn>
            <Btn size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Btn>
          </div>
        </div>
      ) : (
        <div className="group flex items-start justify-between gap-3">
          <span className={`text-[14px] whitespace-pre-wrap break-words ${value ? "text-gray-900" : "text-gray-400"} ${mono ? "font-mono tabular-nums" : ""}`}>
            {display || value || empty}
          </span>
          {canEdit && (
            <button type="button" onClick={start} aria-label={`Change ${label.toLowerCase()}`}
              className="shrink-0 p-1.5 -m-1 rounded-lg text-gray-400 hover:text-gray-900 hover:bg-gray-100 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100">
              <Pencil className="size-4" />
            </button>
          )}
        </div>
      )}
      {!editing && hint && !value && <p className="text-[12px] text-gray-500 mt-1">{hint}</p>}
    </Row>
  );
}

// the picture on a third-party partner's "Special" tile in the app
function TileImage({ partner, setPartner, say }) {
  const [busy, setBusy] = useState(false);
  const id = partner.id;
  const upload = async (file) => {
    if (!file) return;
    setBusy(true);
    try {
      const { upload_url, key } = await apiFetch("/admin/partners/special-tile-upload-url", { method: "POST", body: JSON.stringify({ customer_id: id, filename: file.name }) });
      await fetch(upload_url, { method: "PUT", body: file, headers: { "Content-Type": file.type } });
      await apiFetch(`/admin/partners/${id}/special-tile-image`, { method: "PUT", body: JSON.stringify({ image_key: key }) });
      setPartner(await apiFetch(`/admin/partners/${id}`));
      say("Tile picture saved.");
    } catch (e) {
      say(e.message || "Could not upload it", true);
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    setBusy(true);
    try {
      await apiFetch(`/admin/partners/${id}/special-tile-image`, { method: "PUT", body: JSON.stringify({ image_key: "" }) });
      setPartner((p) => ({ ...p, special_tile_image_url: "" }));
    } catch (e) {
      say(e.message || "Could not remove it", true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Row label="Tile picture" hint="Shown on their own products tile in the app.">
      <div className="flex items-center gap-3">
        {partner.special_tile_image_url && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={partner.special_tile_image_url} alt="" className="size-14 rounded-lg object-cover ring-1 ring-gray-200" />
        )}
        <label className={`h-8 inline-flex items-center gap-1.5 px-2.5 rounded-lg border border-gray-300 bg-white text-[13px] font-medium text-gray-800 hover:bg-gray-50 cursor-pointer ${busy ? "opacity-50 pointer-events-none" : ""}`}>
          <ImagePlus className="size-4" /> {busy ? "Uploading…" : partner.special_tile_image_url ? "Replace" : "Upload"}
          <input type="file" accept="image/*" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
        </label>
        {partner.special_tile_image_url && <Btn size="sm" variant="ghost" disabled={busy} onClick={remove}>Remove</Btn>}
      </div>
    </Row>
  );
}

function Login({ partner, setPartner, canCreds, say, sendLog, loadSendLog }) {
  const [show, setShow] = useState(false);
  const [editing, setEditing] = useState(false);
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const sent = sendLog.find((e) => e.template_key === "partner_welcome_credentials");

  const savePw = async () => {
    setBusy(true);
    try {
      await apiFetch(`/admin/partners/${partner.id}/password`, { method: "PUT", body: JSON.stringify({ password: pw }) });
      setPartner((p) => ({ ...p, plain_password: pw }));
      setEditing(false);
      setPw("");
      say("Password changed.");
    } catch (e) {
      say(e.message || "Could not change it", true);
    } finally {
      setBusy(false);
    }
  };
  const sendEmail = async () => {
    setSending(true);
    try {
      await apiFetch(`/admin/partners/${partner.id}/send-email/partner_welcome_credentials`, { method: "POST" });
      say(`Login details emailed to ${partner.email}.`);
      loadSendLog();
    } catch (e) {
      say(e.message || "Could not send it", true);
    } finally {
      setSending(false);
    }
  };

  return (
    <section className={`${cardCls} p-5`}>
      <h3 className="text-[15px] font-semibold text-gray-900 flex items-center gap-2"><KeyRound className="size-4 text-gray-400" /> App login</h3>
      <dl className="mt-3 space-y-3">
        <div>
          <dt className="text-[12px] font-medium text-gray-500">Phone</dt>
          <dd className="text-[15px] font-mono tabular-nums text-gray-900">{partner.phone_number}</dd>
        </div>
        <div>
          <dt className="text-[12px] font-medium text-gray-500">Password</dt>
          {editing ? (
            <dd className="mt-1 space-y-2">
              <input value={pw} onChange={(e) => setPw(e.target.value)} autoFocus placeholder="New password" className={`${inputCls} font-mono`} />
              <PasswordRules password={pw} />
              <div className="flex gap-2">
                <Btn size="sm" variant="primary" busy={busy} disabled={!isPasswordValid(pw)} onClick={savePw}>Save</Btn>
                <Btn size="sm" variant="ghost" onClick={() => { setEditing(false); setPw(""); }}>Cancel</Btn>
              </div>
            </dd>
          ) : (
            <dd className="flex items-center justify-between gap-2">
              <span className="text-[15px] font-mono text-gray-900">{show ? partner.plain_password || "Not available" : "••••••••••"}</span>
              <span className="flex gap-0.5">
                <button type="button" onClick={() => setShow(!show)} aria-label={show ? "Hide password" : "Show password"} className="p-1.5 rounded-lg text-gray-400 hover:text-gray-900 hover:bg-gray-100">
                  {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
                {canCreds && (
                  <button type="button" onClick={() => setEditing(true)} aria-label="Change password" className="p-1.5 rounded-lg text-gray-400 hover:text-gray-900 hover:bg-gray-100">
                    <Pencil className="size-4" />
                  </button>
                )}
              </span>
            </dd>
          )}
        </div>
      </dl>
      <div className="mt-4 pt-4 border-t border-gray-100">
        <Btn size="sm" icon={Mail} busy={sending} disabled={!partner.email} onClick={sendEmail} className="w-full">Email them their login details</Btn>
        <p className="mt-1.5 text-[12px] text-gray-500">
          {!partner.email ? "Add an email under Contact first." : sent ? <span className="inline-flex items-center gap-1 text-emerald-700"><Check className="size-3.5" /> Sent {fmtWhen(sent.sent_at)}</span> : `Goes to ${partner.email}.`}
        </p>
      </div>
    </section>
  );
}

function SignUpSteps({ partner, documents }) {
  const lic = documents.find((d) => isLicence(d) && d.is_verified) || documents.find(isLicence);
  const gst = documents.find((d) => d.doc_type === "GST");
  const steps = [
    { label: "Account made", done: true },
    { label: "Drug licence", doc: lic, reached: (partner.onboarding_step || 1) >= 2 },
    { label: "GST certificate", doc: gst, reached: (partner.onboarding_step || 1) >= 3 },
  ];
  return (
    <section className={`${cardCls} p-5`}>
      <h3 className="text-[15px] font-semibold text-gray-900">Sign-up steps</h3>
      <ol className="mt-3 space-y-2.5">
        {steps.map((s, i) => {
          const st = s.done ? "verified" : s.doc ? docState(s.doc) : null;
          const tone = { verified: "bg-emerald-500 text-white", pending: "bg-amber-400 text-white", rejected: "bg-red-500 text-white" }[st] || "bg-gray-100 text-gray-500";
          return (
            <li key={s.label} className="flex items-center gap-3">
              <span className={`size-7 shrink-0 rounded-full flex items-center justify-center text-[12px] font-bold ${tone}`}>
                {st === "verified" ? <Check className="size-4" strokeWidth={3} /> : st === "pending" ? <Hourglass className="size-3.5" /> : st === "rejected" ? <X className="size-4" /> : i + 1}
              </span>
              <span className="min-w-0">
                <span className="block text-[14px] text-gray-900">{s.label}</span>
                <span className="block text-[12px] text-gray-500">
                  {s.done ? "Done" : st === "verified" ? "Verified" : st === "pending" ? "Uploaded, to check" : st === "rejected" ? "Rejected" : "Not uploaded"}
                </span>
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

// ---- documents ------------------------------------------------------------------

function Documents({ partner, documents, reload, canEdit, say }) {
  const [busy, setBusy] = useState(null);
  const [rejecting, setRejecting] = useState(null);
  const [reason, setReason] = useState("");
  const [checking, setChecking] = useState(null);

  const verify = async (doc, ok, why) => {
    setBusy(doc.id);
    try {
      await apiFetch("/admin/partners/verify-document", { method: "POST", body: JSON.stringify({ doc_id: doc.id, is_verified: ok, rejection_reason: why || null }) });
      await reload();
      setRejecting(null);
      setReason("");
      say(ok ? `${docName(doc)} approved.` : why === "Needs re-verification" ? "Verification taken back." : `${docName(doc)} rejected.`);
    } catch (e) {
      say(e.message || "Could not save it", true);
    } finally {
      setBusy(null);
    }
  };

  const TONE = {
    verified: ["bg-emerald-50 text-emerald-700 ring-emerald-200", BadgeCheck, "Verified"],
    pending: ["bg-amber-50 text-amber-800 ring-amber-200", Hourglass, "To check"],
    rejected: ["bg-red-50 text-red-700 ring-red-200", CircleAlert, "Rejected"],
  };

  return (
    <div className="space-y-5 max-w-4xl">
      {canEdit && (
        <div className={`${cardCls} p-5 [&>div]:!border-0 [&>div]:!p-0 [&>div]:!bg-transparent`}>
          <AddPartnerDocument partnerId={partner.id} onAdded={reload} />
        </div>
      )}
      {documents.length === 0 ? (
        <div className={cardCls}><Empty icon={FileText} title="No documents yet">They upload their drug licence and GST in the app, or you can add them here.</Empty></div>
      ) : (
        documents.map((doc) => {
          const st = docState(doc);
          const [tone, Icon, word] = TONE[st];
          return (
            <section key={doc.id} className={`${cardCls} p-5`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-[16px] font-semibold text-gray-900">{docName(doc)}</h3>
                  <p className="text-[13px] text-gray-600 mt-0.5">
                    {doc.doc_number ? <span className="font-mono tabular-nums">{doc.doc_number}</span> : "No number"}
                    {doc.expiry_date && <> · expires {fmtDate(doc.expiry_date.slice(0, 10))}</>}
                    <span className="text-gray-400"> · added {fmtDate(doc.created_at.slice(0, 10))}</span>
                  </p>
                </div>
                <span className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-full ring-1 ring-inset text-[13px] font-medium ${tone}`}><Icon className="size-3.5" /> {word}</span>
              </div>

              {(doc.scraped_data || doc.legal_name || doc.address || doc.status || doc.tech_person_name) && (
                <div className="mt-3 rounded-lg bg-gray-50 ring-1 ring-inset ring-gray-100 px-3 py-2 text-[13px] text-gray-700 space-y-0.5">
                  {doc.scraped_data ? (
                    <ScrapedDetails data={doc.scraped_data} />
                  ) : (
                    <>
                      {doc.legal_name && <p><span className="font-medium">Name:</span> {doc.legal_name}</p>}
                      {doc.trade_name && <p><span className="font-medium">Trade name:</span> {doc.trade_name}</p>}
                      {doc.status && <p><span className="font-medium">Portal status:</span> {doc.status}</p>}
                      {doc.address && <p><span className="font-medium">Address:</span> {doc.address}</p>}
                      {doc.tech_person_name && <p><span className="font-medium">Technical person:</span> {doc.tech_person_name}</p>}
                    </>
                  )}
                </div>
              )}
              {doc.rejection_reason && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-[13px] text-red-700">Why it was rejected: {doc.rejection_reason}</p>}

              <div className="mt-4 flex flex-wrap items-center gap-2">
                {doc.photo_url && (
                  <a href={doc.photo_url} target="_blank" rel="noopener noreferrer" className="h-8 inline-flex items-center gap-1.5 px-2.5 rounded-lg border border-gray-300 bg-white text-[13px] font-medium text-gray-800 hover:bg-gray-50">
                    <Eye className="size-4" /> See the photo
                  </a>
                )}
                {doc.doc_number && <Btn size="sm" icon={ScanSearch} onClick={() => setChecking(doc)}>Check on the {isLicence(doc) ? "drug-licence" : "GST"} portal</Btn>}
                <span className="flex-1" />
                {st !== "verified" && rejecting !== doc.id && (
                  <>
                    <Btn size="sm" variant="danger" onClick={() => setRejecting(doc.id)}>Reject</Btn>
                    <Btn size="sm" variant="primary" icon={Check} busy={busy === doc.id} onClick={() => verify(doc, true)}>Approve</Btn>
                  </>
                )}
                {st === "verified" && <Btn size="sm" variant="ghost" busy={busy === doc.id} onClick={() => verify(doc, false, "Needs re-verification")}>Take back verification</Btn>}
              </div>
              {rejecting === doc.id && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <input value={reason} onChange={(e) => setReason(e.target.value)} autoFocus placeholder="Why? They see this in the app" className={`${inputCls} flex-1 min-w-64`}
                    onKeyDown={(e) => e.key === "Enter" && reason.trim() && verify(doc, false, reason.trim())} />
                  <Btn variant="ghost" onClick={() => { setRejecting(null); setReason(""); }}>Cancel</Btn>
                  <Btn variant="danger" busy={busy === doc.id} disabled={!reason.trim()} onClick={() => verify(doc, false, reason.trim())}>Reject</Btn>
                </div>
              )}
            </section>
          );
        })
      )}
      {checking &&
        (checking.doc_type === "GST" ? (
          <GstVerifyModal gstin={checking.doc_number} onClose={() => setChecking(null)} />
        ) : (
          <DlVerifyModal licenseNo={checking.doc_number} onClose={() => setChecking(null)} />
        ))}
    </div>
  );
}

// ---- orders & cart ----------------------------------------------------------------

function OrdersAndCart({ orders, cart, router }) {
  return (
    <div className="grid gap-5 lg:grid-cols-3 items-start">
      <section className={`${cardCls} lg:col-span-2 overflow-hidden`}>
        <header className="px-5 pt-4 pb-3 flex items-baseline justify-between">
          <h3 className="text-[15px] font-semibold text-gray-900">Orders</h3>
          <span className="text-[13px] text-gray-500 tabular-nums">{orders.length}</span>
        </header>
        {orders.length === 0 ? (
          <Empty icon={ClipboardList} title="No orders yet" />
        ) : (
          <table className="w-full text-[14px]">
            <thead className="bg-gray-50/80 border-y border-gray-200">
              <tr>
                <th className={`${thCls} text-left`}>Placed</th>
                <th className={`${thCls} text-left`}>Order</th>
                <th className={`${thCls} text-right`}>Items</th>
                <th className={`${thCls} text-left`}>Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {orders.map((o) => (
                <tr key={o.id} onClick={() => router.push(`/panel/orders/${o.id}`)} className="cursor-pointer hover:bg-gray-50/70">
                  <td className="px-4 py-2.5 whitespace-nowrap">
                    <div className="text-gray-900">{fmtDate(o.created_at.slice(0, 10))}</div>
                    <div className="text-[12px] text-gray-500">{ago(o.created_at)}</div>
                  </td>
                  <td className="px-4 py-2.5 font-mono text-[13px] text-gray-600">#{o.id.slice(0, 8)}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{o.item_count}</td>
                  <td className="px-4 py-2.5"><StatusBadge s={o.status} map={ORDER_STATUS} size="sm" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className={`${cardCls} overflow-hidden`}>
        <header className="px-5 pt-4 pb-3 flex items-baseline justify-between">
          <h3 className="text-[15px] font-semibold text-gray-900">In the cart</h3>
          <span className="text-[13px] text-gray-500 tabular-nums">{cart ? cart.length : ""}</span>
        </header>
        {cart == null ? (
          <div className="h-24 mx-5 mb-5 rounded-lg bg-gray-50 animate-pulse" />
        ) : cart.length === 0 ? (
          <Empty icon={ShoppingCart} title="The cart is empty" />
        ) : (
          <ul className="divide-y divide-gray-100 border-t border-gray-100">
            {cart.map((it) => (
              <li key={it.id}>
                <Link href={`/panel/products/${it.product_id}`} className="flex items-start justify-between gap-3 px-5 py-3 hover:bg-gray-50/70">
                  <span className="min-w-0">
                    <span className="block text-[14px] font-medium text-gray-900 truncate">{it.product_name}</span>
                    <span className="block text-[12px] text-gray-500">
                      {[it.pack_size, it.product_form].filter(Boolean).join(" · ")}
                      {!it.is_active && <span className="text-red-600"> · hidden</span>}
                      {it.stock <= 0 && <span className="text-red-600"> · out of stock</span>}
                    </span>
                  </span>
                  <span className="text-right shrink-0">
                    <span className="block text-[14px] font-semibold tabular-nums text-gray-900">× {it.quantity}</span>
                    <span className="block text-[12px] text-gray-500 tabular-nums">₹{it.price} each</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
