"use client";

// The small parts the admin pages are built from, so every redesigned page
// (Cheques, Orders, …) looks and reads the same: buttons, fields, status
// badges, money, dates (with quick picks), date ranges (with financial-year
// presets), popovers, info tips, summary cards and the toast. Colours: the
// navy / paper / gold theme in app/globals.css.

import { useCallback, useEffect, useRef, useState } from "react";
import {
  CalendarClock, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, CircleAlert, Clock, Info, Loader2, Search, TriangleAlert, X,
} from "lucide-react";
import { addDays, dueInfo, datePresets, daysBetween, fmtDate, fmtDateLong, fyOf, monthEnd, rangeLabel, today, wholeMonths } from "@/lib/format";

// ---- tokens -------------------------------------------------------------------

export const inputCls =
  "h-10 w-full px-3 rounded-lg border border-gray-300 bg-white text-[14px] text-gray-900 placeholder:text-gray-400 " +
  "focus:outline-none focus:ring-4 focus:ring-indigo-100 focus:border-indigo-500 transition-shadow";
export const smallInputCls =
  "h-9 px-2.5 rounded-lg border border-gray-300 bg-white text-[14px] text-gray-900 placeholder:text-gray-400 " +
  "focus:outline-none focus:ring-4 focus:ring-indigo-100 focus:border-indigo-500";
export const cardCls = "bg-white rounded-2xl border border-stone-200 shadow-[0_1px_3px_rgba(60,45,20,0.06)]";
export const thCls = "px-4 py-2.5 text-[12px] font-semibold uppercase tracking-wide text-gray-500 whitespace-nowrap";

// ---- buttons ------------------------------------------------------------------

const BTN = {
  primary: "bg-navy-900 text-white hover:bg-navy-800 shadow-sm",
  secondary: "bg-white text-gray-800 border border-gray-300 hover:bg-gray-50 shadow-[0_1px_1px_rgba(16,24,40,0.04)]",
  ghost: "text-gray-700 hover:bg-gray-100",
  danger: "bg-white text-red-600 border border-red-200 hover:bg-red-50",
  accent: "bg-indigo-600 text-white hover:bg-indigo-500 shadow-sm",
};
const SIZE = { sm: "h-8 px-2.5 text-[13px] gap-1.5", md: "h-10 px-4 text-[14px] gap-2" };

export function Btn({ variant = "secondary", size = "md", icon: Icon, busy, children, className = "", ...rest }) {
  return (
    <button
      type="button"
      {...rest}
      disabled={rest.disabled || busy}
      className={`inline-flex items-center justify-center rounded-lg font-medium whitespace-nowrap transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${BTN[variant]} ${SIZE[size]} ${className}`}
    >
      {busy ? <Loader2 className="size-4 animate-spin" /> : Icon && <Icon className="size-4 shrink-0" strokeWidth={2} />}
      {children}
    </button>
  );
}

export function IconBtn({ icon: Icon, label, tone = "gray", className = "", ...rest }) {
  const tones = { gray: "text-gray-500 hover:text-gray-900 hover:bg-gray-100", red: "text-gray-400 hover:text-red-600 hover:bg-red-50" };
  return (
    <button type="button" title={label} aria-label={label} {...rest}
      className={`inline-flex items-center justify-center size-8 rounded-lg transition-colors disabled:opacity-30 disabled:pointer-events-none ${tones[tone]} ${className}`}>
      <Icon className="size-4" strokeWidth={2} />
    </button>
  );
}

// ---- layout -------------------------------------------------------------------

export function Card({ title, icon: Icon, info, actions, children, className = "", pad = true }) {
  return (
    <section className={`${cardCls} ${className}`}>
      {title && (
        <header className="flex items-center gap-2 px-5 pt-4 pb-1">
          {Icon && <Icon className="size-4 text-gray-400" />}
          <h3 className="text-[15px] font-semibold text-gray-900">{title}</h3>
          {info && <InfoTip>{info}</InfoTip>}
          {actions && <div className="ml-auto flex items-center gap-1">{actions}</div>}
        </header>
      )}
      <div className={pad ? "p-5 pt-3" : ""}>{children}</div>
    </section>
  );
}

export function Field({ label, hint, info, children, className = "" }) {
  return (
    <div className={`mb-4 ${className}`}>
      <div className="flex items-center gap-1.5 mb-1.5">
        <span className="text-[13px] font-medium text-gray-700">{label}</span>
        {info && <InfoTip>{info}</InfoTip>}
      </div>
      {children}
      {hint && <p className="text-[12px] text-gray-500 mt-1">{hint}</p>}
    </div>
  );
}

