"use client";

import Link from "next/link";

// The navy header band of a redesigned admin page: an icon and title, the
// page's actions, and below either tabs (with counts) or anything else the
// page puts there (children), with a faint guilloche like the security print
// on a cheque. Colours: the navy / gold theme in app/globals.css.

// Buttons that sit on the band.
export const bandBtn = (on) =>
  `h-10 inline-flex items-center gap-2 px-4 rounded-lg text-[14px] font-semibold transition-colors whitespace-nowrap disabled:opacity-50 ${on ? "bg-gold-400 text-navy-950" : "bg-white text-navy-900 hover:bg-navy-50"}`;
export const bandGhostBtn = (on) =>
  `h-10 inline-flex items-center gap-2 px-3.5 rounded-lg text-[14px] font-medium ring-1 transition-colors whitespace-nowrap disabled:opacity-50 ${on ? "bg-gold-400 text-navy-950 ring-gold-400" : "bg-white/5 text-white/85 ring-white/20 hover:bg-white/15 hover:text-white"}`;
export const bandIconBtn = (on) =>
  `size-10 inline-flex items-center justify-center rounded-lg ring-1 transition-colors ${on ? "bg-gold-400 text-navy-950 ring-gold-400" : "bg-white/5 text-white/80 ring-white/20 hover:bg-white/15 hover:text-white"}`;

// tabs: [{ k, label, icon, count }]; count shows as a gold pill when > 0.
export default function PageHeader({ icon: Icon, title, subtitle, above, actions, tabs, active, onTab, aside, children }) {
  return (
    <div className="mb-6 rounded-2xl shadow-lg shadow-navy-950/15 ring-1 ring-navy-950/10">
      <div className="relative rounded-2xl bg-gradient-to-br from-navy-950 via-navy-900 to-navy-800 text-white">
        <div
          aria-hidden
          className="absolute inset-0 rounded-2xl opacity-[0.09] pointer-events-none"
          style={{
            backgroundImage:
              "repeating-radial-gradient(circle at 100% 0%, transparent 0 13px, #e6cf94 13px 14px), repeating-radial-gradient(circle at 0% 120%, transparent 0 17px, #ffffff 17px 18px)",
          }}
        />
        <div className="absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-gold-400/60 to-transparent" aria-hidden />

        {above && <div className="relative px-5 sm:px-6 pt-4 -mb-1">{above}</div>}
        <div className={`relative px-5 sm:px-6 pt-5 flex flex-wrap items-start justify-between gap-4 ${tabs || children ? "pb-1" : "pb-5"}`}>
          <div className="flex items-center gap-3.5 min-w-0">
            {Icon && (
              <span className="size-12 shrink-0 rounded-xl bg-white/10 ring-1 ring-gold-400/50 flex items-center justify-center shadow-inner">
                <Icon className="size-6 text-gold-300" strokeWidth={1.75} />
              </span>
            )}
            <div className="min-w-0">
              <h2 className="text-[28px] leading-8 font-semibold tracking-tight text-white truncate">{title}</h2>
              {subtitle && <div className="text-[13px] text-navy-100/70 mt-0.5">{subtitle}</div>}
            </div>
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>

        {tabs && (
          <div className="relative px-3 sm:px-4 mt-3 flex flex-wrap items-center justify-between gap-3">
            <nav className="flex gap-1 overflow-x-auto no-scrollbar">
              {tabs.map(({ k, label, icon: TabIcon, count, href }) => {
                const on = active === k;
                // a tab with an href is a link to its own page (sibling pages: the breadcrumb swaps, not grows)
                const Tag = href ? Link : "button";
                const props = href ? { href, "data-crumb": "replace" } : { type: "button", onClick: () => onTab(k) };
                return (
                  <Tag key={k} {...props}
                    className={`relative inline-flex items-center gap-2 px-3.5 h-12 text-[14px] font-medium whitespace-nowrap transition-colors ${on ? "text-white" : "text-white/55 hover:text-white"}`}>
                    {TabIcon && <TabIcon className={`size-4 ${on ? "text-gold-300" : ""}`} />}
                    {label}
                    {count > 0 && (
                      <span className={`min-w-5 h-5 px-1.5 rounded-full text-[11px] font-bold flex items-center justify-center tabular-nums ${on ? "bg-gold-400 text-navy-950" : "bg-white/15 text-white/90"}`}>{count}</span>
                    )}
                    {on && <span className="absolute left-3 right-3 bottom-0 h-[3px] rounded-t-full bg-gold-400" />}
                  </Tag>
                );
              })}
            </nav>
            {aside && <div className="pb-2.5">{aside}</div>}
          </div>
        )}
        {children && <div className="relative px-5 sm:px-6 pt-3 pb-5">{children}</div>}
      </div>
    </div>
  );
}
