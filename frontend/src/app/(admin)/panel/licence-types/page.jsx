import { redirect } from "next/navigation";

// Moved into Products (Products › Licence types); old links and bookmarks land there.
export default function Moved() {
  redirect("/panel/products/licences");
}
