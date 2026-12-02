import { redirect } from "next/navigation";

// Moved into Products (Products › HSN & GST); old links and bookmarks land there.
export default function Moved() {
  redirect("/panel/products/hsn");
}
