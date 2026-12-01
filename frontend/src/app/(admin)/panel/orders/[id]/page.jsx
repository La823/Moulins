"use client";

import { useState, useEffect, useRef } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowRight, Check, ChevronDown, CirclePlus, ClipboardList, FileText, History, ImagePlus, Images, MessageCircle, PackageOpen, Pencil,
  Phone, Plus, Printer, Receipt, RotateCcw, Save, Send, ShoppingCart, Trash2, TriangleAlert, Truck, X,
} from "lucide-react";
import { apiFetch } from "@/lib/api";
import { NEXT_ORDER_STATUS, ORDER_FLOW, ORDER_STATUS, ORDER_STATUSES, stepLabel } from "@/components/admin/orders/status";
import PageHeader, { bandBtn, bandGhostBtn } from "@/components/admin/ui/PageHeader";
import { Btn, Card, DateField, Empty, Field, Popover, Segmented, StatusBadge, cardCls, inputCls, useToast } from "@/components/admin/ui/kit";
import { fmtWhen } from "@/lib/format";
import PackerPicker from "@/components/admin/orders/PackerPicker";
import { useRateHistory, ProductHistoryPanel } from "@/components/admin/MargRateHistory";
import { useAuth } from "@/context/AuthContext";
import MargBatchPickerModal from "@/components/admin/MargBatchPickerModal";
import OrderTransport from "@/components/admin/orders/OrderTransport";
import OrderPacking from "@/components/admin/orders/OrderPacking";
import { useBreadcrumbTitle, BackLink } from "@/components/admin/Breadcrumbs";
import ProductPicker, { entryBoxOpen, parseRate, usePastRatesDrawer } from "@/components/admin/orders/ProductPicker";

// Months until a Marg batch expiry ("YYYYMMDD"); null when it doesn't parse.
function monthsToExpiry(raw) {
  const t = raw?.trim();
  if (!t || t.length !== 8) return null;
  const now = new Date();
  return (Number(t.slice(0, 4)) - now.getFullYear()) * 12 + (Number(t.slice(4, 6)) - 1 - now.getMonth());
}

// An order event's icon, by its type ("status.packed", "item.added", …).
function eventIcon(type = "") {
  const [a, b] = type.split(".");
  if (a === "status") return ORDER_STATUS[b]?.icon || ArrowRight;
  if (a === "item") return b === "removed" ? Trash2 : b === "added" ? Plus : Pencil;
  return { order: CirclePlus, photo: Images, marg: Receipt, delivery: Truck, packing: PackageOpen }[a] || History;
}

const LOWER_TAB_KEY = "orderDetail.tab";

// Marg stock comes back as a float; whole numbers drop the ".00".
function formatStock(n) {
  const v = Number(n) || 0;
  return Number.isInteger(v) ? String(v) : v.toFixed(2);
}

// Marg batch expiry comes back as raw "YYYYMMDD" (e.g. "20270701") —
// render it as a readable date, falling back to the raw string if it
// doesn't parse (e.g. the placeholder all-spaces value for empty batches).
// Marg's raw "YYYYMMDD" expiry, shown as "MM/YYYY".
//
// The day is dropped deliberately: a batch expires at the end of its stated
// month, so a day implies a precision the date does not carry — Marg stores
// the first of the month regardless of when the batch actually lapses.
// a bill attached as a PDF rather than a photo (by its file name)
const isPdf = (url) => /\.pdf($|\?)/i.test(url || "");

function formatBatchExpiry(raw) {
  const trimmed = raw?.trim();
  if (!trimmed || trimmed.length !== 8) return trimmed || "";
  return `${trimmed.slice(4, 6)}/${trimmed.slice(0, 4)}`;
}