// A row of options: [[key, label, count?, Icon?], ...]
export function Segmented({ value, onChange, options, size = "md" }) {
  return (
    <div className="inline-flex p-0.5 rounded-lg bg-gray-100 border border-gray-200/70">
      {options.map(([k, l, n, Icon]) => {
        const on = value === k;
        return (
          <button key={k} type="button" onClick={() => onChange(k)}
            className={`inline-flex items-center gap-1.5 rounded-md font-medium transition-all ${size === "sm" ? "h-7 px-2.5 text-[13px]" : "h-8 px-3 text-[14px]"} ${on ? "bg-white text-gray-900 shadow-sm ring-1 ring-gray-200" : "text-gray-600 hover:text-gray-900"}`}>
            {Icon && <Icon className="size-4" />}
            {l}
            {n != null && <span className={`text-[12px] tabular-nums ${on ? "text-gray-500" : "text-gray-400"}`}>{n}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function SearchBox({ value, onChange, placeholder, className = "" }) {
  return (
    <div className={`relative ${className}`}>
      <Search className="size-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className={`${inputCls} pl-9 ${value ? "pr-8" : ""}`} />
      {value && (
        <button type="button" onClick={() => onChange("")} className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-gray-700" aria-label="Clear search">
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
}

export function Empty({ icon: Icon, title, children }) {
  return (
    <div className="py-14 px-6 text-center">
      {Icon && (
        <div className="mx-auto mb-3 size-11 rounded-full bg-gray-100 flex items-center justify-center">
          <Icon className="size-5 text-gray-400" />
        </div>
      )}
      <p className="text-[15px] font-medium text-gray-800">{title}</p>
      {children && <p className="text-[13px] text-gray-500 mt-1 max-w-md mx-auto">{children}</p>}
    </div>
  );
}

// ---- money and status -----------------------------------------------------------

// ₹1,23,456.78 with the paise lighter, figures lined up.
export function Money({ v, neg, className = "", strong }) {
  const n = Math.abs(Number(v) || 0);
  const [r, p] = n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).split(".");
  return (
    <span className={`tabular-nums whitespace-nowrap ${strong ? "font-semibold" : ""} ${className}`}>
      {neg || v < 0 ? "−" : ""}₹{r}<span className="opacity-45">.{p}</span>
    </span>
  );
}

// A status as a coloured pill with its icon. map: { status: { label, icon, cls } }.
export function StatusBadge({ s, map, size = "md" }) {
  const st = map?.[s] || { label: s, icon: CircleAlert, cls: "bg-gray-100 text-gray-600 ring-gray-200" };
  const Icon = st.icon;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full ring-1 ring-inset font-medium whitespace-nowrap ${size === "sm" ? "px-2 py-0.5 text-[12px]" : "px-2.5 py-0.5 text-[13px]"} ${st.cls}`}>
      <Icon className="size-3.5 shrink-0" strokeWidth={2} />
      {st.label}
    </span>
  );
}

// "12d overdue" (red), "in 5d" (amber), or the date; the exact date on hover.
export function DueText({ due, now = today(), muted }) {
  const d = dueInfo(due, now);
  if (!d) return <span className="text-gray-400">—</span>;
  if (muted) return <span className="text-gray-500">{fmtDate(due)}</span>;
  if (d.tone === "overdue")
    return (
      <span title={`Was due ${fmtDateLong(due)}`} className="inline-flex items-center gap-1 text-red-600 font-medium whitespace-nowrap">
        <TriangleAlert className="size-3.5" /> {d.label}
      </span>
    );
  if (d.tone === "soon")
    return (
      <span title={`Due ${fmtDateLong(due)}`} className="inline-flex items-center gap-1 text-amber-700 font-medium whitespace-nowrap">
        <Clock className="size-3.5" /> {d.label}
      </span>
    );
  return <span title={`Due ${fmtDateLong(due)}`} className="text-gray-700 whitespace-nowrap">{d.label}</span>;
}

// ---- dates --------------------------------------------------------------------------

// A date box: typed or picked, with the weekday and how far off it is
// spelt out, and quick picks (days from today).
export function DateField({ value, onChange, quick = [0, 15, 30, 45, 60], postDatedHint = true }) {
  const now = today();
  const n = value ? daysBetween(now, value) : null;
  return (
    <div>
      <div className="relative">
        <CalendarDays className="size-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input type="date" value={value || ""} onChange={(e) => onChange(e.target.value)} className={`${inputCls} pl-9`} />
      </div>
      <div className="flex flex-wrap items-center gap-1.5 mt-2">
        {quick.map((d) => {
          const v = addDays(now, d), on = v === value;
          return (
            <button key={d} type="button" onClick={() => onChange(v)}
              className={`h-7 px-2.5 rounded-full text-[12px] font-medium border transition-colors ${on ? "bg-navy-900 text-white border-navy-900" : "bg-white text-gray-600 border-gray-200 hover:border-gray-400"}`}>
              {d === 0 ? "Today" : d === 1 ? "Tomorrow" : d === -1 ? "Yesterday" : d > 0 ? `+${d} days` : `${-d} days ago`}
            </button>
          );
        })}
      </div>
      {value && (
        <p className="mt-2 text-[12px] text-gray-500 flex items-center gap-1.5">
          {fmtDateLong(value)}
          {postDatedHint && n > 0 && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-200 font-medium">
              <CalendarClock className="size-3.5" /> Post-dated · in {n} day{n > 1 ? "s" : ""}
            </span>
          )}
          {n < 0 && <span className="text-gray-400">· {-n} day{n < -1 ? "s" : ""} ago</span>}
        </p>
      )}
    </div>
  );
}

// One button for a from–to range. The panel has quick picks (this month,
// last 3 months, financial years…), a financial year of month chips — click
// one month for that month, a second to stretch it into a range — and exact
// dates. When the range is whole months, arrows either side step it back or
// on by its own length (Nov → Oct, or Oct–Dec → Jul–Sep).
const MONTHS = ["Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Jan", "Feb", "Mar"];
const ymOf = (fyStartYear, i) => `${i < 9 ? fyStartYear : fyStartYear + 1}-${String(((i + 3) % 12) + 1).padStart(2, "0")}`;
const shiftYm = (ym, n) => {
  const t = Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1 + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
};

export function DateRangeButton({ from, to, onChange, label = "Date" }) {
  const now = today();
  const set = !!(from || to);
  const span = wholeMonths(from, to);
  const step = (dir) => {
    const a = shiftYm(from.slice(0, 7), dir * span), b = shiftYm(to.slice(0, 7), dir * span);
    onChange(`${a}-01`, monthEnd(`${b}-01`));
  };
  const arrow = "h-10 w-8 inline-flex items-center justify-center border border-indigo-300 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 disabled:opacity-40";
  return (
    <span className="inline-flex items-stretch">
      {span > 0 && (
        <button type="button" onClick={() => step(-1)} className={`${arrow} rounded-l-lg border-r-0`} aria-label="Earlier" title={`Back ${span === 1 ? "a month" : `${span} months`}`}>
          <ChevronLeft className="size-4" />
        </button>
      )}
      <Popover
        width="w-[22rem]"
        button={({ toggle, open }) => (
          <button type="button" onClick={toggle}
            className={`h-10 inline-flex items-center gap-2 px-3 border text-[14px] transition-colors ${span ? "" : "rounded-l-lg"} ${span && to.slice(0, 7) < now.slice(0, 7) ? "" : "rounded-r-lg"} ${set ? "border-indigo-300 bg-indigo-50 text-indigo-800" : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50"} ${open ? "ring-4 ring-indigo-100" : ""}`}>
            <CalendarDays className="size-4 opacity-70" />
            <span className="text-gray-500">{label}:</span>
            <span className="font-medium">{rangeLabel(from, to, now)}</span>
            <ChevronDown className="size-4 opacity-60" />
          </button>
        )}
      >
        {({ close }) => <RangePanel from={from} to={to} now={now} onChange={onChange} close={close} />}
      </Popover>
      {span > 0 && to.slice(0, 7) < now.slice(0, 7) && (
        <button type="button" onClick={() => step(1)} className={`${arrow} rounded-r-lg border-l-0`} aria-label="Later" title={`On ${span === 1 ? "a month" : `${span} months`}`}>
          <ChevronRight className="size-4" />
        </button>
      )}
    </span>
  );
}

function RangePanel({ from, to, now, onChange, close }) {
  const [fy, setFy] = useState(() => Number(fyOf(from || now)[0].slice(0, 4)));
  const [anchor, setAnchor] = useState(""); // first month clicked, waiting for the second
  const nowYm = now.slice(0, 7);
  const span = wholeMonths(from, to);
  const pick = (ym) => {
    if (!anchor) {
      setAnchor(ym);
      onChange(`${ym}-01`, monthEnd(`${ym}-01`));
      return;
    }
    const [a, b] = anchor <= ym ? [anchor, ym] : [ym, anchor];
    setAnchor("");
    onChange(`${a}-01`, monthEnd(`${b}-01`));
    close();
  };
  const chip = "h-8 px-2.5 rounded-full text-[13px] font-medium transition-colors";
  return (
    <div>
      <div className="flex flex-wrap gap-1.5">
        <button type="button" onClick={() => { onChange("", ""); close(); }}
          className={`${chip} ${!from && !to ? "bg-navy-900 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"}`}>All dates</button>
        {datePresets(now).filter((p) => p.key !== "7d").map((p) => {
          const on = p.from === from && p.to === to;
          return (
            <button key={p.key} type="button" onClick={() => { onChange(p.from, p.to); close(); }}
              className={`${chip} ${on ? "bg-navy-900 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"}`}>{p.label}</button>
          );
        })}
      </div>

      <div className="mt-3 pt-3 border-t border-gray-100">
        <div className="flex items-center justify-between mb-2">
          <button type="button" onClick={() => setFy(fy - 1)} className="p-1 rounded-md text-gray-500 hover:bg-gray-100 hover:text-gray-900" aria-label="Previous year"><ChevronLeft className="size-4" /></button>
          <span className="text-[13px] font-semibold text-gray-800">FY {fy}-{String(fy + 1).slice(2)}</span>
          <button type="button" onClick={() => setFy(fy + 1)} disabled={`${fy + 1}-04` > nowYm} className="p-1 rounded-md text-gray-500 hover:bg-gray-100 hover:text-gray-900 disabled:opacity-30" aria-label="Next year"><ChevronRight className="size-4" /></button>
        </div>
        <div className="grid grid-cols-4 gap-1">
          {MONTHS.map((m, i) => {
            const ym = ymOf(fy, i);
            const future = ym > nowYm;
            const inRange = from && to && ym >= from.slice(0, 7) && ym <= to.slice(0, 7);
            const whole = inRange && span > 0;
            const isAnchor = anchor === ym;
            return (
              <button key={ym} type="button" disabled={future} onClick={() => pick(ym)}
                className={`h-9 rounded-lg text-[13px] font-medium transition-colors disabled:text-gray-300 disabled:cursor-not-allowed ${
                  isAnchor ? "bg-navy-900 text-white ring-2 ring-gold-400" : whole ? "bg-navy-900 text-white" : inRange ? "bg-indigo-50 text-indigo-800" : "text-gray-700 hover:bg-gray-100"
                }`}>
                {m}{(i === 0 || i === 9) && <span className="opacity-60"> {ym.slice(2, 4)}</span>}
              </button>
            );
          })}
        </div>
        <p className="text-[12px] text-gray-500 mt-2 h-4">
          {anchor ? "Now click the last month of the range — or close to keep one month." : "Click a month; click a second one for a range."}
        </p>
      </div>

      <details className="mt-3 pt-3 border-t border-gray-100" open={!!(hasRange(from, to) && !span && !datePresets(now).some((p) => p.from === from && p.to === to))}>
        <summary className="text-[12px] font-medium text-gray-500 cursor-pointer select-none hover:text-gray-800">Exact dates</summary>
        <div className="flex items-center gap-2 mt-2">
          <input type="date" value={from || ""} max={to || undefined} onChange={(e) => onChange(e.target.value, to)} className={`${smallInputCls} flex-1 min-w-0`} />
          <span className="text-gray-400 text-[13px]">to</span>
          <input type="date" value={to || ""} min={from || undefined} onChange={(e) => onChange(from, e.target.value)} className={`${smallInputCls} flex-1 min-w-0`} />
        </div>
      </details>
    </div>
  );
}
const hasRange = (a, b) => !!(a || b);

// ---- overlays -----------------------------------------------------------------------

// A panel under a button; closes on a click outside or Escape.
// button: ({ open, toggle }) => element; children: element or ({ close }) => element.
export function Popover({ button, children, align = "left", width = "w-72" }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const down = (e) => !ref.current?.contains(e.target) && setOpen(false);
    const key = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  const close = useCallback(() => setOpen(false), []);
  return (
    <div ref={ref} className="relative inline-block">
      {button({ open, toggle: () => setOpen((o) => !o), close })}
      {open && (
        <div className={`absolute z-40 mt-2 ${align === "right" ? "right-0" : "left-0"} ${width} rounded-xl border border-gray-200 bg-white shadow-xl shadow-navy-950/10 p-3`}>
          {typeof children === "function" ? children({ close }) : children}
        </div>
      )}
    </div>
  );
}

// An (i) that shows a note on hover or focus — in place of long help text.
export function InfoTip({ children, align = "left" }) {
  return (
    <span className="relative inline-flex group align-middle">
      <button type="button" className="text-gray-400 hover:text-gray-700 focus:text-gray-700 focus:outline-none" aria-label="More info">
        <Info className="size-3.5" />
      </button>
      <span className={`pointer-events-none absolute z-50 top-full mt-1.5 ${align === "right" ? "right-0" : "-left-2"} w-72 rounded-lg bg-navy-900 text-white text-[12px] leading-relaxed font-normal normal-case tracking-normal px-3 py-2 shadow-xl opacity-0 invisible group-hover:opacity-100 group-hover:visible group-focus-within:opacity-100 group-focus-within:visible transition-opacity`}>
        {children}
      </span>
    </span>
  );
}

// A filter that is on, with a ✕ to take it off.
export function Chip({ children, onRemove }) {
  return (
    <span className="inline-flex items-center gap-1 h-7 pl-2.5 pr-1 rounded-full bg-indigo-50 text-indigo-800 ring-1 ring-inset ring-indigo-200 text-[13px] font-medium">
      {children}
      <button type="button" onClick={onRemove} className="p-0.5 rounded-full hover:bg-indigo-100" aria-label="Remove filter">
        <X className="size-3.5" />
      </button>
    </span>
  );
}

// A summary figure at the top of the page; clicking filters to it.
const TONES = {
  gray: { icon: "bg-gray-100 text-gray-600", value: "text-gray-900" },
  red: { icon: "bg-red-50 text-red-600", value: "text-red-600" },
  amber: { icon: "bg-amber-50 text-amber-700", value: "text-gray-900" },
  indigo: { icon: "bg-indigo-50 text-indigo-600", value: "text-gray-900" },
  sky: { icon: "bg-sky-50 text-sky-700", value: "text-gray-900" },
};
export function StatCard({ icon: Icon, label, value, sub, tone = "gray", onClick, active }) {
  const t = TONES[tone];
  return (
    <button type="button" onClick={onClick} disabled={!onClick}
      className={`${cardCls} text-left px-4 py-3 flex items-start gap-3 transition-all disabled:cursor-default ${onClick ? "hover:border-gray-300 hover:shadow-md" : ""} ${active ? "ring-2 ring-indigo-500 border-transparent" : ""}`}>
      <span className={`size-9 shrink-0 rounded-lg flex items-center justify-center ${t.icon}`}>
        <Icon className="size-[18px]" />
      </span>
      <span className="min-w-0">
        <span className="block text-[12px] font-medium text-gray-500">{label}</span>
        <span className={`block text-[20px] leading-7 font-semibold tabular-nums tracking-tight ${t.value}`}>{value}</span>
        {sub && <span className="block text-[12px] text-gray-500 truncate">{sub}</span>}
      </span>
    </button>
  );
}

// ---- toast ------------------------------------------------------------------------------

// [element, say]: say(message, isError, { label, run } to offer an action such as Undo).
export function useToast() {
  const [t, setT] = useState(null);
  const timer = useRef(null);
  const say = useCallback((msg, err, action) => {
    setT({ msg, err, action });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setT(null), err ? 9000 : action ? 6000 : 3200);
  }, []);
  const el = t && (
    <div role="status" className={`fixed bottom-6 left-1/2 -translate-x-1/2 z-[70] max-w-[min(92vw,640px)] flex items-start gap-2.5 pl-3.5 pr-2 py-2.5 rounded-xl shadow-2xl text-[14px] ${t.err ? "bg-red-600 text-white" : "bg-navy-900 text-white"}`}>
      {t.err ? <CircleAlert className="size-4 mt-0.5 shrink-0" /> : <Check className="size-4 mt-0.5 shrink-0 text-emerald-400" />}
      <span className="leading-snug py-px">{t.msg}</span>
      {t.action && (
        <button type="button" onClick={() => { setT(null); t.action.run(); }} className="ml-1 px-2 py-0.5 rounded-md bg-white/15 hover:bg-white/25 font-medium whitespace-nowrap">
          {t.action.label}
        </button>
      )}
      <button type="button" onClick={() => setT(null)} className="p-1 text-white/60 hover:text-white" aria-label="Dismiss">
        <X className="size-3.5" />
      </button>
    </div>
  );
  return [el, say];
}
