import { redirect } from "next/navigation";

// Moved under Partners (Partners › Payments); old links land there.
export default function Moved() {
  redirect("/panel/users/payments");
}
