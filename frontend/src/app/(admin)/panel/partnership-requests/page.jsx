import { redirect } from "next/navigation";

// Moved under Partners (Partners › Requests); old links land there.
export default function Moved() {
  redirect("/panel/users/requests");
}
