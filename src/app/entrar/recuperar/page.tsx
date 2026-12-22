import { headers } from "next/headers";
import { Wordmark } from "@/components/Logo";
import { codeWaiting } from "@/lib/recovery";
import { isPhone } from "@/lib/session";
import { ResetForm } from "./ResetForm";

export const metadata = { title: "Senha nova · Din Din" };

export default async function Recuperar() {
  return (
    <div className="login">
      <div className="card">
        <Wordmark width={170} />
        <ResetForm phone={isPhone((await headers()).get("user-agent"))} waiting={await codeWaiting("senha")} />
      </div>
    </div>
  );
}
