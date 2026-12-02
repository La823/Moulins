import { redirect } from "next/navigation";

// Moved under Partners (Partners › Requests › From partners); old links land there.
export default function Moved() {
  redirect("/panel/users/requests?kind=app");
}
