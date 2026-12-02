import { redirect } from "next/navigation";

// Moved under Partners (Partners › Deletion requests); old links land there.
export default function Moved() {
  redirect("/panel/users/deletion-requests");
}
