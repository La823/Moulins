"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors } from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  Copy, Crosshair, Eye, FileText, GripVertical, Hash, Landmark, Languages, Layers, Move, Pencil, Plus, Printer, RotateCw, ScanLine,
  Trash2, TriangleAlert, Wallet, X,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import Loader from "@/components/Loader";
import BankCounter from "@/components/admin/cheques/BankCounter";
import ChequeView from "@/components/admin/cheques/ChequeView";
import ChequesNav, { setTabInUrl, tabFromUrl } from "@/components/admin/cheques/ChequesNav";
import { useChequeEdit } from "@/components/admin/cheques/access";
import { Lock } from "lucide-react";
import WarpModal from "@/components/admin/cheques/WarpModal";
import InvoicePicker, { BATCH_KEY, OPEN_BATCH_KEY, PAY_KEY, linksTotal, outstanding, toLinks } from "@/components/admin/cheques/InvoicePicker";
import ManufacturerPicker from "@/components/admin/cheques/ManufacturerPicker";
import { Btn, Card, DateField, Empty, Field, IconBtn, Money, Popover, Segmented, inputCls, useToast } from "@/components/admin/cheques/ui";
import { fmtDate } from "@/lib/chequeFormat";
import {
  MM, BANKS, LABELS, PRESET_OPTIONS, SAMPLE, amountWords, fieldValues, makeProfile, toCents, today, upgradeLayout,
} from "@/lib/chequeWriter";

// Cheque writer (admin only): fill a cheque, see it on the bank's cheque
// image, and print it onto the real cheque. Bank layouts (field positions,
// words format, printer offsets, next cheque no.) are saved on the server
// (backend internal/cheques) so every admin has the same setup. Printing a
// cheque records it in the Cheque Register, linked to the bills it pays.
// Tabs: write, queue (the print queue), layout (behind ⚙ in the header,
// shared with the register: ChequesNav).

// The queue: kept on the server (GET /admin/cheques/queue). A queued cheque
// is already in the Cheque Register as Queued, with the bills it pays and
// its cheque number, taken from the cheque book counter (BankCounter) as it
// was queued; printing marks it Made. Cheque numbers all come from that
// counter: the writer suggests its next number, and a number typed by hand
// moves it on (backend internal/cheques/counter.go).
//
// The queue used to live in this browser's localStorage (BATCH_KEY); any
// cheques still there are moved to the server the next time the page opens.
const readBatch = () => {
  try {
    const b = JSON.parse(localStorage.getItem(BATCH_KEY) || "[]");
    return Array.isArray(b) ? b : [];
  } catch {
    return [];
  }
};

// A queued cheque from the server as the page's { id, form, links }.
const fromQueue = (x) => ({
  id: x.id,
  form: {
    no: x.cheque_no || "", date: x.payment_date || today(), payee: x.payee, partyCode: x.marg_party_code || null, manufacturerId: x.manufacturer_id || null,
    otherPayee: !x.manufacturer_id, amount: Number(x.amount).toFixed(2), acPayee: !!x.ac_payee, memo: x.memo || "",
  },
  links: (x.invoices || []).map((a) => ({ inv: a, amount: Math.abs(a.amount).toFixed(2), own: a.amount })),
});

// A cheque form as the register takes a queued cheque (POST, or PUT to edit).
// numbered: the form's number is kept; otherwise the server gives the
// cheque book's next free number (a new one) or leaves it as it is.
const queueBody = (f, ls, numbered = false) => ({
  method: "cheque", status: "queued", cheque_no: numbered && f.no.trim() ? f.no.trim() : null, payment_date: f.date || null, payee: f.payee.trim(),
  amount: toCents(f.amount) / 100, manufacturer_id: f.otherPayee ? null : f.manufacturerId, other_payee: !!f.otherPayee,
  marg_party_code: f.otherPayee ? f.partyCode || null : null, ac_payee: !!f.acPayee, memo: f.memo || "", invoices: toLinks(ls),
});

// The cheque book's next number to suggest: the first free one.
const bookNext = (c) => (c ? c.next_free || c.next_no || "" : "");

// What stops a cheque being printed, or "" when it is fine.
const chequeProblem = (f, links) => {
  if (!f.payee.trim()) return f.otherPayee ? "Enter a payee" : "Pick the manufacturer, or tick Other payee";
  if (!toCents(f.amount)) return "Enter a valid amount";
  if (linksTotal(links) > toCents(f.amount) / 100 + 0.005) return "The bills (less notes) come to more than the cheque";
  return "";
};

const ACTIVE_KEY = "cheques.active";
const VIEW_KEY = "cheques.view";
const ROT_KEY = "cheques.previewRot";
const TIPS_KEY = "cheques.printTipsSeen";
const SAVE_DELAY = 700;
const TABS = ["write", "queue", "layout"];

const fromServer = (s) => upgradeLayout({ ...s.data, id: s.id, name: s.name });
const toServer = (p) => {
  const { id: _id, name, ...data } = p;
  return { name, data };
};
const getPath = (o, path) => path.split(".").reduce((a, k) => a?.[k], o);
function setPath(o, path, val) {
  const ks = path.split("."), last = ks.pop();
  ks.reduce((a, k) => a[k], o)[last] = val;
}
const readStore = (k, d) => {
  try {
    return localStorage.getItem(k) ?? d;
  } catch {
    return d;
  }
};
const writeStore = (k, v) => {
  try {
    localStorage.setItem(k, v);
  } catch {}
};

// Writing, printing and the bank layouts need cheques_edit; someone who can
// only see cheques gets a note and the other tabs.
export default function ChequesPage() {
  const canEdit = useChequeEdit();
  if (!canEdit)
    return (
      <>
        <ChequesNav here="/panel/cheques" active="" onTab={() => {}} />
        <div className="bg-white rounded-2xl border border-stone-200">
          <Empty icon={Lock} title="Writing and printing cheques needs Cheques (Edit)">
            You can see what we owe, every cheque and the cheque book in the other tabs.
          </Empty>
        </div>
      </>
    );
  return <ChequesWriter />;
}

