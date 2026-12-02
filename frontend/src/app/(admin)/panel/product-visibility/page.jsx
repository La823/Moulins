import { redirect } from "next/navigation";

// Moved into Products (Products › Visibility); old links land there, keeping
// a chosen partner (?partner=).
export default async function Moved({ searchParams }) {
  const partner = (await searchParams)?.partner;
  redirect(`/panel/products/visibility${partner ? `?partner=${encodeURIComponent(partner)}` : ""}`);
}
