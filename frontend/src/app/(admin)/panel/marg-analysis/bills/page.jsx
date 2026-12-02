"use client";

// Analysis › Bills: every Marg bill. "This year" is the live list with
// filters, line items and the sync; "Year by year" groups every party's bills
// by financial year, back to 2025-26 from the Day Book. ?view=years opens the
// second (old /panel/all-bills links land there).

import { Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CalendarRange, ReceiptText } from "lucide-react";
import { Segmented } from "@/components/admin/ui/kit";
import BillsLive from "@/components/admin/analysis/BillsLive";
import BillsYears from "@/components/admin/analysis/BillsYears";

export default function Page() {
  return (
    <Suspense fallback={null}>
      <Bills />
    </Suspense>
  );
}

function Bills() {
  const router = useRouter();
  const view = useSearchParams().get("view") === "years" ? "years" : "live";
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Segmented value={view} onChange={(v) => router.replace(`/panel/marg-analysis/bills${v === "years" ? "?view=years" : ""}`, { scroll: false })}
          options={[["live", "This year", null, ReceiptText], ["years", "Year by year", null, CalendarRange]]} />
        <p className="text-[13px] text-gray-500">
          {view === "live" ? "Every bill and line from Marg this financial year: sales, purchases, credit and debit notes." : "Each party's bills, a section per financial year."}
        </p>
      </div>
      {view === "live" ? <BillsLive /> : <BillsYears />}
    </>
  );
}
