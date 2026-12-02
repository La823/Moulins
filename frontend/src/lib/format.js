// Dates and money for the admin pages (Cheques, Orders, …), in one style
// everywhere: "1 Dec" this year, "1 Dec 2025" other years; amounts in
// Indian grouping. Dates travel as "YYYY-MM-DD" strings in local time.

export const today = () => new Date().toLocaleDateString("en-CA");

const parse = (s) => new Date(String(s).slice(0, 10) + "T00:00:00");

export const addDays = (ymd, n) => {
  const d = parse(ymd);
  d.setDate(d.getDate() + n);
  return d.toLocaleDateString("en-CA");
};

// Whole days from a to b (b later = positive).
export const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / 86400000);

// "1 Dec" (this year) or "1 Dec 2025".
export const fmtDate = (s) => {
  if (!s) return "—";
  const d = parse(s);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) });
};

// "Tue, 1 Dec 2026"
export const fmtDateLong = (s) =>
  s ? parse(s).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" }) : "—";

// "1 Dec 2026, 4:05 pm"
export const fmtWhen = (s) =>
  new Date(s).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

// "in 5 days", "today", "12 days ago" — for a date against today.
export const relDays = (s, now = today()) => {
  const n = daysBetween(now, s);
  if (n === 0) return "today";
  if (n === 1) return "tomorrow";
  if (n === -1) return "yesterday";
  return n > 0 ? `in ${n} days` : `${-n} days ago`;
};

// A due date as a short label and a tone: overdue (red), soon (within a
// week, amber) or later (plain).
export const dueInfo = (due, now = today()) => {
  if (!due) return null;
  const n = daysBetween(now, due);
  if (n < 0) return { tone: "overdue", label: `${-n}d overdue`, days: n };
  if (n === 0) return { tone: "soon", label: "due today", days: n };
  if (n <= 7) return { tone: "soon", label: `in ${n}d`, days: n };
  return { tone: "later", label: fmtDate(due), days: n };
};

// The Indian financial year (1 Apr – 31 Mar) a date falls in, as [from, to].
export const fyOf = (ymd = today()) => {
  const d = parse(ymd);
  const y = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
  return [`${y}-04-01`, `${y + 1}-03-31`];
};

export const monthStart = (ymd, back = 0) => {
  const d = parse(ymd);
  d.setDate(1);
  d.setMonth(d.getMonth() - back);
  return d.toLocaleDateString("en-CA");
};
export const monthEnd = (ymd, back = 0) => addDays(monthStart(ymd, back - 1), -1);

// How many whole calendar months a range covers (1 Oct – 31 Dec → 3), or 0
// when it starts or ends mid-month.
export const wholeMonths = (from, to) => {
  if (!from || !to || from.slice(8) !== "01" || monthEnd(to) !== to || from > to) return 0;
  return (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7)) + 1;
};

// "Nov 2026", or "Sep – Nov 2026" / "Nov 2025 – Jan 2026", for a whole-month range.
const monthName = (ymd, year) => parse(ymd).toLocaleDateString("en-IN", { month: "short", ...(year ? { year: "numeric" } : {}) });
export const monthsLabel = (from, to) => {
  if (from.slice(0, 7) === to.slice(0, 7)) return parse(from).toLocaleDateString("en-IN", { month: "long", year: "numeric" });
  const sameYear = from.slice(0, 4) === to.slice(0, 4);
  return `${monthName(from, !sameYear)} – ${monthName(to, true)}`;
};

// Ready-made date ranges for filters.
export const datePresets = (now = today()) => {
  const [fyFrom, fyTo] = fyOf(now);
  const [lfyFrom, lfyTo] = fyOf(addDays(fyFrom, -1));
  return [
    { key: "7d", label: "Last 7 days", from: addDays(now, -6), to: now },
    { key: "month", label: "This month", from: monthStart(now), to: now },
    { key: "lastmonth", label: "Last month", from: monthStart(now, 1), to: monthEnd(now, 1) },
    { key: "3m", label: "Last 3 months", from: monthStart(now, 2), to: now },
    { key: "fy", label: `This FY (${fyFrom.slice(2, 4)}-${fyTo.slice(2, 4)})`, from: fyFrom, to: fyTo },
    { key: "lfy", label: `Last FY (${lfyFrom.slice(2, 4)}-${lfyTo.slice(2, 4)})`, from: lfyFrom, to: lfyTo },
  ];
};

// A range as a button label.
export const rangeLabel = (from, to, now = today()) => {
  if (!from && !to) return "Any date";
  const p = datePresets(now).find((x) => x.from === from && x.to === to);
  if (p) return p.label;
  if (wholeMonths(from, to)) return monthsLabel(from, to);
  if (from && to) return `${fmtDate(from)} – ${fmtDate(to)}`;
  return from ? `From ${fmtDate(from)}` : `Till ${fmtDate(to)}`;
};

export const inr = (v) =>
  "₹" + (Number(v) || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// "₹1.2L", "₹3.4Cr", "₹45.6K" — for summary cards.
export const inrShort = (v) => {
  const n = Math.abs(Number(v) || 0), s = v < 0 ? "−" : "";
  if (n >= 1e7) return `${s}₹${(n / 1e7).toFixed(2)}Cr`;
  if (n >= 1e5) return `${s}₹${(n / 1e5).toFixed(2)}L`;
  if (n >= 1e3) return `${s}₹${(n / 1e3).toFixed(1)}K`;
  return `${s}₹${n.toFixed(0)}`;
};

// A moment, short: "just now", "12 min ago", "3h ago" today; "Yesterday,
// 4:05 pm"; else "1 Dec" (with the year when not this year).
export const ago = (ts, nowMs = Date.now()) => {
  const d = new Date(ts);
  const m = Math.round((nowMs - d.getTime()) / 60000);
  const day = d.toLocaleDateString("en-CA");
  if (m < 1) return "just now";
  if (m < 60 && day === today()) return `${m} min ago`;
  if (day === today()) return `${Math.round(m / 60)}h ago`;
  if (day === addDays(today(), -1)) return `Yesterday, ${d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}`;
  return fmtDate(day);
};
