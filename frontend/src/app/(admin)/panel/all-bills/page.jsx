import { redirect } from "next/navigation";

// Moved into Analysis › Bills; old links and bookmarks land there.
export default function Moved() {
  redirect("/panel/marg-analysis/bills?view=years");
}
