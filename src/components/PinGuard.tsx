import { cookies } from "next/headers";
import { newPin } from "@/app/actions";
import { COOKIE, readSession } from "@/lib/session";
import { PinLock } from "./PinPad";

// Roda antes de a tela pintar: app recém-aberto começa coberto, mesmo que o último PIN ainda valha.
const cover = `try{if(!sessionStorage.getItem('dindin-aberto'))document.documentElement.dataset.lock='1'}catch(e){document.documentElement.dataset.lock='1'}`;

export async function PinGuard() {
  if (readSession((await cookies()).get(COOKIE)?.value)?.kind !== "celular") return null;
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: cover }} />
      <PinLock forgot={newPin} />
    </>
  );
}
