"use client";

// Analysis › Bills › Year by year (was /panel/all-bills): every party's bills,
// a section per financial year — this year live from Marg (with line items),
// 2025-26 from the Day Book. Click a party to see only its bills.

import { useState } from "react";
import Loader from "@/components/Loader";
import { LiveYear, DaybookYear, liveFYStarts, useDaybookFYs, BILL_NUMBER_NOTE } from "@/components/admin/BillsByYear";
import { SearchBox, cardCls } from "@/components/admin/ui/kit";

export default function BillsYears() {
  const daybookFYs = useDaybookFYs();
  const [search, setSearch] = useState("");
  const [input, setInput] = useState("");

  return (
    <>
      <div className={`${cardCls} px-4 py-3 mb-5 flex flex-wrap items-center gap-3`}>
        <form onSubmit={(e) => { e.preventDefault(); setSearch(input.trim()); }} className="flex-1 min-w-64 max-w-lg">
          <SearchBox value={input} onChange={(v) => { setInput(v); if (!v) setSearch(""); }} placeholder="Bill no or party — press Enter" />
        </form>
        <p className="text-[12px] text-gray-500 max-w-xl">Click a party to see only its bills. {BILL_NUMBER_NOTE}</p>
      </div>

      {!daybookFYs ? (
        <Loader />
      ) : (
        <>
          {/* keyed by the search so each year goes back to its first page */}
          {liveFYStarts().map((y) => (
            <LiveYear key={`${y}:${search}`} search={search} start={y} />
          ))}
          {daybookFYs.map((fy) => (
            <DaybookYear key={`${fy}:${search}`} search={search} fy={fy} />
          ))}
        </>
      )}
    </>
  );
}
