"use client";

// The cheque register's date range: set once in the header and kept in this
// browser until changed, so every tab shows only that period — To pay and
// its totals by bill date, Register and Book by cheque date, Months by
// month, Debit notes by note date. Empty from/to = no limit on that side.

import { useSyncExternalStore } from "react";

const KEY = "cheques.range";
const NONE = { from: "", to: "" };
const subs = new Set();
let cache = null;

function read() {
  if (cache) return cache;
  try {
    const v = JSON.parse(window.localStorage.getItem(KEY) || "null");
    cache = v && typeof v === "object" ? { from: v.from || "", to: v.to || "" } : NONE;
  } catch {
    cache = NONE;
  }
  return cache;
}

export function setChequeRange(from, to) {
  cache = { from: from || "", to: to || "" };
  try {
    if (cache.from || cache.to) window.localStorage.setItem(KEY, JSON.stringify(cache));
    else window.localStorage.removeItem(KEY);
  } catch {}
  subs.forEach((f) => f());
}

const subscribe = (f) => {
  subs.add(f);
  return () => subs.delete(f);
};

// { from, to, on, has(date) } — has() is true for a date (YYYY-MM-DD) inside
// the range, and for any date when no range is set.
export function useChequeRange() {
  const r = useSyncExternalStore(subscribe, read, () => NONE);
  return {
    ...r,
    on: !!(r.from || r.to),
    has: (d) => !d ? !(r.from || r.to) : (!r.from || d >= r.from) && (!r.to || d <= r.to),
  };
}