function ChequesWriter() {
  const [profiles, setProfiles] = useState(null);
  const [error, setError] = useState("");
  const [activeId, setActiveId] = useState(null);
  const [tab, setTabState] = useState("write");
  // payee: a manufacturer (manufacturerId) or, with otherPayee, anyone (a Marg party or typed)
  const [form, setForm] = useState({ no: "", date: today(), payee: "", partyCode: null, manufacturerId: null, otherPayee: false, amount: "", acPayee: true, memo: "" });
  // the bills this cheque pays: [{ inv, amount, own }] (see InvoicePicker)
  const [links, setLinks] = useState([]);
  const [sel, setSel] = useState("payee");
  const [view, setView] = useState("cheque");
  const [saveState, setSaveState] = useState("");
  const [printJob, setPrintJob] = useState(null);
  const [warpFile, setWarpFile] = useState(null);
  const [tips, setTips] = useState(null); // the print checklist, waiting to print: { run }
  const [batch, setBatchState] = useState([]); // the server queue as [{ id, form, links }]
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState(null); // the queued cheque in the form
  const [counter, setCounter] = useState(null); // the cheque book: { bank, next_no, next_free, used_by }
  const [counterEdit, setCounterEdit] = useState(null);
  const [viewId, setViewId] = useState(null); // the queued cheque shown in the preview
  const [toast, say] = useToast();
  const profilesRef = useRef(null);
  const timers = useRef({});
  const inputs = useRef({});

  const setTab = (t) => {
    setTabState(t);
    setTabInUrl(t);
  };

  useEffect(() => {
    profilesRef.current = profiles;
  }, [profiles]);

  const loadCounter = useCallback(async () => {
    try {
      const c = await apiFetch("/admin/cheques/bills/settings");
      setCounter(c);
      return c;
    } catch (e) {
      say(`Could not load the cheque book: ${e.message || "error"}`, true);
      return null;
    }
  }, [say]);
  // After a cheque took a number: the form suggests the cheque book's next one.
  const nextIntoForm = useCallback(async () => {
    const c = await loadCounter();
    setForm((f) => ({ ...f, no: bookNext(c) }));
  }, [loadCounter]);

  const loadQueue = useCallback(async () => {
    try {
      const r = await apiFetch("/admin/cheques/queue");
      setBatchState((r.queue || []).map(fromQueue));
    } catch (e) {
      say(`Could not load the print queue: ${e.message || "error"}`, true);
    }
  }, [say]);

  // Cheques left in this browser's old local batch go to the server queue.
  const movedLocal = useRef(false);
  const moveLocalBatch = useCallback(async () => {
    // once per page load (React may run the loading effect twice in dev)
    if (movedLocal.current) return;
    movedLocal.current = true;
    const local = readBatch();
    if (!local.length) return;
    try {
      localStorage.removeItem(BATCH_KEY); // taken: no other tab moves them too
    } catch {}
    const failed = [];
    for (const x of local) {
      try {
        if (chequeProblem(x.form, x.links || [])) throw new Error(chequeProblem(x.form, x.links || []));
        await apiFetch("/admin/cheques/register", { method: "POST", body: JSON.stringify(queueBody(x.form, x.links || [])) });
      } catch (e) {
        failed.push(x);
        say(`${x.form.payee || "A cheque"} from this browser's batch could not be moved to the queue: ${e.message || "error"}`, true);
      }
    }
    try {
      if (failed.length) localStorage.setItem(BATCH_KEY, JSON.stringify(failed));
      else localStorage.removeItem(BATCH_KEY);
    } catch {}
    if (!failed.length) say(`Moved ${local.length} cheque${local.length > 1 ? "s" : ""} from this browser into the print queue (now on the server)`);
  }, [say]);

  // Load the layouts; the first time ever, add one per bank.
  useEffect(() => {
    (async () => {
      setView(readStore(VIEW_KEY, "cheque"));
      // the tab in the address (?tab=…; old links: batch), or the register's ask to show the queue
      let t = tabFromUrl([...TABS, "batch"], "write");
      if (t === "batch") t = "queue";
      try {
        if (sessionStorage.getItem(OPEN_BATCH_KEY)) {
          sessionStorage.removeItem(OPEN_BATCH_KEY);
          t = "queue";
        }
      } catch {}
      setTabState(t);
      // the queue on the server (after moving any left in this browser)
      moveLocalBatch().then(loadQueue);
      const book = loadCounter();
      try {
        let list = (await apiFetch("/admin/cheques/profiles")).profiles;
        if (!list.length) {
          const seed = Object.keys(BANKS).map((k, i) => ({ ...toServer(makeProfile("bank:" + k)), sort_order: i }));
          list = (await apiFetch("/admin/cheques/profiles", { method: "POST", body: JSON.stringify({ profiles: seed }) })).profiles;
        }
        const ps = list.map(fromServer);
        const saved = Number(readStore(ACTIVE_KEY, ""));
        const p = ps.find((x) => x.id === saved) || ps[0];
        setProfiles(ps);
        setActiveId(p.id);
        let pay = null;
        try {
          pay = JSON.parse(sessionStorage.getItem(PAY_KEY) || "null");
          sessionStorage.removeItem(PAY_KEY);
        } catch {}
        if (pay) setTabState("write");
        const c = await book;
        setForm((f) => ({
          ...f, no: bookNext(c), acPayee: !!p.acPayeeDefault,
          ...(pay && { payee: pay.payee || "", manufacturerId: pay.manufacturer_id || null, otherPayee: false, amount: pay.amount || "" }),
        }));
        if (pay?.invoices?.length) setLinks(pay.invoices.map((inv) => ({ inv, amount: outstanding(inv).toFixed(2), own: 0 })));
      } catch (e) {
        setError(e.message || "Could not load cheque layouts");
      }
    })();
  }, [loadQueue, moveLocalBatch, loadCounter]);

  // Saves a layout a moment after the last change to it.
  const saveNow = useCallback(async (id) => {
    delete timers.current[id];
    const p = profilesRef.current?.find((x) => x.id === id);
    if (!p) return;
    try {
      await apiFetch(`/admin/cheques/profiles/${id}`, { method: "PUT", body: JSON.stringify(toServer(p)) });
      if (!Object.keys(timers.current).length) setSaveState("saved");
    } catch {
      setSaveState("error");
    }
  }, []);
  const updateProfile = useCallback((id, fn) => {
    setProfiles((ps) => ps.map((p) => (p.id === id ? fn(structuredClone(p)) : p)));
    setSaveState("saving");
    clearTimeout(timers.current[id]);
    timers.current[id] = setTimeout(() => saveNow(id), SAVE_DELAY);
  }, [saveNow]);
  // Leaving the page doesn't drop a change still waiting to be saved.
  useEffect(() => () => {
    for (const id of Object.keys(timers.current)) {
      clearTimeout(timers.current[id]);
      saveNow(Number(id));
    }
  }, [saveNow]);

  const p = profiles?.find((x) => x.id === activeId);
  const setActive = (fn) => updateProfile(activeId, fn);

  const switchProfile = (id) => {
    const np = profiles.find((x) => x.id === id);
    setActiveId(id);
    writeStore(ACTIVE_KEY, String(id));
    setForm((f) => ({ ...f, acPayee: !!np.acPayeeDefault }));
  };

  // ---- printing: the cheque goes into a portal that is all the page prints.
  useEffect(() => {
    if (!printJob) return;
    const done = () => setPrintJob(null);
    window.addEventListener("afterprint", done, { once: true });
    const t = setTimeout(() => window.print(), 60);
    return () => {
      clearTimeout(t);
      window.removeEventListener("afterprint", done);
    };
  }, [printJob]);

  // The print checklist the first time (until "don't show again"), then the print.
  const withTips = (run) => (readStore(TIPS_KEY, "") ? run() : setTips({ run }));

  const clearForm = (np = p) => {
    setForm({ no: bookNext(counter), date: today(), payee: "", partyCode: null, manufacturerId: null, otherPayee: false, amount: "", acPayee: !!np.acPayeeDefault, memo: "" });
    setLinks([]);
  };

  // Records a printed cheque in the register; printing goes ahead either way.
  const record = async (f, ls) => {
    if (!f.no.trim()) return say("Printed, but not added to the register: no cheque number", true);
    try {
      await apiFetch("/admin/cheques/register", {
        method: "POST",
        body: JSON.stringify({
          method: "cheque", bank: counter?.bank || null, cheque_no: f.no.trim(), payment_date: f.date || null, payee: f.payee.trim(),
          amount: toCents(f.amount) / 100, status: "made", source: "print", cheque_profile_id: p.id,
          manufacturer_id: f.otherPayee ? null : f.manufacturerId, other_payee: f.otherPayee,
          marg_party_code: f.otherPayee ? f.partyCode || null : null,
          invoices: toLinks(ls),
        }),
      });
      say(`Cheque ${f.no.trim()} added to the register${ls.length ? `, paying ${ls.length} bill${ls.length > 1 ? "s" : ""}` : ""}`);
    } catch (e) {
      say(`Printed, but not added to the register: ${e.message || "error"}`, true);
    }
  };

  // ---- the queue (on the server)
  const addToBatch = async () => {
    const problem = chequeProblem(form, links);
    if (problem) return say(problem, true);
    if (busy) return;
    setBusy(true);
    try {
      // a new cheque left on the cheque book's suggested number takes the
      // next free one on the server (which skips used leaves); a number
      // typed by hand is kept
      const typed = form.no.trim() && form.no.trim() !== bookNext(counter);
      let saved;
      if (editingId) saved = await apiFetch(`/admin/cheques/register/${editingId}`, { method: "PUT", body: JSON.stringify(queueBody(form, links, true)) });
      else saved = await apiFetch("/admin/cheques/register", { method: "POST", body: JSON.stringify(queueBody(form, links, typed)) });
      say(editingId ? "Queued cheque updated" : `Cheque #${saved.cheque_no} added to the print queue (${batch.length + 1})`, false, { label: "Open queue", run: () => setTab("queue") });
      setEditingId(null);
      clearForm();
      await Promise.all([loadQueue(), nextIntoForm()]);
    } catch (e) {
      say(e.message || "Could not save to the queue", true);
      if (/cheque number/i.test(e.message || "")) setCounterEdit({ bank: counter?.bank || "", next_no: bookNext(counter) });
    } finally {
      setBusy(false);
    }
  };
  const editBatchItem = (x) => {
    setForm({ ...x.form, no: x.form.no || form.no });
    setLinks(x.links || []);
    setEditingId(x.id);
    setTab("write");
  };
  const reorderBatch = async (c) => {
    setBatchState(c);
    try {
      await apiFetch("/admin/cheques/queue/order", { method: "PUT", body: JSON.stringify({ ids: c.map((x) => x.id) }) });
    } catch (e) {
      say(`Could not save the order: ${e.message || "error"}`, true);
      loadQueue();
    }
  };
  const removeBatchItems = async (ids) => {
    const failed = [];
    for (const id of ids) {
      try {
        await apiFetch(`/admin/cheques/queue/${id}`, { method: "DELETE" });
      } catch (e) {
        failed.push(e.message || "error");
      }
    }
    if (ids.includes(editingId)) setEditingId(null);
    await loadQueue();
    return failed;
  };
  // Queued cheques from before numbering at queue time: number them now.
  const numberQueue = async () => {
    try {
      const r = await apiFetch("/admin/cheques/queue/number", { method: "POST" });
      say(`Numbered ${r.numbered.length} cheque${r.numbered.length === 1 ? "" : "s"}: ${r.numbered.map((x) => "#" + x.cheque_no).join(", ")}`);
    } catch (e) {
      say(e.message || "Could not number the queue", true);
      if (/cheque number/i.test(e.message || "")) setCounterEdit({ bank: counter?.bank || "", next_no: bookNext(counter) });
    }
    await Promise.all([loadQueue(), nextIntoForm()]);
  };

  // One cheque out of the queue (and the register), with Undo: it goes back
  // in, with its number if it had one (at the end of the queue).
  const removeOne = async (x) => {
    const failed = await removeBatchItems([x.id]);
    if (failed.length) return say(`Could not remove: ${failed[0]}`, true);
    say(`Removed ${x.form.payee} from the queue`, false, {
      label: "Undo",
      run: async () => {
        try {
          await apiFetch("/admin/cheques/register", { method: "POST", body: JSON.stringify(queueBody(x.form, x.links || [], !!x.form.no)) });
          loadQueue();
        } catch (e) {
          say(`Could not put it back: ${e.message || "error"}`, true);
        }
      },
    });
  };

  // Prints every cheque in the queue as one job, one per page, each with
  // its own number — then each is marked Made in the register (it is there
  // already, with its bills).
  const printBatch = async () => {
    if (!batch.length) return;
    if (batch.some((x) => !x.form.no)) return say("Some cheques have no number yet — click “Give them numbers” first", true);
    for (const [i, x] of batch.entries()) {
      const problem = chequeProblem(x.form, x.links || []);
      if (problem) return say(`Cheque ${i + 1} (${x.form.payee || "no payee"}): ${problem}`, true);
    }
    const items = batch;
    setPrintJob({ p, items: items.map((x) => x.form), mode: "print" });
    // a cheque the register could not mark has still been printed, so it is
    // named to fix by hand
    let failed = [];
    try {
      const r = await apiFetch("/admin/cheques/queue/printed", {
        method: "POST",
        body: JSON.stringify({ bank: p.name, cheque_profile_id: p.id, items: items.map((x) => ({ id: x.id, cheque_no: x.form.no })) }),
      });
      const done = new Set(r.printed || []);
      failed = items.filter((x) => !done.has(x.id)).map((x) => ({ ...x, error: "no longer in the queue" }));
    } catch (e) {
      failed = items.map((x) => ({ ...x, error: e.message || "error" }));
    }
    setEditingId(null);
    loadQueue();
    nextIntoForm();
    if (failed.length)
      say(
        `Printed ${items.length}, but cheque${failed.length > 1 ? "s" : ""} ${failed.map((x) => x.form.no).join(", ")} could not be marked in the register (${failed[0].error}). Set ${failed.length > 1 ? "their numbers" : "its number"} in the Register by hand.`,
        true,
      );
    else say(`Printed ${items.length} cheque${items.length > 1 ? "s" : ""} (${items.map((x) => x.form.no).join(", ")}) and marked them Made`);
  };

  const print = () => {
    const problem = chequeProblem(form, links);
    if (problem) return say(problem, true);
    setPrintJob({ p, d: { ...form, payee: form.payee.trim() }, mode: "print" });
    if (editingId) {
      // a queued cheque: save the edits, then number it and mark it made
      const id = editingId, f = form, ls = links;
      setEditingId(null);
      (async () => {
        if (!f.no.trim()) return say("Printed, but still queued: no cheque number", true);
        try {
          await apiFetch(`/admin/cheques/register/${id}`, { method: "PUT", body: JSON.stringify(queueBody(f, ls, true)) });
          const r = await apiFetch("/admin/cheques/queue/printed", {
            method: "POST", body: JSON.stringify({ bank: p.name, cheque_profile_id: p.id, items: [{ id, cheque_no: f.no.trim() }] }),
          });
          if (r.printed?.includes(id)) say(`Cheque ${f.no.trim()} printed and marked Made`);
          else say(`Printed, but this cheque was no longer in the queue — check the Register`, true);
        } catch (e) {
          say(`Printed, but the register was not updated: ${e.message || "error"}`, true);
        }
        loadQueue();
        nextIntoForm();
      })();
    } else record(form, links).then(nextIntoForm);
    clearForm();
  };

  const nav = (
    <ChequesNav
      here="/panel/cheques" active={tab} onTab={setTab} queueCount={batch.length}
      aside={<BankCounter counter={counter} edit={counterEdit} setEdit={setCounterEdit} setCounter={(c) => { setCounter(c); setForm((f) => (editingId ? f : { ...f, no: bookNext(c) })); }} say={say} />}
    />
  );
  if (error) return <>{nav}<div className="bg-red-50 border border-red-200 rounded-xl p-4 text-[14px] text-red-700">{error}</div></>;
  if (!p) return <>{nav}<Loader /></>;

  const d =
    tab === "layout" && !toCents(form.amount) ? SAMPLE()
    : tab === "queue" && batch.length ? queuePreview(batch, viewId)
    : form;
  const { warn, cents } = fieldValues(p, form);

  return (
    <>
      {nav}

      {/* min-w-0: the preview is drawn at full cheque size and scaled down,
          and must not widen the page past the screen */}
      <div className="grid gap-5 lg:grid-cols-[minmax(340px,460px)_minmax(0,1fr)] items-start">
        <div className="order-2 lg:order-1 min-w-0">
          {tab === "write" ? (
            <WritePanel
              profiles={profiles} p={p} form={form} setForm={setForm} cents={cents} warn={warn} inputs={inputs} links={links} setLinks={setLinks}
              counter={counter} onProfile={switchProfile} onPrint={() => withTips(print)}
              onClear={() => {
                setEditingId(null);
                clearForm();
              }}
              onAddBatch={addToBatch} editing={!!editingId} batchCount={batch.length} busy={busy}
            />
          ) : tab === "queue" ? (
            <QueuePanel
              profiles={profiles} p={p} batch={batch} onNumber={numberQueue} onProfile={switchProfile}
              viewId={queuePreviewId(batch, viewId)} onView={setViewId}
              onEdit={editBatchItem} onReorder={reorderBatch} onPrint={() => withTips(printBatch)}
              onTest={(leaf) => withTips(() => setPrintJob({ p, d: SAMPLE(), mode: leaf ? "print" : "test" }))}
              onRemove={removeOne}
              onClearAll={async () => {
                if (!confirm(`Remove all ${batch.length} cheques from the queue and the register? Nothing has been printed.`)) return;
                const failed = await removeBatchItems(batch.map((x) => x.id));
                if (failed.length) say(`Could not remove ${failed.length}: ${failed[0]}`, true);
                else say(`Removed ${batch.length} cheques from the queue`);
              }}
            />
          ) : (
            <LayoutPanel
              profiles={profiles} p={p} sel={sel} setSel={setSel} setActive={setActive} onProfile={switchProfile} saveState={saveState}
              onWarp={setWarpFile} onTest={() => withTips(() => setPrintJob({ p, d: SAMPLE(), mode: "test" }))}
              onAdd={async (kind) => {
                try {
                  const base = kind === "dup" ? { ...structuredClone(p), name: p.name + " (copy)" } : makeProfile(kind);
                  const res = await apiFetch("/admin/cheques/profiles", { method: "POST", body: JSON.stringify({ profiles: [{ ...toServer(base), sort_order: profiles.length }] }) });
                  const np = fromServer(res.profiles[0]);
                  setProfiles((ps) => [...ps, np]);
                  setActiveId(np.id);
                  writeStore(ACTIVE_KEY, String(np.id));
                  say("Layout added");
                } catch (e) {
                  say(e.message || "Could not add layout", true);
                }
              }}
              onDelete={async () => {
                if (profiles.length < 2) return say("You need at least one layout", true);
                if (!confirm(`Delete layout "${p.name}"?`)) return;
                try {
                  clearTimeout(timers.current[p.id]);
                  delete timers.current[p.id];
                  await apiFetch(`/admin/cheques/profiles/${p.id}`, { method: "DELETE" });
                  const rest = profiles.filter((x) => x.id !== p.id);
                  setProfiles(rest);
                  switchProfile(rest[0].id);
                } catch (e) {
                  say(e.message || "Could not delete layout", true);
                }
              }}
            />
          )}
        </div>
        <div className="order-1 lg:order-2 lg:sticky lg:top-4 min-w-0">
          <Preview
            p={p} d={d} tab={tab} sel={sel} view={tab === "layout" ? view : "cheque"}
            setView={(v) => {
              setView(v);
              writeStore(VIEW_KEY, v);
            }}
            onFieldPointerDown={(e, k) => {
              if (tab === "write") {
                inputs.current[{ words1: "amount", words2: "amount" }[k] || k]?.focus();
                return;
              }
              if (tab !== "layout") return; // the queue preview is look only
              e.preventDefault();
              setSel(k);
              return k;
            }}
            moveField={(k, x, y) => setActive((q) => {
              q.fields[k].x = x;
              q.fields[k].y = y;
              return q;
            })}
          />
        </div>
      </div>

      {tab === "layout" && <ArrowKeys sel={sel} setActive={setActive} />}

      {warpFile && (
        <WarpModal
          file={warpFile} width={p.width} height={p.height}
          onDone={(bg) => {
            setActive((q) => ({ ...q, bg }));
            setWarpFile(null);
            say(`Cheque image straightened to ${p.width} × ${p.height} mm`);
          }}
          onCancel={(msg) => {
            setWarpFile(null);
            if (msg) say(msg, true);
          }}
        />
      )}

      {tips && (
        <PrintTips
          onCancel={() => setTips(null)}
          onPrint={(never) => {
            if (never) writeStore(TIPS_KEY, "1");
            const run = tips.run;
            setTips(null);
            run();
          }}
        />
      )}

      {printJob && createPortal(<PrintRoot job={printJob} />, document.body)}

      {toast}
    </>
  );
}

