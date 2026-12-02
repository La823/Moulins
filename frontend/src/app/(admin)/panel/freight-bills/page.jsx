import { redirect } from "next/navigation";

// Moved into Analysis (Analysis › Freight bills); old links land there.
export default function Moved() {
  redirect("/panel/marg-analysis/freight-bills");
}
