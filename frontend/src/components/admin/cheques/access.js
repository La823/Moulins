"use client";

import { useAuth } from "@/context/AuthContext";

// Who may make or change cheques (cheques_edit; admins always). Staff with
// only cheques_view see every screen without the buttons that change things.
export function useChequeEdit() {
  const { user } = useAuth();
  return user?.role === "admin" || (user?.permissions || []).includes("cheques_edit");
}
