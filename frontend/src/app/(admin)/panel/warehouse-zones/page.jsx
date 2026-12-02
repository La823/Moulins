import { redirect } from "next/navigation";

// Moved into Products (Products › Inventory codes & zones); old links and bookmarks land there.
export default function Moved() {
  redirect("/panel/products/codes");
}
