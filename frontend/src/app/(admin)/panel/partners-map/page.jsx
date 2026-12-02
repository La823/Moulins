import { redirect } from "next/navigation";

// Moved into Partners (the Map view); old links land there.
export default function Moved() {
  redirect("/panel/users?view=map");
}
