"use client";

// A card on a group's page (Team, …): one page of the group, its headline
// number, a line of detail, anything waiting in amber, and the whole card
// opens the page.

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { cardCls } from "@/components/admin/ui/kit";

export default function HubCard({ href, icon: Icon, title, about, value, sub, alert, tone = "bg-navy-50 text-navy-800" }) {
  return (
    <Link href={href} className={`group ${cardCls} p-5 flex flex-col hover:border-gray-300 hover:shadow-md transition`}>
      <div className="flex items-start gap-3">
        <span className={`size-10 shrink-0 rounded-xl flex items-center justify-center ${tone}`}><Icon className="size-5" /></span>
        <div className="min-w-0 flex-1">
          <h3 className="text-[16px] font-semibold text-gray-900">{title}</h3>
          <p className="text-[13px] text-gray-500 leading-snug">{about}</p>
        </div>
        <ArrowRight className="size-4 text-gray-300 group-hover:text-indigo-600 transition-colors" />
      </div>
      <div className="mt-4 flex items-end justify-between gap-3">
        <div>
          <div className="text-[26px] leading-8 font-semibold tracking-tight tabular-nums text-gray-900">{value ?? <span className="inline-block w-12 h-7 rounded bg-gray-100 animate-pulse align-middle" />}</div>
          {sub && <div className="text-[13px] text-gray-600">{sub}</div>}
        </div>
      </div>
      {alert && <div className="mt-3 rounded-lg bg-amber-50 ring-1 ring-inset ring-amber-200 px-3 py-1.5 text-[13px] font-medium text-amber-800">{alert}</div>}
    </Link>
  );
}
