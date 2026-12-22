import { headers } from "next/headers";
import { Wordmark } from "@/components/Logo";
import { isPhone } from "@/lib/session";
import { LoginForm } from "./LoginForm";

export const metadata = { title: "Entrar · Din Din" };

export default async function Entrar({ searchParams }: { searchParams: Promise<{ pin?: string }> }) {
  const { pin } = await searchParams;
  return (
    <div className="login">
      <div className="card">
        <Wordmark width={170} />
        <p className="lbl">{pin === "novo" ? "Digite a senha do app para criar um PIN novo."
          : pin === "bloqueado" ? "Foram 5 tentativas erradas do PIN. Entre com a senha do app."
          : "Seu painel financeiro. Só você entra aqui."}</p>
        <LoginForm phone={isPhone((await headers()).get("user-agent"))} newPin={pin === "novo"} />
      </div>
    </div>
  );
}
