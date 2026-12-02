import { Suspense } from "react";
import PageShell from "@/components/admin/ui/PageShell";
import AnalysisNav from "@/components/admin/analysis/AnalysisNav";

// Every Analysis page (overview, day to day, sales, customers, ratings,
// suppliers, products, bills) on the redesigned shell under one header.
export default function Layout({ children }) {
  return (
    <PageShell>
      <Suspense fallback={null}>
        <AnalysisNav />
      </Suspense>
      {children}
    </PageShell>
  );
}
