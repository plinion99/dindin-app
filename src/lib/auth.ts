import "server-only";
import { cookies } from "next/headers";
import { access } from "./gate";

// Toda Server Action confere de novo: elas podem ser chamadas direto por POST.
export async function requireUser() {
  const { state, session } = await access(await cookies());
  if (state !== "ok" || !session) throw new Error("Não autorizado");
  return session;
}
