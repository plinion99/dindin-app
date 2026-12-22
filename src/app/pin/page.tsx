import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { newPin } from "@/app/account-actions";
import { PinEntry } from "@/components/PinPad";
import { canCreate, hasPin } from "@/lib/pin";
import { getSession } from "@/lib/gate";

export const metadata = { title: "PIN · Din Din" };

export default async function Pin() {
  const session = await getSession(await cookies());
  if (session?.kind !== "celular") redirect("/");
  const exists = await hasPin();
  // Sem PIN e sem ter acabado de digitar a senha: começa de novo pela senha.
  if (!exists && !canCreate(session.born)) redirect("/entrar?pin=novo");
  return <main className="lock"><PinEntry create={!exists} forgot={newPin} /></main>;
}
