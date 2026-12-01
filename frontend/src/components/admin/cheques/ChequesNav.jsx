"use client";

import { useRouter } from "next/navigation";
import { Factory, Landmark, Layers, ListChecks, PenLine, Settings2, Wallet } from "lucide-react";

// One header for the two cheque pages, so they read as one place:
// To pay · Queue · Register · Suppliers, plus Write cheque and the bank
// layouts (⚙). Tabs on the other page are a link to it (?tab=…).

const TABS = [
  { k: "topay", label: "To pay", icon: Wallet, page: "/panel/cheque-register" },
  { k: "queue", label: "Print queue", icon: Layers, page: "/panel/cheques" },
  { k: "payments", label: "Register", icon: ListChecks, page: "/panel/cheque-register" },
  { k: "suppliers", label: "Suppliers", icon: Factory, page: "/panel/cheque-register" },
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
  const go = (k) => {
    if (PAGE_OF[k] === here) onTab(k);
    else router.push(`${PAGE_OF[k]}?tab=${k}`);
  };
  return (
    <div className="mb-6 rounded-2xl overflow-hidden shadow-lg shadow-navy-950/15 ring-1 ring-navy-950/10">
      <div className="relative bg-gradient-to-br from-navy-950 via-navy-900 to-navy-800 text-white">
        {/* a faint guilloche, like the security print on a cheque */}
        <div
          aria-hidden
          className="absolute inset-0 opacity-[0.09] pointer-events-none"
          style={{
            backgroundImage:
              "repeating-radial-gradient(circle at 100% 0%, transparent 0 13px, #e6cf94 13px 14px), repeating-radial-gradient(circle at 0% 120%, transparent 0 17px, #ffffff 17px 18px)",
          }}
        />
        <div className="absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-gold-400/60 to-transparent" aria-hidden />

        <div className="relative px-5 sm:px-6 pt-5 pb-1 flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <span className="size-12 rounded-xl bg-white/10 ring-1 ring-gold-400/50 flex items-center justify-center shadow-inner">
              <Landmark className="size-6 text-gold-300" strokeWidth={1.75} />
            </span>
            <div>
              <h2 className="text-[28px] leading-8 font-semibold tracking-tight text-white">Cheques</h2>
              <p className="text-[13px] text-navy-100/70 mt-0.5">Pay supplier bills, print cheques, and track each one until it clears.</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {actions}
            <button type="button" onClick={() => go("write")}
              className={`h-10 inline-flex items-center gap-2 px-4 rounded-lg text-[14px] font-semibold transition-colors ${active === "write" ? "bg-gold-400 text-navy-950" : "bg-white text-navy-900 hover:bg-navy-50"}`}>
              <PenLine className="size-4" /> Write cheque
            </button>
            <button type="button" onClick={() => go("layout")} title="Bank layouts & printer setup" aria-label="Bank layouts & printer setup"
              className={`size-10 inline-flex items-center justify-center rounded-lg ring-1 transition-colors ${active === "layout" ? "bg-gold-400 text-navy-950 ring-gold-400" : "bg-white/5 text-white/80 ring-white/20 hover:bg-white/15 hover:text-white"}`}>
              <Settings2 className="size-[18px]" />
            </button>
          </div>
        </div>

        <div className="relative px-3 sm:px-4 mt-3 flex flex-wrap items-center justify-between gap-3">
          <nav className="flex gap-1 overflow-x-auto">
            {TABS.map(({ k, label, icon: Icon }) => {
              const on = active === k;
              return (
                <button key={k} type="button" onClick={() => go(k)}
                  className={`relative inline-flex items-center gap-2 px-3.5 h-12 text-[14px] font-medium whitespace-nowrap transition-colors ${on ? "text-white" : "text-white/55 hover:text-white"}`}>
                  <Icon className={`size-4 ${on ? "text-gold-300" : ""}`} />
                  {label}
                  {k === "queue" && queueCount > 0 && (
                    <span className="min-w-5 h-5 px-1.5 rounded-full bg-gold-400 text-navy-950 text-[11px] font-bold flex items-center justify-center tabular-nums">{queueCount}</span>
                  )}
                  {on && <span className="absolute left-3 right-3 bottom-0 h-[3px] rounded-t-full bg-gold-400" />}
                </button>
              );
            })}
          </nav>
          {aside && <div className="pb-2.5">{aside}</div>}
        </div>
      </div>
    </div>
  );
}
