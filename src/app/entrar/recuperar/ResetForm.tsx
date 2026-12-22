"use client";
import Link from "next/link";
import { useActionState, useState } from "react";
import { askResetCode, resetPassword, type Step } from "@/app/account-actions";
import { CodeField, Note } from "@/components/AccountForms";
import { DeviceField } from "../DeviceField";

export function ResetForm({ phone, waiting }: { phone: boolean; waiting: boolean }) {
  const [asked, ask, asking] = useActionState<Step>(askResetCode, null);
  const [reset, action, pending] = useActionState<Step, FormData>(resetPassword, null);
  const [have, setHave] = useState(waiting);
  // Guardados aqui para não sumirem se o código estiver errado.
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const step2 = have || !!asked?.sent;
  return (
    <div style={{ display: "grid", gap: 14 }}>
      <p className="lbl">{step2 ? "Digite o código que chegou no e-mail e escolha a senha nova. O PIN do celular também será criado de novo." : "Vamos mandar um código para o seu e-mail de recuperação."}</p>
      <Note state={asked} />
      {step2 && (
        <form action={action} style={{ display: "grid", gap: 14 }}>
          <CodeField value={code} onChange={(e) => setCode(e.target.value)} />
          <label className="f">Senha nova<input type="password" name="nova" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={12} autoComplete="new-password" /><small className="lbl">Pelo menos 12 caracteres.</small></label>
          <DeviceField phone={phone} />
          <Note state={reset} />
          <button className="btn lime" disabled={pending} style={{ justifyContent: "center" }}>{pending ? "Trocando…" : "Trocar a senha e entrar"}</button>
        </form>
      )}
      <form action={ask} style={{ display: "grid" }}>
        <button className={`btn ${step2 ? "ghost" : "lime"}`} disabled={asking} style={{ justifyContent: "center" }}>{asking ? "Enviando…" : step2 ? "Enviar outro código" : "Enviar código"}</button>
      </form>
      {!step2 && <button type="button" className="forgot" onClick={() => setHave(true)}>Já tenho um código</button>}
      <Link className="forgot" href="/entrar">Voltar</Link>
    </div>
  );
}