// ---- small shared parts ------------------------------------------------------

// The bank layout to print with, as a compact select.
function BankSelect({ profiles, p, onProfile }) {
  return (
    <div className="relative">
      <Landmark className="size-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
      <select value={p.id} onChange={(e) => onProfile(Number(e.target.value))} className={`${inputCls} pl-9`}>
        {profiles.map((x) => (
          <option key={x.id} value={x.id}>{x.name}{x.account ? ` · ${x.account}` : ""}</option>
        ))}
      </select>
    </div>
  );
}

function Toggle({ checked, onChange, label, inputRef }) {
  return (
    <label className="flex items-center justify-between gap-3 py-2 cursor-pointer select-none">
      <span className="text-[14px] text-gray-800">{label}</span>
      <span className="relative inline-flex">
        <input ref={inputRef} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
        <span className="w-10 h-6 rounded-full bg-gray-300 peer-checked:bg-navy-900 transition-colors peer-focus-visible:ring-4 peer-focus-visible:ring-indigo-100" />
        <span className="absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow transition-transform peer-checked:translate-x-4" />
      </span>
    </label>
  );
}

const PRINT_TIPS = [
  ["Margins", "None"],
  ["Scale", "100% (not “Fit to page”)"],
  ["Headers and footers", "Off"],
  ["Cheque leaf", "In the tray the same way round as always"],
];

