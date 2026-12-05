"use client";

import { Suspense } from "react";
import FormsPage from "@/components/admin/analysis/forms";

export default function Page() {
  return (
    <Suspense fallback={null}>
      <FormsPage />
    </Suspense>
  );
}
