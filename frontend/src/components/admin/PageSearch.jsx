"use client";

// Search for a page in the admin panel: a box in the top bar (or Ctrl+K /
// ⌘K anywhere) that finds any page you can open by its name, its old name or
// what's on it ("hsn", "payment screenshots", "attendance"), and says where it
// lives (Users › Partners). ↑ ↓ to move, Enter to open, Esc to close. With
// nothing typed it lists the pages you opened last.
// pages: [{ href, label, where, keywords }] — the layout builds it from the
// menus and the pages inside pages, already narrowed to what this user may see.

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, CornerDownLeft, History, Search, X } from "lucide-react";

const RECENT_KEY = "pageSearchRecent";
const norm = (s) => (s || "").toLowerCase();

function score(p, words) {
  const label = norm(p.label);
  const rest = `${norm(p.where)} ${norm(p.keywords)} ${norm(p.href)}`;
  let total = 0;
  for (const w of words) {
    if (label.startsWith(w)) total += 6;
    else if (label.split(/[\s&/-]+/).some((x) => x.startsWith(w))) total += 4;
    else if (label.includes(w)) total += 3;
    else if (rest.split(/[\s›/&-]+/).some((x) => x.startsWith(w))) total += 2;
    else if (rest.includes(w)) total += 1;
    else return 0; // every word has to be somewhere
  }
  return total;
}

function readRecent() {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
  } catch {
    return [];
  }
}

export default function PageSearch({ pages }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const [recent, setRecent] = useState([]);
  const input = useRef(null);
  const list = useRef(null);

  const show = () => {
    setRecent(readRecent());
    setQ("");
    setAt(0);
    setOpen(true);
  };

  // Ctrl+K / ⌘K opens it from anywhere
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        show();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (open) setTimeout(() => input.current?.focus(), 0);
  }, [open]);

  const results = useMemo(() => {
    const words = norm(q).trim().split(/\s+/).filter(Boolean);
    if (!words.length) {
      const byHref = new Map(pages.map((p) => [p.href, p]));
      return recent.map((h) => byHref.get(h)).filter(Boolean).slice(0, 6);
    }
    return pages
      .map((p) => ({ p, s: score(p, words) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s || a.p.label.length - b.p.label.length)
      .slice(0, 12)
      .map((x) => x.p);
  }, [q, pages, recent]);

  const go = (p) => {
    if (!p) return;
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify([p.href, ...readRecent().filter((h) => h !== p.href)].slice(0, 8)));
    } catch {
      /* storage blocked: no recents */
    }
    setOpen(false);
    router.push(p.href);
  };

  const onKeyDown = (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setAt((i) => Math.min(results.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setAt((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      go(results[at]);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };

  // keep the highlighted row in view
  useEffect(() => {
    list.current?.querySelector(`[data-i="${at}"]`)?.scrollIntoView({ block: "nearest" });
  }, [at]);

  return (
    <>
      <button type="button" onClick={show} title="Search pages (Ctrl+K)"
        className="shrink-0 h-9 inline-flex items-center gap-2 px-2.5 sm:pr-2 rounded-lg border border-gray-200 bg-gray-50 text-gray-500 hover:bg-white hover:border-gray-300 hover:text-gray-800 transition-colors">
        <Search className="size-4" />
        <span className="hidden lg:inline text-[13px]">Search pages</span>
        <kbd className="hidden lg:inline-flex items-center h-5 px-1.5 rounded border border-gray-200 bg-white text-[11px] font-sans text-gray-500">Ctrl K</kbd>
      </button>

      {open && (
        <div className="fixed inset-0 z-[70] flex items-start justify-center px-4 pt-[12vh] bg-navy-950/40" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
          <div className="w-full max-w-xl rounded-2xl bg-white shadow-2xl ring-1 ring-black/5 overflow-hidden">
            <div className="flex items-center gap-3 px-4 border-b border-gray-100">
              <Search className="size-5 text-gray-400 shrink-0" />
              <input ref={input} value={q} onChange={(e) => { setQ(e.target.value); setAt(0); }} onKeyDown={onKeyDown}
                placeholder="Find a page… e.g. payments, hsn, attendance" aria-label="Search pages"
                className="flex-1 h-14 bg-transparent text-[16px] text-gray-900 placeholder:text-gray-400 focus:outline-none" />
              <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="p-1 rounded-md text-gray-400 hover:text-gray-800 hover:bg-gray-100"><X className="size-4" /></button>
            </div>

            <div ref={list} className="max-h-[55vh] overflow-y-auto py-2">
              {!q.trim() && results.length > 0 && <div className="px-4 pt-1 pb-1.5 text-[12px] font-medium text-gray-500 inline-flex items-center gap-1.5"><History className="size-3.5" /> Opened lately</div>}
              {results.length === 0 ? (
                <p className="px-4 py-6 text-center text-[14px] text-gray-500">
                  {q.trim() ? <>No page called &ldquo;{q.trim()}&rdquo;. Try another word.</> : "Type the name of a page, or what's on it."}
                </p>
              ) : (
                <ul>
                  {results.map((p, i) => (
                    <li key={p.href}>
                      <button type="button" data-i={i} onMouseMove={() => setAt(i)} onClick={() => go(p)}
                        className={`w-full flex items-center gap-3 px-4 py-2.5 text-left ${i === at ? "bg-indigo-50" : ""}`}>
                        <span className="flex-1 min-w-0">
                          <span className="block text-[15px] font-medium text-gray-900 truncate">{p.label}</span>
                          <span className="block text-[12px] text-gray-500 truncate">{p.where}</span>
                        </span>
                        {i === at ? <CornerDownLeft className="size-4 text-indigo-600 shrink-0" /> : <ArrowRight className="size-4 text-gray-300 shrink-0" />}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="px-4 py-2 border-t border-gray-100 bg-gray-50 text-[12px] text-gray-500 flex items-center gap-4">
              <span><kbd className="font-sans">↑ ↓</kbd> move</span>
              <span><kbd className="font-sans">Enter</kbd> open</span>
              <span><kbd className="font-sans">Esc</kbd> close</span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