export default function AdminOrderDetail() {
  const { id } = useParams();
  const router = useRouter();
  const { user } = useAuth();
  const canEdit = user?.role === "admin" || (user?.permissions || []).includes("orders_edit");

  const [order, setOrder] = useState(null);
  useBreadcrumbTitle(order ? `Order ${order.id.slice(0, 8)}` : null);
  const [loading, setLoading] = useState(true);
  // messages go to the toast (an empty one, from clearing, is dropped)
  const [toast, say] = useToast();
  const setError = (m) => m && say(m, true);
  const setSuccess = (m) => m && say(m);

  // Editable items state (local copy)
  const [items, setItems] = useState([]);

  // Delivery form
  const [delivery, setDelivery] = useState({
    delivery_person: "",
    tracking_number: "",
    expected_delivery: "",
    delivery_notes: "",
    eway_bill_number: "",
  });
  const [savingDelivery, setSavingDelivery] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [uploadingTracking, setUploadingTracking] = useState(false);
  const [showMargModal, setShowMargModal] = useState(false);
  const [margResend, setMargResend] = useState(false); // send again after changes
  const [sendingWhatsApp, setSendingWhatsApp] = useState(false);
  const [sendLog, setSendLog] = useState([]);
  const [batchInfoByItem, setBatchInfoByItem] = useState({}); // { [order_item_id]: {curbatch, exp, marg_linked} }

  const loadSendLog = () =>
    apiFetch(`/admin/orders/${id}/send-log`)
      .then((data) => setSendLog(data.entries || []))
      .catch(() => {});

  const handleSendWhatsApp = async () => {
    setSendingWhatsApp(true);
    try {
      const { message, phone } = await apiFetch(`/admin/orders/${id}/whatsapp-message`);
      const digits = phone.replace(/[^\d]/g, "");
      window.open(`https://wa.me/${digits}?text=${encodeURIComponent(message)}`, "_blank");
      await apiFetch(`/admin/orders/${id}/whatsapp-sent`, {
        method: "POST",
        body: JSON.stringify({ key: "order_received_whatsapp", phone }),
      });
      loadSendLog();
    } catch (err) {
      say(err.message || "Could not prepare the WhatsApp message", true);
    } finally {
      setSendingWhatsApp(false);
    }
  };

  const lastSent = (templateKey) =>
    sendLog.find((e) => e.template_key === templateKey);

  const [printingPDF, setPrintingPDF] = useState(false);

  // apiFetch always parses JSON, so the PDF download uses a plain fetch
  // with the same Bearer token, opening the resulting blob in a new tab.
  // The tab is opened synchronously (before the await) so it's still tied
  // to the click gesture — opening it only after the fetch resolves gets
  // silently blocked as a popup by most browsers.
  const handlePrintPDF = async () => {
    const newTab = window.open("", "_blank");
    setPrintingPDF(true);
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080";
      const token = localStorage.getItem("token");
      const res = await fetch(`${apiUrl}/admin/orders/${id}/pdf`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(await res.text() || "Could not generate PDF");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      if (newTab) {
        newTab.location.href = url;
      } else {
        window.open(url, "_blank");
      }
      loadSendLog();
    } catch (err) {
      say(err.message || "Could not make the PDF", true);
      newTab?.close();
    } finally {
      setPrintingPDF(false);
    }
  };

  const loadOrder = () =>
    apiFetch(`/orders/${id}`).then((data) => {
      setOrder(data);
      setItems(data.items || []);
      setDelivery({
        delivery_person: data.delivery_person || "",
        tracking_number: data.tracking_number || "",
        expected_delivery: data.expected_delivery || "",
        delivery_notes: data.delivery_notes || "",
        eway_bill_number: data.eway_bill_number || "",
      });
      return data;
    });

  // Fetch order
  useEffect(() => {
    loadOrder()
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
    loadSendLog();
  }, [id]);

  // Live Marg batches per item (earliest expiry first, FEFO) — powers the
  // inline batch dropdown. The dropdown's own value is item.selected_batch_code
  // (persisted server-side, defaulting to the earliest-expiry batch here if
  // nothing's been picked yet).
  const loadBatchOptions = () =>
    apiFetch(`/admin/orders/${id}/marg-batch-options`)
      .then((data) => {
        const map = {};
        (data.items || []).forEach((it) => {
          map[it.order_item_id] = {
            batches: it.batches || [],
            defaultCode: it.default_code || "",
            margLinked: !!it.marg_linked,
          };
        });
        setBatchInfoByItem(map);
      })
      .catch(() => {});

  useEffect(() => {
    loadBatchOptions();
  }, [id]);

  // The server splits a line over more batches when its batch has less
  // stock than the line asks (on confirming, a quantity or batch change and
  // sending to Marg), adding lines; re-read the lines and their batch lists.
  const reloadLines = () => Promise.all([loadOrder(), loadBatchOptions()]).catch(() => {});

  const handleSelectBatch = async (item, batchCode) => {
    const previous = item.selected_batch_code ?? null;
    setItems((prev) =>
      prev.map((i) => (i.id === item.id ? { ...i, selected_batch_code: batchCode } : i))
    );
    try {
      await apiFetch(`/admin/orders/${id}/items/${item.id}/batch`, {
        method: "PUT",
        body: JSON.stringify({ batch_code: batchCode }),
      });
      // a batch with less stock than the line splits it into more lines
      reloadLines();
    } catch (err) {
      // refused (e.g. the batch just ran out) — put the old choice back
      setItems((prev) =>
        prev.map((i) => (i.id === item.id ? { ...i, selected_batch_code: previous } : i))
      );
      setError(err.message);
    }
  };

  // --- Status change ---
  // sending to packing first asks who packs it (PackerPicker), instead of the confirm
  const [choosingPacker, setChoosingPacker] = useState(false);
  const [sendingToPacking, setSendingToPacking] = useState(false);
  const handleStatusChange = async (newStatus, packer) => {
    if (newStatus === order.status) return;
    if (newStatus === "packing" && packer === undefined) {
      setChoosingPacker(true);
      return;
    }
    if (newStatus !== "packing" && !confirm(`Change the status to "${ORDER_STATUS[newStatus]?.label || newStatus}"? The partner is told.`)) return;
    if (newStatus === "packing") setSendingToPacking(true);
    try {
      await apiFetch(`/admin/orders/${id}/status`, {
        method: "PUT",
        body: JSON.stringify({ status: newStatus, ...(packer ? { packing_assignee: packer } : {}) }),
      });
      setChoosingPacker(false);
      setOrder((prev) => ({ ...prev, status: newStatus }));
      reloadLines(); // confirming splits lines a batch can't fill
      setSuccess(newStatus === "packing" ? "Sent to packing" : `${ORDER_STATUS[newStatus]?.label || "Status updated"} — the partner is told`);
    } catch (err) {
      setError(err.message);
    } finally {
      setSendingToPacking(false);
    }
  };

  // --- Save delivery details ---
  const handleSaveDelivery = async () => {
    if (!confirm("Save these delivery detail changes? The partner will see this update.")) return;
    setSavingDelivery(true);
    setError("");
    try {
      await apiFetch(`/admin/orders/${id}/details`, {
        method: "PUT",
        body: JSON.stringify({
          delivery_person: delivery.delivery_person || null,
          tracking_number: delivery.tracking_number || null,
          expected_delivery: delivery.expected_delivery || null,
          delivery_notes: delivery.delivery_notes || null,
          eway_bill_number: delivery.eway_bill_number || null,
        }),
      });
      loadOrder().catch(() => {});
      setSuccess("Delivery details saved");
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingDelivery(false);
    }
  };

  // --- Update item quantity ---
  const [qtyDrafts, setQtyDrafts] = useState({}); // { [itemId]: string } — pending textbox edits, not yet saved

  // Quantities move in whole multiples of the product's MOQ (item.moq; 1
  // when none is set): − and + step to the multiple below / above, a typed
  // number snaps to the nearest one, and nothing goes under one MOQ.
  const stepOf = (item) => (item.moq > 0 ? item.moq : 1);
  const snapNearest = (qty, step) => Math.max(step, Math.round(qty / step) * step);
  const qtyDown = (item) => Math.floor((item.quantity - 1) / stepOf(item)) * stepOf(item);
  const qtyUp = (item) => Math.ceil((item.quantity + 1) / stepOf(item)) * stepOf(item);

  const handleUpdateItem = async (itemId, newQty) => {
    if (!Number.isInteger(newQty) || newQty < 1) return;
    try {
      await apiFetch(`/admin/orders/${id}/items/${itemId}`, {
        method: "PUT",
        body: JSON.stringify({ quantity: newQty }),
      });
      setItems((prev) =>
        prev.map((i) => (i.id === itemId ? { ...i, quantity: newQty } : i))
      );
      reloadLines();
      setSuccess("Item quantity updated");
    } catch (err) {
      setError(err.message);
    }
  };

  const commitQtyDraft = (item) => {
    const raw = qtyDrafts[item.id];
    setQtyDrafts((prev) => {
      const next = { ...prev };
      delete next[item.id];
      return next;
    });
    if (raw === undefined) return;
    const parsed = parseInt(raw, 10);
    if (!Number.isInteger(parsed) || parsed < 1) return;
    const snapped = snapNearest(parsed, stepOf(item));
    if (snapped === item.quantity) return;
    handleUpdateItem(item.id, snapped);
  };

  // --- Update item rate ---
  // Rates are filled in when the order is received, so a line stays blank
  // until someone prices it. Clearing the box sends null rather than 0 —
  // "not priced yet" and "priced at zero" are different statements.
  const [rateDrafts, setRateDrafts] = useState({}); // { [itemId]: string }

  const [savingRates, setSavingRates] = useState(false);

  // Parses a draft box into the value that would be saved: null for an empty
  // box (unpriced), undefined for something unparseable, which is left alone
  // rather than being written as a guess.
  const parseRate = (raw) => {
    const trimmed = String(raw ?? "").trim();
    if (trimmed === "") return null;
    const n = Number(trimmed);
    return Number.isFinite(n) && n >= 0 ? n : undefined;
  };

  // The rate shown for a line: the draft if it is being edited, else what is
  // saved. Totals are computed from this so the figures move as you type
  // without anything being written.
  const effectiveRate = (item) =>
    item.id in rateDrafts ? parseRate(rateDrafts[item.id]) : item.rate ?? null;

  const lineTotalOf = (item) => {
    const r = effectiveRate(item);
    return r == null || r === undefined ? null : r * item.quantity;
  };

  // Only the lines whose rate actually differs from what is stored.
  const pendingRateChanges = items.flatMap((item) => {
    if (!(item.id in rateDrafts)) return [];
    const next = parseRate(rateDrafts[item.id]);
    if (next === undefined) return []; // unparseable — ignore, don't save
    const current = item.rate == null ? null : Number(item.rate);
    if (next === current) return [];
    return [{ item_id: item.id, rate: next }];
  });
  const pendingRateIds = new Set(pendingRateChanges.map((c) => c.item_id));

  // A rate may never be lower than the purchase rate of the line's batch
  // (the one picked, else the default one); the server refuses it too.
  const purchaseOf = (item) => {
    const info = batchInfoByItem[item.id];
    const code = item.selected_batch_code || info?.defaultCode || "";
    const b = (info?.batches || []).find((x) => x.code === code);
    return b?.prate > 0 ? { prate: Number(b.prate), batch: b.curbatch || code } : null;
  };
  const belowPurchase = (item, rate) => {
    const p = purchaseOf(item);
    return p && rate != null && rate !== undefined && rate < p.prate - 0.005 ? p : null;
  };
  const tooLow = pendingRateChanges.flatMap((c) => {
    const item = items.find((i) => i.id === c.item_id);
    const p = item && belowPurchase(item, c.rate);
    return p ? [`${item.product_name}: ₹${c.rate} is below the purchase rate ₹${p.prate} (batch ${p.batch})`] : [];
  });

  // Staff remark per line and freight for the order. Like rates, both stay
  // local until Save and go out in the same single request.
  const [remarkDrafts, setRemarkDrafts] = useState({}); // { [itemId]: string }
  const [freightDraft, setFreightDraft] = useState(undefined); // undefined = untouched

  const pendingRemarkChanges = items.flatMap((item) => {
    if (!(item.id in remarkDrafts)) return [];
    const next = String(remarkDrafts[item.id] ?? "").trim();
    if (next === (item.remarks ?? "").trim()) return [];
    return [{ item_id: item.id, remarks: next === "" ? null : next }];
  });

  // undefined = nothing to send; null = clear; number = set.
  const pendingFreight = (() => {
    if (freightDraft === undefined) return undefined;
    const next = parseRate(freightDraft);
    if (next === undefined) return undefined; // unparseable — ignore
    const current = order?.freight == null ? null : Number(order.freight);
    return next === current ? undefined : next;
  })();

  const pendingCount =
    pendingRateChanges.length + pendingRemarkChanges.length + (pendingFreight !== undefined ? 1 : 0);

  const discardAll = () => {
    setRateDrafts({});
    setRemarkDrafts({});
    setFreightDraft(undefined);
  };

  const handleSaveRates = async () => {
    if (pendingCount === 0) return;
    if (tooLow.length > 0) {
      setError(`A rate can't be lower than the purchase rate. ${tooLow.join("; ")}.`);
      return;
    }
    setSavingRates(true);
    try {
      // One request for the whole order: the database is in Sydney and each
      // round trip costs ~400ms, so saving field by field would crawl.
      const body = { rates: pendingRateChanges, remarks: pendingRemarkChanges };
      if (pendingFreight !== undefined) body.freight = pendingFreight;
      await apiFetch(`/admin/orders/${id}/rates`, { method: "PUT", body: JSON.stringify(body) });
      discardAll();
      // line_total is generated by the database, so re-read rather than
      // keeping a second copy here that could disagree with it.
      await loadOrder();
      setSuccess(`Saved ${pendingCount} change${pendingCount === 1 ? "" : "s"}`);
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingRates(false);
    }
  };

  const money = (v) =>
    v == null
      ? null
      : Number(v).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  // --- Delete item ---
  const handleDeleteItem = async (itemId, itemName) => {
    if (!confirm(`Remove "${itemName}" from this order?`)) return;
    try {
      await apiFetch(`/admin/orders/${id}/items/${itemId}`, {
        method: "DELETE",
      });
      setItems((prev) => prev.filter((i) => i.id !== itemId));
      loadOrder().catch(() => {});
      setSuccess("Item removed from order");
    } catch (err) {
      setError(err.message);
    }
  };

  // --- Add products to the order ---
  // The same product browser as the new-order page (ProductPicker), in a
  // window: Enter on a product adds it with its quantity, rate and batch; on
  // a product already on the order, it changes whichever of those changed.
  const [addingOpen, setAddingOpen] = useState(false);
  const [pastRatesOpen, togglePastRates] = usePastRatesDrawer();

  // --- Bills / Packing / Delivery / Activity: one tab at a time, the last
  // one picked remembered between orders ---
  const [lowerTab, setLowerTabState] = useState(() => {
    try {
      return localStorage.getItem(LOWER_TAB_KEY) || "bills";
    } catch {
      return "bills";
    }
  });
  const setLowerTab = (t) => {
    setLowerTabState(t);
    try {
      localStorage.setItem(LOWER_TAB_KEY, t);
    } catch {}
  };

  const commitToOrder = async ({ product, qty, rate, batch }) => {
    setError("");
    const r = parseRate(rate);
    const existing = items.find((i) => i.product_id === product.id);
    try {
      if (!existing) {
        const res = await apiFetch(`/admin/orders/${id}/items`, {
          method: "POST",
          body: JSON.stringify({ product_id: product.id, product_name: product.name, quantity: qty, rate: r, batch_code: batch?.code || null }),
        });
        // Render the new row straight from the POST's own response instead
        // of waiting on a re-fetch — the hosted database is in another region.
        if (res?.item_id) {
          setItems((prev) => [
            ...prev,
            {
              id: res.item_id,
              order_id: id,
              product_id: product.id,
              product_name: product.name,
              quantity: qty,
              moq: product.moq || 0,
              rate: r,
              selected_batch_code: batch?.code || null,
            },
          ]);
        }
        setSuccess(`${product.name} added to order`);
      } else {
        const batchChanged = batch?.code && batch.code !== existing.selected_batch_code;
        const jobs = [];
        if (qty !== existing.quantity) {
          jobs.push(apiFetch(`/admin/orders/${id}/items/${existing.id}`, { method: "PUT", body: JSON.stringify({ quantity: qty }) }));
        }
        if (!jobs.length && !batchChanged && (existing.rate ?? null) === r) return;
        // the batch first: the rate is checked against its batch's purchase rate
        if (batchChanged) {
          await apiFetch(`/admin/orders/${id}/items/${existing.id}/batch`, { method: "PUT", body: JSON.stringify({ batch_code: batch.code }) });
        }
        if ((existing.rate ?? null) !== r) {
          jobs.push(apiFetch(`/admin/orders/${id}/rates`, { method: "PUT", body: JSON.stringify({ rates: [{ item_id: existing.id, rate: r }] }) }));
        }
        await Promise.all(jobs);
        setItems((prev) =>
          prev.map((i) => (i.id === existing.id ? { ...i, quantity: qty, rate: r, selected_batch_code: batch?.code || i.selected_batch_code } : i)),
        );
        setSuccess(`${product.name} updated`);
      }
      // Reconcile in the background, batch options too (keyed by order line).
      Promise.all([loadOrder(), loadBatchOptions()]).catch(() => {});
    } catch (err) {
      setError(err.message);
    }
  };

  // --- Bill photo upload ---
  const handlePhotoUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setUploadingPhoto(true);
    setError("");
    try {
      const { upload_url, key } = await apiFetch("/admin/orders/upload-url", {
        method: "POST",
        body: JSON.stringify({ filename: file.name }),
      });
      await fetch(upload_url, {
        method: "PUT",
        body: file,
        headers: { "Content-Type": file.type },
      });
      await apiFetch(`/admin/orders/${id}/photos`, {
        method: "POST",
        body: JSON.stringify({ image_key: key }),
      });
      loadOrder().catch(() => {});
      setSuccess("Bill attached");
    } catch (err) {
      setError(err.message);
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleDeletePhoto = async (photoId, label = "Bill photo") => {
    if (!confirm(`Remove this ${label.toLowerCase()}?`)) return;
    try {
      await apiFetch(`/admin/orders/photos/${photoId}`, { method: "DELETE" });
      loadOrder().catch(() => {});
      setSuccess(`${label} removed`);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleTrackingUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setUploadingTracking(true);
    setError("");
    try {
      const { upload_url, key } = await apiFetch(`/admin/orders/${id}/tracking-upload-url`, {
        method: "POST",
        body: JSON.stringify({ filename: file.name }),
      });
      await fetch(upload_url, {
        method: "PUT",
        body: file,
        headers: { "Content-Type": file.type },
      });
      await apiFetch(`/admin/orders/${id}/photos`, {
        method: "POST",
        body: JSON.stringify({ image_key: key, photo_type: "tracking" }),
      });
      loadOrder().catch(() => {});
      setSuccess("Tracking image attached");
    } catch (err) {
      setError(err.message);
    } finally {
      setUploadingTracking(false);
    }
  };

  // What this partner was charged before for each product on the order
  // (Marg bills and earlier orders) — the hint under each line's rate.
  // The batch picked on each line (its Marg name), whose purchases the panel shows.
  const lineBatchOf = (item) => {
    const info = batchInfoByItem[item.id];
    const code = item.selected_batch_code || info?.defaultCode || "";
    return (info?.batches || []).find((b) => b.code === code)?.curbatch || "";
  };
  const rateHistory = useRateHistory(
    order?.user_id,
    items.map((i) => i.product_id),
    id,
    items.map((i) => lineBatchOf(i) && `${i.product_id}:${lineBatchOf(i)}`).filter(Boolean),
  );

  // The selected order line, whose history the side panel shows. Defaults
  // to the first line; ↑/↓ move it unless the cursor is in a field (where
  // the arrows keep their usual job, e.g. stepping a quantity).
  const [selectedLine, setSelectedLine] = useState(null);
  const selectedIndex = Math.max(0, items.findIndex((it) => it.id === selectedLine));
  const selectedItem = items[selectedIndex];
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const el = e.target;
      if (el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName))) return;
      if (!items.length) return;
      e.preventDefault();
      const cur = Math.max(0, items.findIndex((it) => it.id === selectedLine));
      const next = e.key === "ArrowDown" ? Math.min(items.length - 1, cur + 1) : Math.max(0, cur - 1);
      setSelectedLine(items[next].id);
      document.querySelector(`[data-order-line="${items[next].id}"]`)?.scrollIntoView({ block: "nearest" });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [items, selectedLine]);
  // The side panel starts level with the Order Items card, not the top of
  // the page; re-measured whenever the content above the card changes height.
  const layoutRef = useRef(null);
  const itemsCardRef = useRef(null);
  const [panelTop, setPanelTop] = useState(0);
  const hasItems = items.length > 0;
  useEffect(() => {
    const layout = layoutRef.current;
    const card = itemsCardRef.current;
    if (!layout || !card) return;
    const ro = new ResizeObserver(() => {
      setPanelTop(Math.max(0, card.getBoundingClientRect().top - layout.getBoundingClientRect().top));
    });
    ro.observe(layout.firstElementChild || layout);
    return () => ro.disconnect();
  }, [hasItems, loading]);
  const historyPanel = (
    <ProductHistoryPanel
      productName={selectedItem?.product_name}
      history={selectedItem ? rateHistory?.products?.[selectedItem.product_id] : null}
      data={rateHistory}
      position={selectedIndex}
      count={items.length}
      lineBatch={selectedItem ? lineBatchOf(selectedItem) : ""}
    />
  );

  // --- Loading ---
  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-6 bg-gray-100 rounded w-1/4 animate-pulse" />
        <div className="h-40 bg-gray-100 rounded animate-pulse" />
        <div className="h-40 bg-gray-100 rounded animate-pulse" />
      </div>
    );
  }

  if (!order) {
    return (
      <div className="text-center py-16">
        <p className="text-sm text-gray-400">Order not found</p>
        <Link
          href="/panel/orders"
          className="text-sm text-blue-600 hover:underline mt-2 inline-block"
        >
          Back to orders
        </Link>
      </div>
    );
  }

  const billPhotos = (order.photos || []).filter((p) => (p.photo_type || "bill") === "bill");
  const trackingPhotos = (order.photos || []).filter((p) => p.photo_type === "tracking");

  return (
    <div ref={layoutRef} className="xl:flex xl:items-start xl:gap-4">
    <div className="max-w-6xl xl:flex-1 min-w-0">
      {/* Header: the partner, the order's steps and the next one, and the
          order's actions (WhatsApp, PDF, Marg) */}
      <PageHeader
        icon={ShoppingCart}
        above={<BackLink fallback="/panel/orders" fallbackLabel="All orders" className="inline-flex items-center gap-1 text-[13px] text-white/60 hover:text-white transition-colors" />}
        title={order.user_name || "Order"}
        subtitle={
          <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            {order.user_phone && (
              <span className="inline-flex items-center gap-1 tabular-nums"><Phone className="size-3.5" /> {order.user_phone}</span>
            )}
            <span>Placed {fmtWhen(order.created_at)}</span>
            <span className="tabular-nums" title={`Order ID ${order.id}`}>
              {order.marg_order_no ? `Marg order #${order.marg_order_no}` : `Order ${order.id.slice(0, 8)}`}
            </span>
          </span>
        }
        actions={
          <>
            <button type="button" onClick={handleSendWhatsApp} disabled={sendingWhatsApp} className={bandGhostBtn(false)}
              title={lastSent("order_received_whatsapp") ? `Order-received message last sent ${fmtWhen(lastSent("order_received_whatsapp").sent_at)}` : "Send the order-received message on WhatsApp"}>
              <MessageCircle className="size-4" /> {sendingWhatsApp ? "Preparing…" : "WhatsApp"}
              {lastSent("order_received_whatsapp") && <Check className="size-3.5 text-emerald-300" strokeWidth={3} />}
            </button>
            {order.status !== "pending" && (
              <button type="button" onClick={handlePrintPDF} disabled={printingPDF} className={bandGhostBtn(false)}
                title={lastSent("order_pdf_printed") ? `Last printed by ${lastSent("order_pdf_printed").sent_by_name || "staff"}, ${fmtWhen(lastSent("order_pdf_printed").sent_at)}` : "Print the order sheet"}>
                <Printer className="size-4" /> {printingPDF ? "Preparing…" : "Print PDF"}
                {lastSent("order_pdf_printed") && <Check className="size-3.5 text-emerald-300" strokeWidth={3} />}
              </button>
            )}
            {order.marg_order_no && !order.marg_changed_at ? (
              <span className="h-10 inline-flex items-center gap-1.5 px-3.5 rounded-lg text-[14px] font-medium bg-emerald-400/15 text-emerald-200 ring-1 ring-emerald-300/30"
                title={order.marg_pushed_at ? `Sent ${fmtWhen(order.marg_pushed_at)}` : undefined}>
                <Check className="size-4" strokeWidth={2.5} /> In Marg #{order.marg_order_no}
              </span>
            ) : order.marg_order_no ? (
              canEdit && ["confirmed", "packing", "packed"].includes(order.status) ? (
                <button type="button" onClick={() => { setMargResend(true); setShowMargModal(true); }} className="h-10 inline-flex items-center gap-2 px-4 rounded-lg text-[14px] font-semibold bg-amber-400 text-navy-950 hover:bg-amber-300">
                  <Send className="size-4" /> Send to Marg again
                </button>
              ) : (
                <span className="h-10 inline-flex items-center gap-1.5 px-3.5 rounded-lg text-[14px] font-medium bg-amber-400/15 text-amber-200 ring-1 ring-amber-300/30">
                  <TriangleAlert className="size-4" /> Changed since sent to Marg
                </span>
              )
            ) : (
              canEdit &&
              // the server takes confirmed, sent-to-packing and packed orders
              ["confirmed", "packing", "packed"].includes(order.status) && (
                <button type="button" onClick={() => { setMargResend(false); setShowMargModal(true); }} className={bandBtn(false)}>
                  <Send className="size-4" /> Send to Marg
                </button>
              )
            )}
          </>
        }
      >
        <OrderSteps status={order.status} canEdit={canEdit} busy={sendingToPacking} onStatus={handleStatusChange} />
      </PageHeader>

      {/* changed after it was sent: Marg no longer matches the order */}
      {order.marg_order_no && order.marg_changed_at && (
        <div className="mb-5 flex items-start gap-3 px-4 py-3 rounded-xl bg-amber-50 ring-1 ring-inset ring-amber-200 text-[14px] text-amber-900">
          <TriangleAlert className="size-5 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Changed after it was sent to Marg (order #{order.marg_order_no})</p>
            <p className="text-[13px] text-amber-800 mt-0.5">
              Last change {fmtWhen(order.marg_changed_at)}. Send it again to make a new Marg order with the current products and quantities, then delete
              order #{order.marg_order_no} in Marg.
            </p>
          </div>
        </div>
      )}
      {order.marg_replaced_order_nos?.length > 0 && (
        <p className="mb-5 flex items-center gap-2 text-[13px] text-gray-600">
          <Receipt className="size-4 text-gray-400" />
          Sent again after changes. Earlier Marg order{order.marg_replaced_order_nos.length > 1 ? "s" : ""}{" "}
          <b className="text-gray-900 tabular-nums">{order.marg_replaced_order_nos.map((n) => "#" + n).join(", ")}</b> should be deleted in Marg.
        </p>
      )}

      <div className="space-y-6">
        {/* Order details: transport, when it was placed, the partner's notes */}
        <Card title="Order details" icon={ClipboardList}>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-[14px]">
            <OrderTransport order={order} canEdit={canEdit} onSaved={() => loadOrder().catch(() => {})} />
            <div>
              <span className="text-[13px] text-gray-500">Placed</span>
              <p className="text-gray-900">{fmtWhen(order.created_at)}</p>
            </div>
          </div>
          {order.notes && (
            <div className="mt-4 pt-3 border-t border-gray-100">
              <span className="text-[13px] text-gray-500">Partner&apos;s notes</span>
              <p className="text-[14px] text-gray-800 mt-1 whitespace-pre-wrap">{order.notes}</p>
            </div>
          )}
        </Card>

        {/* Order Items — Editable */}
        <div ref={itemsCardRef} className={`${cardCls} p-5`}>
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <h3 className="text-[15px] font-semibold text-gray-900">Items</h3>
            <span className="text-[13px] text-gray-500 tabular-nums">{items.length} line{items.length === 1 ? "" : "s"}</span>
            {canEdit && (
              <span className="text-[12px] font-medium text-amber-800 bg-amber-50 ring-1 ring-inset ring-amber-200 px-2 py-0.5 rounded-full">
                Edits are visible to the partner
              </span>
            )}
            {canEdit && (
              <Btn size="sm" icon={Plus} onClick={() => setAddingOpen(true)} className="ml-auto">Add products</Btn>
            )}
          </div>

          {items.length === 0 ? (
            <Empty icon={ShoppingCart} title="No items in this order">{canEdit ? "Add products to start it." : null}</Empty>
          ) : (
            <>
            <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-b border-gray-100">
                  <th className="text-left py-2 pl-3 text-[11px] font-semibold text-gray-500 uppercase tracking-wide">Product</th>
                  <th className="text-left py-2 pl-3 text-[11px] font-semibold text-gray-500 uppercase tracking-wide">Batch</th>
                  <th className="text-right py-2 pr-3 text-[11px] font-semibold text-gray-500 uppercase tracking-wide">MRP</th>
                  <th className="text-left py-2 text-[11px] font-semibold text-gray-500 uppercase tracking-wide">Expiry</th>
                  <th className="text-right py-2 pr-3 text-[11px] font-semibold text-gray-500 uppercase tracking-wide">Stock</th>
                  <th className="text-right py-2 text-[11px] font-semibold text-gray-500 uppercase tracking-wide">Rate</th>
                  <th className="text-center py-2 text-[11px] font-semibold text-gray-500 uppercase tracking-wide">Qty</th>
                  <th className="text-right py-2 pr-3 text-[11px] font-semibold text-gray-500 uppercase tracking-wide">Total</th>
                  <th className="text-left py-2 text-[11px] font-semibold text-gray-500 uppercase tracking-wide">Remarks</th>
                  <th className="w-8"><span className="sr-only">Remove</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {items.map((item) => {
                  // the rate's state: yellow = typed but not saved yet (differs
                  // from what's saved), green = saved and the box shows the
                  // saved rate; an unpriced, untouched line stays plain. The
                  // selected line keeps its blue left edge either way.
                  const rateUnsaved = pendingRateIds.has(item.id);
                  const lowFor = rateUnsaved ? belowPurchase(item, effectiveRate(item)) : null;
                  const rateSaved = !rateUnsaved && item.rate != null && !(item.id in rateDrafts && parseRate(rateDrafts[item.id]) === undefined);
                  // colour only where it matters: red when a typed rate is
                  // below the purchase rate (it can't be saved); the selected
                  // line is tinted. An unsaved rate shows amber in its own box.
                  const rowColour = lowFor ? "bg-red-50 hover:bg-red-100/70" : selectedItem?.id === item.id ? "bg-navy-50" : "hover:bg-gray-50";
                  return (
                  <tr
                    key={item.id}
                    data-order-line={item.id}
                    onClick={() => setSelectedLine(item.id)}
                    aria-selected={selectedItem?.id === item.id}
                    title={
                      lowFor
                        ? `Below the purchase rate ₹${lowFor.prate} of batch ${lowFor.batch}: can't be saved`
                        : rateUnsaved
                          ? "Rate changed, not saved yet: press Enter or Save"
                          : rateSaved
                            ? "Rate saved"
                            : undefined
                    }
                    className={`cursor-pointer transition-colors ${rowColour}`}
                  >
                    <td
                      className={`py-2.5 pl-2 pr-2 min-w-[11rem] text-[14px] font-medium text-gray-900 border-l-4 ${
                        selectedItem?.id === item.id ? "border-navy-700" : "border-transparent"
                      }`}
                    >
                      {item.product_name}
                    </td>
                    {(() => {
                      const info = batchInfoByItem[item.id];
                      const batches = info?.batches || [];
                      const currentCode = item.selected_batch_code || info?.defaultCode || "";
                      const currentBatch = batches.find((b) => b.code === currentCode);
                      if (!info || !info.margLinked) {
                        return (
                          <td colSpan={4} className="py-2 pl-3 text-gray-300">
                            {info?.margLinked === false ? "not Marg-linked" : "—"}
                          </td>
                        );
                      }
                      if (batches.length === 0) {
                        return (
                          <td colSpan={4} className="py-2 pl-3 text-amber-600 text-xs">
                            No live batches
                          </td>
                        );
                      }
                      return (
                        <>
                          <td className="py-2 pl-3">
                            {/* The open list shows each batch's expiry and
                                stock to choose by; the closed box shows only
                                the batch code (expiry and stock have their
                                own columns). A native select can't label
                                itself differently from its options, so it
                                sits invisible over a label of just the code. */}
                            <div
                              className={`relative inline-flex items-center gap-1.5 border border-gray-200 rounded-md py-1 pl-2 pr-1.5 bg-white text-[13px] text-navy-800 font-medium whitespace-nowrap focus-within:ring-1 focus-within:ring-gray-400 ${
                                canEdit ? "" : "opacity-50"
                              }`}
                            >
                              {currentBatch?.curbatch || "—"}
                              <svg className="w-3.5 h-3.5 text-gray-400" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" d="m19.5 8.25-7.5 7.5-7.5-7.5" />
                              </svg>
                            <select
                              value={currentCode}
                              disabled={!canEdit}
                              onChange={(e) => handleSelectBatch(item, e.target.value)}
                              aria-label="Batch"
                              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-not-allowed"
                            >
                              {/* a batch with no stock can't be chosen — it stays
                                  listed (greyed) so staff can see it exists */}
                              {batches.map((b) => (
                                <option key={b.code} value={b.code} disabled={!(b.stock > 0)}>
                                  {[
                                    b.curbatch || "—",
                                    formatBatchExpiry(b.exp) && `Exp ${formatBatchExpiry(b.exp)}`,
                                    b.stock > 0 ? `Stock ${formatStock(b.stock)}` : "Out of stock",
                                  ]
                                    .filter(Boolean)
                                    .join(" · ")}
                                </option>
                              ))}
                            </select>
                            </div>
                          </td>
                          <td className="py-2 pr-3 text-right tabular-nums text-gray-700 whitespace-nowrap">
                            {currentBatch?.mrp ? `₹${money(currentBatch.mrp)}` : <span className="text-gray-300">—</span>}
                          </td>
                          {/* red only when the batch is close to expiry (under 6 months) */}
                          <td
                            className={`py-2 whitespace-nowrap tabular-nums ${monthsToExpiry(currentBatch?.exp) != null && monthsToExpiry(currentBatch?.exp) < 6 ? "text-red-600 font-semibold" : "text-gray-700"}`}
                            title={monthsToExpiry(currentBatch?.exp) != null && monthsToExpiry(currentBatch?.exp) < 6 ? "Expires within 6 months" : undefined}
                          >
                            {formatBatchExpiry(currentBatch?.exp) || <span className="text-gray-300 font-normal">—</span>}
                          </td>
                          {/* the chosen batch's stock in Marg — amber when it
                              can't cover this line on its own */}
                          <td
                            className={`py-2 pr-3 text-right tabular-nums ${
                              currentBatch && currentBatch.stock < item.quantity ? "text-amber-600 font-medium" : "text-gray-700"
                            }`}
                            title={currentBatch && currentBatch.stock < item.quantity ? `Only ${formatStock(currentBatch.stock)} in this batch` : undefined}
                          >
                            {currentBatch ? formatStock(currentBatch.stock) : <span className="text-gray-300">—</span>}
                          </td>
                        </>
                      );
                    })()}
                    <td className="py-2">
                      <div className="flex items-center justify-end gap-1">
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        inputMode="decimal"
                        placeholder="—"
                        disabled={!canEdit}
                        value={rateDrafts[item.id] ?? (item.rate ?? "")}
                        onChange={(e) =>
                          setRateDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                        }
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleSaveRates();
                        }}
                        className={`w-24 px-2 py-1.5 text-right border rounded-md text-[13px] tabular-nums focus:outline-none focus:ring-1 focus:ring-gray-400 disabled:bg-gray-50 disabled:text-gray-400 ${
                          item.id in rateDrafts && belowPurchase(item, effectiveRate(item))
                            ? "border-red-400 bg-red-50 text-red-700"
                            : item.id in rateDrafts
                              ? "border-amber-300 bg-amber-50"
                              : "border-gray-200"
                        }`}
                      />
                      {/* Reverts this one line to its last saved rate. Takes
                          up no width when the line is unedited, so the column
                          does not shift as rates are typed. */}
                      <button
                        type="button"
                        onClick={() =>
                          setRateDrafts((prev) => {
                            const next = { ...prev };
                            delete next[item.id];
                            return next;
                          })
                        }
                        className={`text-gray-300 hover:text-red-500 transition-colors ${
                          item.id in rateDrafts ? "visible" : "invisible"
                        }`}
                        title="Discard this change"
                        aria-label="Discard this change"
                      >
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                        </svg>
                      </button>
                      </div>
                    </td>
                    <td className="py-2 px-1">
                      <div className="flex items-center justify-center gap-1">
                        <button
                          onClick={() => handleUpdateItem(item.id, qtyDown(item))}
                          disabled={!canEdit || qtyDown(item) < stepOf(item)}
                          title={stepOf(item) > 1 ? `Down to ${qtyDown(item)} (multiples of ${stepOf(item)})` : undefined}
                          className="w-6 h-6 rounded-md border border-gray-200 flex items-center justify-center text-gray-500 hover:border-gray-400 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                        >
                          &minus;
                        </button>
                        <input
                          type="number"
                          min={stepOf(item)}
                          step={stepOf(item)}
                          title={stepOf(item) > 1 ? `Multiples of ${stepOf(item)} (MOQ)` : undefined}
                          value={qtyDrafts[item.id] ?? item.quantity}
                          disabled={!canEdit}
                          onChange={(e) =>
                            setQtyDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                          }
                          onBlur={() => commitQtyDraft(item)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") e.currentTarget.blur();
                          }}
                          className="w-10 text-center font-medium text-gray-900 border border-gray-200 rounded-md py-1 focus:outline-none focus:ring-1 focus:ring-gray-400 disabled:opacity-50 disabled:cursor-not-allowed"
                        />
                        <button
                          onClick={() => handleUpdateItem(item.id, qtyUp(item))}
                          disabled={!canEdit}
                          title={stepOf(item) > 1 ? `Up to ${qtyUp(item)} (multiples of ${stepOf(item)})` : undefined}
                          className="w-6 h-6 rounded-md border border-gray-200 flex items-center justify-center text-gray-500 hover:border-gray-400 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                        >
                          +
                        </button>
                      </div>
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums text-gray-900 whitespace-nowrap">
                      {lineTotalOf(item) == null ? (
                        <span className="text-gray-300">—</span>
                      ) : (
                        `₹${money(lineTotalOf(item))}`
                      )}
                    </td>
                    <td className="py-2">
                      <input
                        type="text"
                        placeholder="—"
                        disabled={!canEdit}
                        value={remarkDrafts[item.id] ?? (item.remarks ?? "")}
                        onChange={(e) =>
                          setRemarkDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                        }
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleSaveRates();
                        }}
                        title={remarkDrafts[item.id] ?? (item.remarks ?? "")}
                        className={`w-28 px-2 py-1.5 border rounded-md text-[13px] focus:outline-none focus:ring-1 focus:ring-gray-400 disabled:bg-gray-50 disabled:text-gray-400 ${
                          item.id in remarkDrafts ? "border-amber-300 bg-amber-50" : "border-gray-200"
                        }`}
                      />
                    </td>
                    <td className="py-2 text-right">
                      {canEdit && (
                      <button
                        onClick={() =>
                          handleDeleteItem(item.id, item.product_name)
                        }
                        className="text-gray-300 hover:text-red-500 transition-colors"
                        title="Remove item"
                      >
                        <svg
                          className="w-4 h-4"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth={1.5}
                          viewBox="0 0 24 24"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0"
                          />
                        </svg>
                      </button>
                      )}
                    </td>
                  </tr>
                  );
                })}
              </tbody>
              <tfoot>
                {(() => {
                  // Summed from what is on screen, including unsaved edits, so
                  // the figures match what is being typed.
                  const totals = items.map(lineTotalOf).filter((t) => t != null);
                  const itemsTotal = totals.length ? totals.reduce((a, b) => a + b, 0) : null;
                  const draftFreight = freightDraft !== undefined ? parseRate(freightDraft) : undefined;
                  const freight =
                    draftFreight !== undefined
                      ? draftFreight
                      : order?.freight == null
                        ? null
                        : Number(order.freight);
                  const grand =
                    itemsTotal == null && freight == null ? null : (itemsTotal ?? 0) + (freight ?? 0);
                  const priced = totals.length;
                  const cell = (v, bold) =>
                    v == null ? (
                      <span className="text-gray-300 font-normal">—</span>
                    ) : (
                      <span className={bold ? "font-semibold text-[15px]" : ""}>₹{money(v)}</span>
                    );
                  return (
                    <>
                      <tr className="border-t-2 border-gray-200">
                        <td colSpan={7} className="pt-3 pb-1 text-right text-xs text-gray-500">
                          {priced > 0 && priced < items.length
                            ? `Items (${priced} of ${items.length} lines priced)`
                            : "Items"}
                        </td>
                        <td className="pt-3 pb-1 pr-3 text-right tabular-nums text-gray-900 whitespace-nowrap">{cell(itemsTotal)}</td>
                        <td colSpan={2}></td>
                      </tr>
                      <tr>
                        <td colSpan={7} className="py-1 text-right text-xs text-gray-500">Freight</td>
                        <td className="py-1 pr-3 text-right">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            inputMode="decimal"
                            placeholder="—"
                            disabled={!canEdit}
                            value={freightDraft ?? (order?.freight ?? "")}
                            onChange={(e) => setFreightDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") handleSaveRates();
                            }}
                            className={`w-24 px-2 py-1.5 text-right border rounded-md text-[13px] tabular-nums focus:outline-none focus:ring-1 focus:ring-gray-400 disabled:bg-gray-50 disabled:text-gray-400 ${
                              freightDraft !== undefined ? "border-amber-300 bg-amber-50" : "border-gray-200"
                            }`}
                          />
                        </td>
                        <td colSpan={2}></td>
                      </tr>
                      <tr>
                        <td colSpan={7} className="pt-1 pb-3 text-right text-[14px] font-semibold text-gray-900">
                          Order total
                        </td>
                        <td className="pt-1 pb-3 pr-3 text-right tabular-nums text-gray-900 whitespace-nowrap">{cell(grand, true)}</td>
                        <td colSpan={2}></td>
                      </tr>
                    </>
                  );
                })()}
              </tfoot>
            </table>
            </div>
            <div className="xl:hidden mt-4 border-t border-gray-100 pt-4">{historyPanel}</div>
            </>
          )}

          {/* unsaved rates, remarks or freight: a bar that floats until saved */}
          {canEdit && pendingCount > 0 && (
            <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 w-[min(94vw,620px)] flex flex-wrap items-center gap-2 bg-navy-900 text-white rounded-2xl shadow-2xl shadow-navy-950/30 pl-5 pr-2 py-2">
              <span className="text-[14px] mr-auto py-1">
                <b className="font-semibold tabular-nums">{pendingCount}</b> unsaved change{pendingCount === 1 ? "" : "s"}
                {tooLow.length > 0 && <span className="ml-2 text-red-300">· a rate is below the purchase rate</span>}
              </span>
              <button type="button" onClick={discardAll} disabled={savingRates}
                className="h-9 px-3 inline-flex items-center gap-1.5 rounded-lg text-[13px] font-medium hover:bg-white/10 disabled:opacity-50">
                <RotateCcw className="size-4" /> Discard
              </button>
              <button type="button" onClick={handleSaveRates} disabled={savingRates}
                className="h-9 px-4 inline-flex items-center gap-1.5 rounded-lg bg-gold-400 text-navy-950 text-[13px] font-semibold hover:bg-gold-300 disabled:opacity-60">
                <Save className="size-4" /> {savingRates ? "Saving…" : "Save"}
              </button>
            </div>
          )}
        </div>

        {addingOpen && (
          <div
            className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 p-4 overflow-y-auto"
            onMouseDown={(e) => e.target === e.currentTarget && setAddingOpen(false)}
            onKeyDown={(e) => {
              // Esc from the search box closes the window (inside the
              // quantity box it closes only the box)
              if (e.key === "Escape" && !entryBoxOpen() && e.target.tagName === "INPUT") setAddingOpen(false);
            }}
          >
            <div className={`w-full max-w-6xl bg-white rounded-xl shadow-2xl p-5 my-4 ${pastRatesOpen ? "lg:mr-[460px]" : ""}`}>
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-[17px] font-semibold text-gray-900">Add products to this order</h3>
                <button onClick={() => setAddingOpen(false)} className="p-1.5 rounded-lg text-gray-400 hover:text-gray-800 hover:bg-gray-100" title="Close (Esc in the search box)" aria-label="Close">
                  <X className="size-5" />
                </button>
              </div>
              <ProductPicker
                customer={order?.user_id ? { id: order.user_id } : null}
                lines={items.map((i) => ({
                  product_id: i.product_id,
                  quantity: i.quantity,
                  rate: i.rate,
                  batch: i.selected_batch_code ? { code: i.selected_batch_code } : null,
                }))}
                onCommit={commitToOrder}
                drawerOpen={pastRatesOpen}
                onToggleDrawer={togglePastRates}
                hint="Esc in the search box closes"
                autoFocus
              />
            </div>
          </div>
        )}

        {/* Bills, packing, delivery and the activity log: one at a time */}
        <div>
          <div className="mb-3">
            <Segmented
              value={lowerTab}
              onChange={setLowerTab}
              options={[
                ["bills", "Bills", billPhotos.length || null, FileText],
                ["packing", "Packing", null, PackageOpen],
                ["delivery", "Delivery", null, Truck],
                ["activity", "Activity", order.events?.length || null, History],
              ]}
            />
          </div>

          {lowerTab === "bills" && (
            <Card
              title="Bills" icon={FileText}
              actions={canEdit && (
                <label className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-lg text-[13px] font-medium bg-navy-900 text-white hover:bg-navy-800 cursor-pointer">
                  <ImagePlus className="size-4" /> {uploadingPhoto ? "Uploading…" : "Add bill"}
                  {/* a photo of the bill, or the bill itself as a PDF */}
                  <input type="file" accept="image/*,application/pdf" onChange={handlePhotoUpload} disabled={uploadingPhoto} className="hidden" />
                </label>
              )}
            >
              {billPhotos.length === 0 ? (
                <Empty icon={FileText} title="No bills attached yet">A photo of the bill, or the bill as a PDF.</Empty>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {billPhotos.map((photo) => (
                    <div key={photo.id} className="relative group">
                      <a href={photo.image_url} target="_blank" rel="noopener noreferrer">
                        {isPdf(photo.image_url) ? (
                          <div className="w-full h-32 rounded-xl border border-stone-200 bg-red-50 flex flex-col items-center justify-center gap-1 text-red-700">
                            <FileText className="size-8" strokeWidth={1.5} />
                            <span className="text-[12px] font-medium">Bill PDF</span>
                          </div>
                        ) : (
                          <img src={photo.image_url} alt="Bill" className="w-full h-32 object-cover rounded-xl border border-stone-200" />
                        )}
                      </a>
                      {canEdit && (
                        <button onClick={() => handleDeletePhoto(photo.id)} title="Remove this bill" aria-label="Remove this bill"
                          className="absolute top-1.5 right-1.5 size-7 rounded-full bg-navy-950/70 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                          <Trash2 className="size-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </Card>
          )}

          {/* Packing: batch photos, who packed it, every step */}
          {lowerTab === "packing" && (
            <OrderPacking
              orderId={order.id}
              status={order.status}
              canEdit={canEdit}
              isAdmin={user?.role === "admin"}
              onChanged={() => loadOrder().catch(() => {})}
            />
          )}

          {lowerTab === "delivery" && (
            <Card title="Delivery" icon={Truck} info="The partner sees these details.">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
                <Field label="Delivery person">
                  <input type="text" value={delivery.delivery_person} disabled={!canEdit} placeholder="Name of the delivery person"
                    onChange={(e) => setDelivery((d) => ({ ...d, delivery_person: e.target.value }))} className={`${inputCls} disabled:bg-gray-50 disabled:text-gray-500`} />
                </Field>
                <Field label="Tracking number">
                  <input type="text" value={delivery.tracking_number} disabled={!canEdit} placeholder="Tracking or reference number"
                    onChange={(e) => setDelivery((d) => ({ ...d, tracking_number: e.target.value }))} className={`${inputCls} disabled:bg-gray-50 disabled:text-gray-500`} />
                </Field>
                <Field label="Expected delivery">
                  {canEdit ? (
                    <DateField value={delivery.expected_delivery} onChange={(v) => setDelivery((d) => ({ ...d, expected_delivery: v }))} quick={[0, 1, 2, 3, 5]} postDatedHint={false} />
                  ) : (
                    <input type="date" value={delivery.expected_delivery} disabled className={`${inputCls} disabled:bg-gray-50 disabled:text-gray-500`} />
                  )}
                </Field>
                <Field label="E-way bill number" hint="Only if an e-way bill was made.">
                  <input type="text" value={delivery.eway_bill_number} disabled={!canEdit} placeholder="—"
                    onChange={(e) => setDelivery((d) => ({ ...d, eway_bill_number: e.target.value }))} className={`${inputCls} disabled:bg-gray-50 disabled:text-gray-500`} />
                </Field>
              </div>
              <Field label="Delivery notes">
                <textarea value={delivery.delivery_notes} disabled={!canEdit} rows={2} placeholder="Any delivery instructions or notes…"
                  onChange={(e) => setDelivery((d) => ({ ...d, delivery_notes: e.target.value }))} className={`${inputCls} h-auto py-2 resize-none disabled:bg-gray-50 disabled:text-gray-500`} />
              </Field>

              <div className="flex items-center justify-between mb-2">
                <span className="text-[13px] font-medium text-gray-700">Tracking image</span>
                {canEdit && (
                  <label className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-lg text-[13px] font-medium border border-gray-300 bg-white text-gray-800 hover:bg-gray-50 cursor-pointer">
                    <ImagePlus className="size-4" /> {uploadingTracking ? "Uploading…" : "Add image"}
                    <input type="file" accept="image/*" onChange={handleTrackingUpload} disabled={uploadingTracking} className="hidden" />
                  </label>
                )}
              </div>
              {trackingPhotos.length === 0 ? (
                <p className="text-[13px] text-gray-400 py-3 text-center border border-dashed border-gray-200 rounded-xl">No tracking image yet</p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {trackingPhotos.map((photo) => (
                    <div key={photo.id} className="relative group">
                      <a href={photo.image_url} target="_blank" rel="noopener noreferrer">
                        <img src={photo.image_url} alt="Tracking" className="w-full h-32 object-cover rounded-xl border border-stone-200" />
                      </a>
                      {canEdit && (
                        <button onClick={() => handleDeletePhoto(photo.id, "Tracking image")} title="Remove this tracking image" aria-label="Remove this tracking image"
                          className="absolute top-1.5 right-1.5 size-7 rounded-full bg-navy-950/70 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                          <Trash2 className="size-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {canEdit && (
                <div className="mt-5 flex justify-end">
                  <Btn variant="primary" icon={Save} busy={savingDelivery} onClick={handleSaveDelivery}>Save delivery details</Btn>
                </div>
              )}
            </Card>
          )}

          {lowerTab === "activity" && (
            <Card title="Activity" icon={History} info="Newest first. The partner sees most of these in their order history.">
              {!order.events?.length ? (
                <Empty icon={History} title="Nothing yet" />
              ) : (
                <ol className="relative border-l border-gray-200 ml-3 space-y-4">
                  {[...order.events].reverse().map((event) => {
                    const Icon = eventIcon(event.event_type);
                    return (
                      <li key={event.id} className="ml-5">
                        <span className="absolute -left-3 size-6 rounded-full bg-white ring-1 ring-gray-200 flex items-center justify-center">
                          <Icon className="size-3.5 text-gray-500" />
                        </span>
                        <p className="text-[14px] text-gray-900">{event.description}</p>
                        <p className="text-[12px] text-gray-500">
                          {fmtWhen(event.created_at)}
                          {event.actor_name && <> · {event.actor_name}{event.actor_role ? ` (${event.actor_role})` : ""}</>}
                        </p>
                      </li>
                    );
                  })}
                </ol>
              )}
            </Card>
          )}
        </div>
      </div>

      {choosingPacker && (
        <PackerPicker
          busy={sendingToPacking}
          onCancel={() => setChoosingPacker(false)}
          onConfirm={(packer) => handleStatusChange("packing", packer)}
        />
      )}
      {toast}
      {showMargModal && (
        <MargBatchPickerModal
          orderId={id}
          resend={margResend}
          replacing={order.marg_order_no || ""}
          onClose={() => setShowMargModal(false)}
          onPushed={(result) => {
            setShowMargModal(false);
            setOrder((prev) => ({ ...prev, marg_order_no: result.marg_order_no, marg_pushed_at: new Date().toISOString(), marg_changed_at: null }));
            reloadLines();
            setSuccess(
              result.replaced
                ? `Sent to Marg again — new Order No. ${result.marg_order_no}. Now delete Order No. ${result.replaced} in Marg.`
                : `Order pushed to Marg — Order No. ${result.marg_order_no}`
            );
          }}
        />
      )}
    </div>

      {/* Side panel: the selected line's sales history to this party, in
          the space beside the page on wide screens. */}
      {items.length > 0 && (
        <aside style={{ marginTop: panelTop }} className="hidden xl:block w-[27rem] shrink-0 sticky top-4 max-h-[calc(100vh-2rem)] overflow-y-auto bg-white rounded-xl border border-gray-200 p-4">
          {historyPanel}
        </aside>
      )}
    </div>
  );
}

// The order's way through, in the header band: pending → confirmed → sent to
// packing → packed → shipped → delivered, done steps ticked, the current one
// gold; the next step as one button and every other status under "More".
// A cancelled or refunded order shows just its status.
function OrderSteps({ status, canEdit, busy, onStatus }) {
  const at = ORDER_FLOW.indexOf(status === "transferred" ? "packing" : status);
  const next = NEXT_ORDER_STATUS[status];
  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      {at < 0 ? (
        <span className="inline-flex rounded-full bg-white p-0.5"><StatusBadge s={status} map={ORDER_STATUS} /></span>
      ) : (
        <ol className="flex flex-wrap items-center gap-1">
          {ORDER_FLOW.map((k, i) => {
            const S = ORDER_STATUS[k];
            const done = i < at, cur = i === at;
            return (
              <li key={k} className="flex items-center gap-1">
                {i > 0 && <span className={`w-5 h-0.5 rounded ${i <= at ? "bg-gold-400" : "bg-white/15"}`} />}
                <span className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-full text-[12px] font-medium whitespace-nowrap ${cur ? "bg-gold-400 text-navy-950" : done ? "bg-white/10 text-white" : "text-white/45 ring-1 ring-inset ring-white/15"}`}>
                  {done ? <Check className="size-3.5" strokeWidth={2.5} /> : <S.icon className="size-3.5" />}
                  {S.label}
                </span>
              </li>
            );
          })}
        </ol>
      )}
      {canEdit && (
        <div className="flex items-center gap-2">
          {next && (
            <button type="button" onClick={() => onStatus(next)} disabled={busy} className={bandBtn(false)}>
              <ArrowRight className="size-4" /> {stepLabel(next)}
            </button>
          )}
          <Popover
            align="right" width="w-60"
            button={({ toggle }) => (
              <button type="button" onClick={toggle} className={bandGhostBtn(false)}>
                More <ChevronDown className="size-4" />
              </button>
            )}
          >
            {({ close }) => (
              <div className="space-y-0.5">
                {ORDER_STATUSES.filter((k) => k !== status).map((k) => {
                  const S = ORDER_STATUS[k];
                  return (
                    <button key={k} type="button" onClick={() => { close(); onStatus(k); }}
                      className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md text-[13px] text-left hover:bg-gray-100 ${k === "cancelled" || k === "refunded" ? "text-red-600" : "text-gray-700"}`}>
                      <S.icon className="size-4" /> {k === "packing" ? "Send to packing" : `Mark ${S.label.toLowerCase()}`}
                    </button>
                  );
                })}
              </div>
            )}
          </Popover>
        </div>
      )}
    </div>
  );
}
