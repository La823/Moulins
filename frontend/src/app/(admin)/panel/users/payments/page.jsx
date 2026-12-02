"use client";

// Partners › Payments (was /panel/payments): what partners paid, sent from the
// app with a screenshot, to check against the bank. Tabs by status with
// counts; click a payment to see the screenshot and verify or reject it.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, IndianRupee } from "lucide-react";
import { apiFetch } from "@/lib/api";
import PageHeader from "@/components/admin/ui/PageHeader";
import PaymentsList, { PAY_STATUS } from "@/components/admin/partners/PaymentsList";
import { useToast } from "@/components/admin/ui/kit";

export default function Payments() {
  const [status, setStatus] = useState("pending");
  const [counts, setCounts] = useState({});
  const [toast, say] = useToast();

  const loadCounts = useCallback(() => {
    Promise.all(
      ["pending", "verified", "rejected", ""].map((s) =>
        apiFetch(`/admin/payments?limit=1${s ? `&status=${s}` : ""}`).then((d) => [s || "all", d?.total || 0]).catch(() => [s || "all", 0]),
      ),
    ).then((pairs) => setCounts(Object.fromEntries(pairs)));
  }, []);
  useEffect(() => {
    loadCounts();
  }, [loadCounts]);

  return (
    <>
      <PageHeader
        above={
          <Link href="/panel/users" className="inline-flex items-center gap-1 h-7 text-[13px] font-medium text-white/60 hover:text-white">
            <ArrowLeft className="size-3.5" /> Partners
          </Link>
        }
        icon={IndianRupee}
        title="Payments"
        subtitle="What partners paid, sent from the app with a screenshot. Check it against the bank, then verify."
        tabs={[
          ...Object.entries(PAY_STATUS).map(([k, s]) => ({ k, label: s.label, icon: s.icon, count: counts[k] })),
          { k: "", label: "All", count: counts.all },
        ]}
        active={status}
        onTab={setStatus}
      />
      <PaymentsList key={status} status={status} say={say} onChanged={loadCounts} />
      {toast}
    </>
  );
}