// Shown before printing until "don't show again": the print dialog settings.
function PrintTips({ onCancel, onPrint }) {
  const [never, setNever] = useState(true);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-navy-900/40 p-4" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl p-6">
        <div className="flex items-center gap-3 mb-4">
          <span className="size-10 rounded-xl bg-navy-900 text-white flex items-center justify-center"><Printer className="size-5" /></span>
          <div>
            <h3 className="text-[17px] font-semibold text-gray-900">Before you print</h3>
            <p className="text-[13px] text-gray-500">Set these in the print dialog so the cheque lines up.</p>
          </div>
        </div>
        <ul className="rounded-xl border border-gray-200 divide-y divide-gray-100 mb-4">
          {PRINT_TIPS.map(([k, v]) => (
            <li key={k} className="flex justify-between gap-3 px-4 py-2.5 text-[14px]">
              <span className="text-gray-600">{k}</span>
              <span className="font-medium text-gray-900 text-right">{v}</span>
            </li>
          ))}
        </ul>
        <label className="flex items-center gap-2 text-[13px] text-gray-600 mb-5 cursor-pointer select-none">
          <input type="checkbox" checked={never} onChange={(e) => setNever(e.target.checked)} className="size-4 accent-navy-900" />
          Don&apos;t show this again
        </label>
        <div className="flex justify-end gap-2">
          <Btn onClick={onCancel}>Cancel</Btn>
          <Btn variant="primary" icon={Printer} onClick={() => onPrint(never)}>Print</Btn>
        </div>
      </div>
    </div>
  );
}

const printInfo = (
  <>
    In the print dialog: <b>Margins: None</b>, <b>Scale: 100%</b>, headers and footers off. Printing adds the cheque to the Register and moves the next cheque no. on by one.
  </>
);

// ---- write -------------------------------------------------------------------

