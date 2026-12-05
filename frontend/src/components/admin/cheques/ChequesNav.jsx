"use client";

import { useRouter } from "next/navigation";
import PageHeader, { bandBtn, bandIconBtn } from "@/components/admin/ui/PageHeader";
import { useChequeEdit } from "./access";
import { CalendarRange, Factory, FileMinus, History, Landmark, Layers, ListOrdered, PenLine, Settings2, Wallet } from "lucide-react";

// One header for the two cheque pages, so they read as one place:
// To pay · Queue · Register · Suppliers · Months, plus Write cheque and the bank
// layouts (⚙). Tabs on the other page are a link to it (?tab=…).

const TABS = [
  { k: "topay", label: "To pay", icon: Wallet, page: "/panel/cheque-register" },
  { k: "queue", label: "Print queue", icon: Layers, page: "/panel/cheques" },
  // the Register (payments recorded here) is hidden for now; ?tab=payments still opens it
  { k: "suppliers", label: "Suppliers", icon: Factory, page: "/panel/cheque-register" },
  { k: "months", label: "Months", icon: CalendarRange, page: "/panel/cheque-register" },
  { k: "notes", label: "Debit notes", icon: FileMinus, page: "/panel/cheque-register" },
  { k: "book", label: "Cheque book", icon: ListOrdered, page: "/panel/cheque-register" },
  { k: "activity", label: "Activity", icon: History, page: "/panel/cheque-register" },
];
const PAGE_OF = { ...Object.fromEntries(TABS.map((t) => [t.k, t.page])), write: "/panel/cheques", layout: "/panel/cheques" };

// The tab in this page's address (?tab=…), read once on load.
export function tabFromUrl(allowed, fallback) {
  if (typeof window === "undefined") return fallback;
  const t = new URLSearchParams(window.location.search).get("tab");
  return allowed.includes(t) ? t : fallback;
}
// Keeps ?tab=… in the address without a navigation.
export function setTabInUrl(tab) {
  try {
    const u = new URL(window.location.href);
    u.searchParams.set("tab", tab);
    window.history.replaceState(window.history.state, "", u);
  } catch {}
}

export default function ChequesNav({ here, active, onTab, queueCount, actions, aside }) {
  const router = useRouter();
  const canEdit = useChequeEdit();
  const go = (k) => {
    if (PAGE_OF[k] === here) onTab(k);
    else router.push(`${PAGE_OF[k]}?tab=${k}`);
  };
  return (
    <PageHeader
      icon={Landmark}
      title="Cheques"
      subtitle="Pay supplier bills, print cheques, and track each one until it clears."
      actions={
        <>
          {actions}
          {canEdit && (
          <>
          <button type="button" onClick={() => go("write")} className={bandBtn(active === "write")}>
            <PenLine className="size-4" /> Write cheque
          </button>
          <button type="button" onClick={() => go("layout")} title="Bank layouts & printer setup" aria-label="Bank layouts & printer setup" className={bandIconBtn(active === "layout")}>
            <Settings2 className="size-[18px]" />
          </button>
          </>
          )}
        </>
      }
      // the print queue is for printing: only for those who can make cheques
      tabs={TABS.filter((t) => canEdit || t.k !== "queue").map((t) => ({ ...t, count: t.k === "queue" ? queueCount : 0 }))}
      active={active}
      onTab={go}
      aside={aside}
    />
  );
}
