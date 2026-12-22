import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { newPin } from "@/app/actions";
import { PinEntry } from "@/components/PinPad";
import { canCreate, hasPin } from "@/lib/pin";
import { COOKIE, readSession } from "@/lib/session";

export const metadata = { title: "PIN · Din Din" };

export default async function Pin() {
  const session = readSession((await cookies()).get(COOKIE)?.value);
  if (session?.kind !== "celular") redirect("/");
  const exists = await hasPin();
  // Sem PIN e sem ter acabado de digitar a senha: começa de novo pela senha.
  if (!exists && !canCreate(session.since)) redirect("/entrar?pin=novo");
  return <main className="lock"><PinEntry create={!exists} forgot={newPin} /></main>;
}