function WritePanel({ profiles, p, form, setForm, cents, warn, inputs, links, setLinks, counter, onProfile, onPrint, onClear, onAddBatch, editing, batchCount, busy }) {
  const next = bookNext(counter);
  const noHint = editing ? "This queued cheque's own number"
    : !next ? "Set the cheque book's next number (top right)"
    : form.no.trim() === next ? `Next in the ${counter.bank ? counter.bank + " " : ""}cheque book`
    : form.no.trim() ? `Typed by hand — the cheque book's next is #${next}` : null;
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const ref = (k) => (el) => (inputs.current[k] = el);
  const memoOn = p.fields.memo?.show || !!form.memo;
  return (
    <Card title={editing ? "Edit queued cheque" : "Write a cheque"} icon={editing ? Pencil : FileText} info={printInfo}>
      {editing && (
        <p className="mb-4 flex items-start gap-2 px-3 py-2.5 rounded-lg bg-indigo-50 text-indigo-900 text-[13px] ring-1 ring-inset ring-indigo-200">
          <Pencil className="size-4 mt-px shrink-0" /> Editing a queued cheque. Save it back to the queue, print it now, or Clear to leave it as it was.
        </p>
      )}
      <div className="grid grid-cols-[1fr_150px] gap-3">
        <Field label="Bank">
          <BankSelect profiles={profiles} p={p} onProfile={onProfile} />
        </Field>
        <Field label="Cheque no.">
          <div className="relative">
            <Hash className="size-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input value={form.no} onChange={set("no")} inputMode="numeric" className={`${inputCls} pl-8 tabular-nums font-medium`} />
          </div>
        </Field>
      </div>
      {noHint && <p className={`-mt-2 mb-4 text-[12px] ${!editing && next && form.no.trim() && form.no.trim() !== next ? "text-amber-700" : "text-gray-500"}`}>{noHint}</p>}
      <Field label="Pay to">
        <ManufacturerPicker
          value={{ manufacturer_id: form.manufacturerId, payee: form.payee, other_payee: form.otherPayee }}
          onChange={(v) => setForm((f) => ({ ...f, manufacturerId: v.manufacturer_id, payee: v.payee, otherPayee: v.other_payee, partyCode: v.marg_party_code || null }))}
          otherInput={
            <PayeeInput
              inputRef={ref("payee")} value={form.payee} partyCode={form.partyCode}
              onChange={(payee, partyCode) => setForm((f) => ({ ...f, payee, partyCode }))}
            />
          }
        />
      </Field>
      <Field label="Amount">
        <div className="relative">
          <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[18px] text-gray-400">₹</span>
          <input ref={ref("amount")} value={form.amount} onChange={set("amount")} inputMode="decimal" placeholder="0.00" autoComplete="off"
            className={`${inputCls} h-12 pl-8 text-[20px] font-semibold tabular-nums`} />
        </div>
        <p className={`mt-1.5 text-[13px] italic ${cents ? "text-gray-600" : "text-gray-400"}`}>{cents ? amountWords(cents, p.lang) : "Amount in words shows here"}</p>
      </Field>
      <Field label="Cheque date">
        <div ref={ref("date")} tabIndex={-1}>
          <DateField value={form.date} onChange={(v) => setForm((f) => ({ ...f, date: v }))} />
        </div>
      </Field>
      <Field label="Bills this pays" info="Recorded with the cheque in the Register, so these bills leave To pay.">
        <InvoicePicker links={links} setLinks={setLinks} total={cents / 100} manufacturerId={form.otherPayee ? null : form.manufacturerId} />
      </Field>
      <div className="border-t border-gray-100 mb-2">
        <Toggle inputRef={ref("acpayee")} checked={form.acPayee} onChange={(v) => setForm((f) => ({ ...f, acPayee: v }))} label="A/C PAYEE crossing" />
      </div>
      {memoOn && (
        <Field label="Memo" hint={p.fields.memo?.show ? null : "Not printed — the memo is off in this layout"}>
          <input ref={ref("memo")} value={form.memo} onChange={set("memo")} autoComplete="off" className={inputCls} />
        </Field>
      )}
      {warn.length > 0 && (
        <div className="mb-3 flex items-start gap-2 bg-amber-50 text-amber-900 ring-1 ring-inset ring-amber-200 rounded-lg px-3 py-2 text-[13px]">
          <TriangleAlert className="size-4 mt-px shrink-0" /> {warn.join(" ")}
        </div>
      )}
      <div className="flex flex-wrap gap-2 pt-2">
        {!editing && <Btn variant="primary" icon={Printer} onClick={onPrint}>Print cheque</Btn>}
        <Btn variant={editing ? "primary" : "secondary"} icon={Layers} busy={busy} onClick={onAddBatch}>
          {editing ? "Save to queue" : `Add to queue${batchCount ? ` (${batchCount})` : ""}`}
        </Btn>
        <Btn variant="ghost" icon={X} onClick={onClear} className="ml-auto">Clear</Btn>
      </div>
    </Card>
  );
}

// ---- queue -------------------------------------------------------------------

// The queued cheque shown in the preview: the one clicked, else the first.
const queuePreviewId = (batch, viewId) => (batch.some((x) => x.id === viewId) ? viewId : batch[0]?.id);
const queuePreview = (batch, viewId) => batch.find((x) => x.id === queuePreviewId(batch, viewId)).form;

function QueuePanel({ profiles, p, batch, onNumber, onProfile, onEdit, onReorder, onRemove, onClearAll, onPrint, onTest, viewId, onView }) {
  const router = useRouter();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const unnumbered = batch.filter((x) => !x.form.no).length;
  const total = batch.reduce((s, x) => s + (Number(x.form.amount) || 0), 0);
  const onDragEnd = ({ active, over }) => {
    if (!over || active.id === over.id) return;
    const from = batch.findIndex((x) => x.id === active.id), to = batch.findIndex((x) => x.id === over.id);
    onReorder(arrayMove(batch, from, to));
  };

  if (batch.length === 0)
    return (
      <Card>
        <Empty icon={Layers} title="The print queue is empty">
          Tick bills in To pay, or click “+ Cheque” on a bill in the bill list. Queued cheques wait here to be printed together.
        </Empty>
        <div className="flex justify-center gap-2 -mt-6 pb-4">
          <Btn icon={Wallet} onClick={() => router.push("/panel/cheque-register?tab=topay")}>Go to To pay</Btn>
          <TestPrint profiles={profiles} p={p} onProfile={onProfile} onTest={onTest} />
        </div>
      </Card>
    );

  return (
    <Card
      title="Print queue" icon={Layers}
      info={<>One print job, one cheque per page, in this order, with the numbers shown (each took its number from the cheque book when it was queued). Put those cheque leaves in the tray in the same order. Each cheque is already in the Register as Queued; printing marks it Made. {printInfo}</>}
    >
      <Field label="Bank">
        <BankSelect profiles={profiles} p={p} onProfile={onProfile} />
      </Field>
      {unnumbered > 0 && (
        <div className="mb-4 flex items-center gap-3 rounded-lg bg-amber-50 ring-1 ring-inset ring-amber-200 px-3 py-2.5 text-[13px] text-amber-900">
          <TriangleAlert className="size-4 shrink-0" />
          <span className="flex-1">{unnumbered} cheque{unnumbered > 1 ? "s have" : " has"} no number yet (queued before numbering at queue time).</span>
          <Btn size="sm" icon={Hash} onClick={onNumber}>Give them numbers</Btn>
        </div>
      )}

      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={batch.map((x) => x.id)} strategy={verticalListSortingStrategy}>
          <ol className="rounded-xl border border-gray-200 divide-y divide-gray-100 mb-3 overflow-hidden">
            {batch.map((x) => (
              <QueueRow key={x.id} x={x} no={x.form.no} on={x.id === viewId} onView={onView} onEdit={onEdit} onRemove={onRemove} />
            ))}
          </ol>
        </SortableContext>
      </DndContext>

      <div className="flex items-baseline justify-between px-1 mb-4 text-[14px]">
        <span className="text-gray-500">{batch.length} cheque{batch.length > 1 ? "s" : ""}</span>
        <Money v={total} strong className="text-[17px] text-gray-900" />
      </div>
      <div className="flex flex-wrap gap-2">
        <Btn variant="primary" icon={Printer} onClick={onPrint}>Print all {batch.length}</Btn>
        <TestPrint profiles={profiles} p={p} onProfile={onProfile} onTest={onTest} />
        <Btn variant="ghost" icon={Trash2} onClick={onClearAll} className="ml-auto text-red-600 hover:bg-red-50">Remove all</Btn>
      </div>
    </Card>
  );
}

