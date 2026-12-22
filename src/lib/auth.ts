import "server-only";
import { cookies } from "next/headers";
import { access } from "./session";

// Toda Server Action confere de novo: elas podem ser chamadas direto por POST.
export async function requireUser() {
  if (access(await cookies()) !== "ok") throw new Error("Não autorizado");
}