// A test cheque to check the alignment before the real ones: sample text on
// the chosen bank's layout. No number, nothing saved, the queue untouched.
// On plain paper it has the cheque's outline, to hold over a real leaf
// against the light; on a spare leaf, the text only, as a real cheque prints.
function TestPrint({ profiles, p, onProfile, onTest }) {
  return (
    <Popover
      width="w-80"
      button={({ toggle }) => <Btn icon={Crosshair} onClick={toggle}>Test print</Btn>}
    >
      {({ close }) => (
        <div className="space-y-3 text-[13px]">
          <div>
            <div className="font-semibold text-gray-900">Print a test cheque</div>
            <div className="text-gray-500">Sample payee and amount, to check the alignment. No number, nothing saved.</div>
          </div>
          <Field label="Bank layout">
            <BankSelect profiles={profiles} p={p} onProfile={onProfile} />
          </Field>
          <div className="grid gap-2">
            <Btn icon={FileText} onClick={() => { close(); onTest(false); }}>On plain paper (with the outline)</Btn>
            <Btn icon={Printer} onClick={() => { close(); onTest(true); }}>On a spare cheque leaf (text only)</Btn>
          </div>
        </div>
      )}
    </Popover>
  );
}

function QueueRow({ x, no, on, onView, onEdit, onRemove }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: x.id });
  const n = (x.links || []).length;
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      onClick={() => onView(x.id)}
      title="Show this cheque in the preview"
      className={`relative flex items-center gap-2 pl-1 pr-2 py-2.5 cursor-pointer bg-white ${isDragging ? "z-10 shadow-lg ring-1 ring-gray-300" : ""} ${on ? "bg-indigo-50/70" : "hover:bg-gray-50"}`}
    >
      {on && <span className="absolute left-0 inset-y-0 w-0.5 bg-indigo-500" />}
      <button type="button" {...attributes} {...listeners} onClick={(e) => e.stopPropagation()} className="p-1.5 text-gray-300 hover:text-gray-600 cursor-grab active:cursor-grabbing touch-none" aria-label="Drag to reorder">
        <GripVertical className="size-4" />
      </button>
      <span className={`shrink-0 min-w-[68px] text-center px-1.5 py-0.5 rounded-md text-[12px] font-semibold tabular-nums ${no ? "bg-gray-100 text-gray-700" : "bg-amber-50 text-amber-700"}`}>
        {no ? `#${no}` : "no no."}
      </span>
      <div className="flex-1 min-w-0 px-1">
        <p className="text-[14px] font-medium text-gray-900 truncate">{x.form.payee}</p>
        <p className="text-[12px] text-gray-500 flex items-center gap-1.5">
          {fmtDate(x.form.date)} · {n ? `${n} bill${n > 1 ? "s" : ""}` : "no bills linked"}
          {!x.form.acPayee && <span className="text-amber-700 font-medium">· no A/C payee</span>}
        </p>
      </div>
      <Money v={x.form.amount} className="text-[14px] font-semibold text-gray-900" />
      <div className="flex" onClick={(e) => e.stopPropagation()}>
        <IconBtn icon={Pencil} label="Edit" onClick={() => onEdit(x)} />
        <IconBtn icon={Trash2} label="Remove from the queue" tone="red" onClick={() => onRemove(x)} />
      </div>
    </li>
  );
}

const KIND_NAMES = { supplier: "Supplier", manufacturer: "Manufacturer", expense_vendor: "Vendor", staff: "Staff", customer: "Customer", other: "Other" };

// Payee box that suggests Marg ledger parties as you type; picking one
// fills the name Marg prints for it and remembers its party code.
function PayeeInput({ value, partyCode, onChange, inputRef }) {
  const [list, setList] = useState([]);
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const timer = useRef(null);
  const seq = useRef(0);

  const search = (text) => {
    clearTimeout(timer.current);
    if (text.trim().length < 2) {
      setList([]);
      return;
    }
    timer.current = setTimeout(async () => {
      const n = ++seq.current;
      try {
        const res = await apiFetch(`/admin/cheques/payees?search=${encodeURIComponent(text.trim())}`);
        if (n === seq.current) {
          setList(res.payees || []);
          setHi(0);
        }
      } catch {
        if (n === seq.current) setList([]);
      }
    }, 250);
  };
  const pick = (x) => {
    onChange(x.name, x.party_code);
    setOpen(false);
  };

  return (
    <div className="relative">
      <input
        ref={inputRef}
        value={value}
        autoComplete="off"
        placeholder="Payee name — type to search Marg parties"
        className={inputCls}
        onChange={(e) => {
          onChange(e.target.value, null);
          setOpen(true);
          search(e.target.value);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (!open || !list.length) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setHi((h) => Math.min(list.length - 1, h + 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setHi((h) => Math.max(0, h - 1));
          } else if (e.key === "Enter") {
            e.preventDefault();
            pick(list[hi]);
          } else if (e.key === "Escape") setOpen(false);
        }}
      />
      {partyCode && <p className="text-[12px] text-gray-500 mt-1">Marg party <span className="font-medium text-gray-700 tabular-nums">{partyCode}</span></p>}
      {open && list.length > 0 && !partyCode && (
        <ul className="absolute z-20 left-0 right-0 mt-1 bg-white border border-gray-200 rounded-xl shadow-xl max-h-72 overflow-auto text-[14px]">
          {list.map((x, i) => (
            <li
              key={x.party_code}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(x);
              }}
              onMouseEnter={() => setHi(i)}
              className={`px-3 py-2 cursor-pointer ${i === hi ? "bg-indigo-50/70" : ""}`}
            >
              <span className="text-gray-900">{x.name}</span>
              <span className="block text-[12px] text-gray-500 tabular-nums">
                {x.party_code}
                {x.city ? ` · ${x.city}` : ""} · {KIND_NAMES[x.kind] || x.kind}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---- layout ------------------------------------------------------------------

function LayoutPanel({ profiles, p, sel, setSel, setActive, onProfile, onAdd, onDelete, onWarp, onTest, saveState }) {
  const [preset, setPreset] = useState("bank:sbi");
  const f = p.fields[sel];
  // Inputs bound to a setting of the layout (path) or of the selected field (f:key).
  const val = (path) => (path.startsWith("f:") ? f[path.slice(2)] : getPath(p, path));
  const put = (path, v) =>
    setActive((q) => {
      if (path.startsWith("f:")) q.fields[sel][path.slice(2)] = v;
      else setPath(q, path, v);
      return q;
    });
  const text = (path, props) => <input value={val(path) ?? ""} onChange={(e) => put(path, e.target.value)} className={inputCls} {...props} />;
  const num = (path, step = 0.5, props) => <NumInput value={val(path)} step={step} onChange={(v) => put(path, v)} {...props} />;
  const check = (path, label) => (
    <label className="flex items-center gap-2 text-[14px] text-gray-800 mb-2.5 cursor-pointer select-none">
      <input type="checkbox" checked={!!val(path)} onChange={(e) => put(path, e.target.checked)} className="size-4 accent-navy-900" />
      {label}
    </label>
  );
  const select = (path, options) => (
    <select value={val(path) ?? ""} onChange={(e) => put(path, e.target.value)} className={inputCls}>
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );
  const saved = (
    <span className={`text-[12px] ${saveState === "error" ? "text-red-600" : "text-gray-400"}`}>
      {saveState === "saving" ? "Saving…" : saveState === "saved" ? "Saved" : saveState === "error" ? "Could not save" : ""}
    </span>
  );

  return (
    <div className="space-y-4">
      <Card title="Bank layout" icon={Landmark} actions={saved} info="Layouts are shared by every admin. Changes save by themselves.">
        <Field label="Layout">
          <BankSelect profiles={profiles} p={p} onProfile={onProfile} />
        </Field>
        <Field label="New from preset">
          <select value={preset} onChange={(e) => setPreset(e.target.value)} className={inputCls}>
            <optgroup label="Indian banks (with cheque image)">
              {Object.entries(BANKS).map(([k, b]) => <option key={k} value={"bank:" + k}>{b.name}</option>)}
            </optgroup>
            {PRESET_OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </Field>
        <div className="flex flex-wrap gap-2">
          <Btn size="sm" icon={Plus} onClick={() => onAdd(preset)}>Add layout</Btn>
          <Btn size="sm" icon={Copy} onClick={() => onAdd("dup")}>Duplicate</Btn>
          <Btn size="sm" variant="danger" icon={Trash2} onClick={onDelete} className="ml-auto">Delete</Btn>
        </div>
      </Card>

      <Card title="Details" icon={FileText}>
        <Field label="Layout name">{text("name")}</Field>
        <Field label="Account label" hint="Not printed. Cheque numbers come from the cheque book (top right).">{text("account")}</Field>
        <div className="grid grid-cols-2 gap-x-3">
          <Field label="Cheque width (mm)">{num("width", 0.1)}</Field>
          <Field label="Cheque height (mm)">{num("height", 0.1)}</Field>
        </div>
        <Field label="Font">
          {select("fontFamily", [
            ["Arial, Helvetica, sans-serif", "Arial"], ["'Courier New', monospace", "Courier New"], ["'Times New Roman', serif", "Times New Roman"],
            ["Verdana, sans-serif", "Verdana"], ["Tahoma, sans-serif", "Tahoma"],
          ])}
        </Field>
        {check("acPayeeDefault", "A/C PAYEE ticked by default")}
        <Field label="Signatory label" hint='e.g. "For Moulins Pharma Pvt Ltd"'>{text("signLabelText")}</Field>
      </Card>

      <Card title="Field positions" icon={Move} info="Drag a field in the preview, or select it and use the arrow keys (Shift = 5 mm).">
        <Field label="Field">
          <select value={sel} onChange={(e) => setSel(e.target.value)} className={inputCls}>
            {Object.entries(LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </Field>
        {check("f:show", "Print this field")}
        <div className="grid grid-cols-3 gap-x-3">
          <Field label="X (mm)">{num("f:x")}</Field>
          <Field label="Y (mm)">{num("f:y")}</Field>
          <Field label="Width (mm)">{num("f:w")}</Field>
          <Field label="Size (pt)">{num("f:size")}</Field>
          <Field label="Align">{select("f:align", [["left", "Left"], ["center", "Centre"], ["right", "Right"]])}</Field>
          <Field label="Rotate (°)">{num("f:rot", 1)}</Field>
        </div>
      </Card>

      <Card title="Amount & date format" icon={Languages}>
        <div className="grid grid-cols-2 gap-x-3">
          <Field label="Number system">{select("lang.system", [["indian", "Indian (lakh, crore)"], ["intl", "International (million)"]])}</Field>
          <Field label="Figures decimals">{select("lang.decimals", [["auto", "Only if paise"], ["always", "Always"]])}</Field>
        </div>
        <Field label="Words template" info="{major}, {minorPart}, {minor}, {cents}">{text("lang.wordsTemplate")}</Field>
        <Field label="Paise template" info="Used when paise ≠ 0 — {minor}, {cents}">{text("lang.minorTemplate")}</Field>
        <Field label="Figures template" info="{amount}">{text("lang.amountTemplate")}</Field>
        {check("lang.upper", "UPPERCASE words")}
        {check("lang.hyphen", "Hyphenate (Twenty-Five)")}
        {check("lang.useAnd", 'Use "and" after hundred (One Hundred and Five)')}
        <div className="grid grid-cols-2 gap-x-3 mt-2">
          <Field label="Date format">{text("date.format", { placeholder: "DDMMYYYY" })}</Field>
          <Field label="Box pitch (mm)">{num("date.pitch", 0.1)}</Field>
        </div>
        {check("date.boxed", "Print date into boxes (one digit per box)")}
      </Card>

      <Card title="Scanned cheque background" icon={ScanLine} info="Preview only, never printed. After uploading, click the cheque's 4 corners: the photo is straightened and stretched to the exact cheque size, so any angle works. Then drag each field onto its line.">
        <Field label="Photo or scan of your blank cheque">
          <input
            type="file" accept="image/*"
            className="text-[13px] text-gray-700 file:mr-3 file:h-9 file:px-3 file:rounded-lg file:border file:border-gray-300 file:bg-white file:text-[13px] file:font-medium file:text-gray-800 hover:file:bg-gray-50"
            onChange={(e) => {
              if (e.target.files[0]) onWarp(e.target.files[0]);
              e.target.value = "";
            }}
          />
        </Field>
        <Field label={`Opacity · ${Math.round((p.bgOpacity ?? 0.5) * 100)}%`}>
          <input type="range" min="0.1" max="1" step="0.05" value={p.bgOpacity ?? 0.5} onChange={(e) => put("bgOpacity", Number(e.target.value))} className="w-full accent-navy-900" />
        </Field>
        <Btn size="sm" icon={X} onClick={() => put("bg", null)}>Remove background</Btn>
      </Card>

      <Card title="Printing" icon={Printer} info="Print the test on plain paper and hold it over a real cheque against the light. If everything is shifted, change the calibration. If only one field is off, move that field.">
        <Field label="Paper">
          {select("pageMode", [["cheque", "Cheque-sized page (feed cheque directly)"], ["a4", "A4 sheet (cheque placed at offset)"], ["letter", "US Letter sheet (cheque placed at offset)"]])}
        </Field>
        <Field label="Cheque goes into the printer" hint="The offsets are to the turned cheque's top-left corner.">
          {select("orient", [["h", "Lying flat (horizontal)"], ["left", "Upright, top edge on the left"], ["right", "Upright, top edge on the right"]])}
        </Field>
        {check("feedCentre", "Centre the cheque left to right on the sheet")}
        <div className="grid grid-cols-2 gap-x-3">
          {!p.feedCentre && <Field label="Offset X on sheet (mm)">{num("feedX")}</Field>}
          <Field label="Offset Y on sheet (mm)">{num("feedY")}</Field>
          <Field label="Calibration X (mm)">{num("calX")}</Field>
          <Field label="Calibration Y (mm)">{num("calY")}</Field>
        </div>
        <Field label="Printer scale (%)" hint="If the printer shrinks the page, e.g. 97.6 when prints come out 97.6% of real size.">{num("printScale", 0.1)}</Field>
        <Btn icon={Crosshair} onClick={onTest}>Print alignment test</Btn>
      </Card>
    </div>
  );
}

// Moves the selected field with the arrow keys (Shift = 5 mm).
function ArrowKeys({ sel, setActive }) {
  useEffect(() => {
    const onKey = (e) => {
      if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName)) return;
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!d) return;
      e.preventDefault();
      const step = e.shiftKey ? 5 : 0.5;
      setActive((q) => {
        const f = q.fields[sel];
        f.x = +(f.x + d[0] * step).toFixed(1);
        f.y = +(f.y + d[1] * step).toFixed(1);
        return q;
      });
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [sel, setActive]);
  return null;
}

// ---- preview -----------------------------------------------------------------

function Preview({ p, d, tab, sel, view, setView, onFieldPointerDown, moveField }) {
  const wrapRef = useRef(null);
  const [wrapW, setWrapW] = useState(0);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setWrapW(e.contentRect.width));
    ro.observe(wrapRef.current);
    return () => ro.disconnect();
  }, []);

  // in Layout, the cheque view can be turned in 90° steps (on screen only —
  // printing follows the layout's printer setting)
  const layout = tab === "layout";
  const [rotSaved, setRot] = useState(() => (typeof window === "undefined" ? 0 : Number(readStore(ROT_KEY, 0)) || 0));
  const rot = layout ? rotSaved : 0;
  const turnPreview = () => {
    const r = (rotSaved + 90) % 360;
    setRot(r);
    writeStore(ROT_KEY, String(r));
  };

  const sheet = view === "sheet", letter = p.pageMode === "letter";
  const turned = !sheet && rot % 180 !== 0;
  const [w, h] = sheet ? (letter ? [215.9, 279.4] : [210, 297]) : turned ? [p.height, p.width] : [p.width, p.height];
  const scale = wrapW ? Math.min(1.6, (wrapW - 2) / (w * MM), sheet || turned ? 640 / (h * MM) : Infinity) : 1;

  const down = (e, k) => {
    if (onFieldPointerDown(e, k) !== k) return;
    const f = p.fields[k], start = { x: e.clientX, y: e.clientY, fx: f.x, fy: f.y }, k2 = MM * scale;
    const round = (v) => Math.round(v * 2) / 2;
    // a drag on screen, turned back into the cheque's own directions
    const a = (-rot * Math.PI) / 180, cos = Math.round(Math.cos(a)), sin = Math.round(Math.sin(a));
    const move = (ev) => {
      const dx = (ev.clientX - start.x) / k2, dy = (ev.clientY - start.y) / k2;
      moveField(k, round(start.fx + dx * cos - dy * sin), round(start.fy + dx * sin + dy * cos));
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  // fields are dragged in the flat cheque view; on the sheet the cheque may
  // be turned, so dragging there is off
  const cheque = sheet ? (
    <OnSheet p={p} left={feedAt(p)[0] + p.calX} top={feedAt(p)[1] + p.calY}>
      <ChequeView p={p} d={d} mode="preview" />
    </OnSheet>
  ) : (
    <div style={{ transformOrigin: "0 0", transform: { 90: `translateX(${p.height}mm) rotate(90deg)`, 180: `translate(${p.width}mm, ${p.height}mm) rotate(180deg)`, 270: `translateY(${p.width}mm) rotate(270deg)` }[rot] }}>
      <ChequeView p={p} d={d} mode="preview" sel={layout ? sel : null} onFieldPointerDown={down} />
    </div>
  );
  return (
    <Card
      title="Preview" icon={Eye}
      actions={layout && (
        <div className="flex items-center gap-2">
          {!sheet && <Btn size="sm" variant="ghost" icon={RotateCw} onClick={turnPreview} title="Turn the preview 90° clockwise">{rot ? `${rot}°` : "Rotate"}</Btn>}
          <Segmented size="sm" value={view} onChange={setView} options={[["cheque", "Cheque"], ["sheet", letter ? "On Letter" : "On A4"]]} />
        </div>
      )}
    >
      <div ref={wrapRef} className="relative overflow-hidden rounded-lg" style={{ height: h * MM * scale + 2 }}>
        <div
          style={{
            width: `${w}mm`, height: `${h}mm`, transform: `scale(${scale})`, transformOrigin: "0 0",
            marginLeft: Math.max(0, (wrapW - w * MM * scale) / 2),
          }}
          className={sheet ? "relative bg-white shadow-[0_0_0_1px_#c9ced8,0_2px_12px_rgba(0,0,0,.08)]" : ""}
        >
          {cheque}
        </div>
      </div>
      <p className="text-[12px] text-gray-500 mt-3">
        {sheet
          ? `${letter ? "US Letter" : "A4"} sheet (${w} × ${h} mm) · cheque ${p.width} × ${p.height} mm${upright(p) ? ", upright" : ""}${p.feedCentre ? ", centred" : ""} at ${+(feedAt(p)[0] + p.calX).toFixed(2)}, ${+(feedAt(p)[1] + p.calY).toFixed(2)} mm from top-left${p.pageMode === "cheque" ? " · paper is set to cheque-sized, so this view is only for reference" : ""}`
          : `${p.name} · ${p.width} × ${p.height} mm`}
        {sheet ? "" : layout ? " · drag fields to position them" : tab === "write" ? " · click a field to edit it" : ""}
      </p>
    </Card>
  );
}

// The only thing on the page when printing: the cheque at its real size,
// placed where the layout's paper, offsets and calibration put it.
// A queue (job.items) prints one cheque per page, each placed the same way.
function PrintRoot({ job }) {
  const { p, d, mode } = job;
  const items = job.items || [d];
  const [pw, ph] = upright(p) ? [p.height, p.width] : [p.width, p.height];
  const page = p.pageMode === "cheque" ? `${pw}mm ${ph}mm` : p.pageMode === "a4" ? "A4" : "letter";
  const onSheet = p.pageMode !== "cheque";
  // each page's box: a hair under the paper's height, so a page never
  // spills onto a blank extra one
  const [sw, sh] = p.pageMode === "cheque" ? [pw, ph] : SHEETS[p.pageMode] || SHEETS.a4;
  const cheque = (x) => (
    <div style={{ transformOrigin: "0 0", transform: p.printScale && p.printScale !== 100 ? `scale(${100 / p.printScale})` : undefined }}>
      <OnSheet p={p} left={(onSheet ? feedAt(p)[0] : 0) + p.calX} top={(onSheet ? feedAt(p)[1] : 0) + p.calY}>
        <ChequeView p={p} d={x} mode={mode} />
      </OnSheet>
    </div>
  );
  return (
    <div id="cheque-print-root">
      <style>{`
        @page { size: ${page}; margin: 0; }
        @media screen { #cheque-print-root { display: none; } }
        @media print {
          html, body { background: #fff !important; height: auto !important; overflow: visible !important; }
          body > *:not(#cheque-print-root) { display: none !important; }
          #cheque-print-root { display: block; position: relative; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          .cheque-print-page { break-after: page; page-break-after: always; }
          .cheque-print-page:last-child { break-after: auto; page-break-after: auto; }
        }
      `}</style>
      {/* enlarged by as much as the printer shrinks, so it comes out 1:1 */}
      {items.length === 1
        ? cheque(items[0])
        : items.map((x, i) => (
            <div key={i} className="cheque-print-page" style={{ position: "relative", width: `${sw}mm`, height: `${sh - 1}mm`, overflow: "hidden" }}>
              {cheque(x)}
            </div>
          ))}
    </div>
  );
}

const upright = (p) => p.orient === "left" || p.orient === "right";

const SHEETS = { a4: [210, 297], letter: [215.9, 279.4] };
// Where the cheque's top-left corner sits on the sheet, in mm, before
// printer calibration: the set offsets, or centred left to right at the
// set offset from the top.
function feedAt(p) {
  if (!p.feedCentre) return [p.feedX, p.feedY];
  const sw = (SHEETS[p.pageMode] || SHEETS.a4)[0];
  return [(sw - (upright(p) ? p.height : p.width)) / 2, p.feedY];
}

// Places the cheque with its top-left corner `left`, `top` mm from the
// paper's, turned the way it goes into the printer. Upright with the top
// edge on the left, the cheque reads bottom to top; on the right, top to
// bottom.
function OnSheet({ p, left, top, children }) {
  const turn = p.orient === "left" ? { top: `${p.width}mm`, transform: "rotate(-90deg)" }
    : p.orient === "right" ? { left: `${p.height}mm`, transform: "rotate(90deg)" } : null;
  const [w, h] = upright(p) ? [p.height, p.width] : [p.width, p.height];
  return (
    <div style={{ position: "absolute", left: `${left}mm`, top: `${top}mm`, width: `${w}mm`, height: `${h}mm` }}>
      <div style={{ position: "absolute", left: 0, top: 0, transformOrigin: "0 0", ...turn }}>{children}</div>
    </div>
  );
}

// A number box that lets "12." or "" be typed on the way to a number: it
// shows the draft while focused and the saved value otherwise.
function NumInput({ value, onChange, step }) {
  const [draft, setDraft] = useState(null);
  return (
    <input
      type="number"
      step={step}
      value={draft ?? (value ?? "")}
      onFocus={() => setDraft(String(value ?? ""))}
      onBlur={() => setDraft(null)}
      onChange={(e) => {
        setDraft(e.target.value);
        const n = Number(e.target.value);
        if (e.target.value !== "" && isFinite(n)) onChange(n);
      }}
      className={`${inputCls} tabular-nums`}
    />
  );
}
