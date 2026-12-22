"use client";
import Link from "next/link";
import { useActionState } from "react";
import { login } from "@/app/account-actions";
import { DeviceField } from "./DeviceField";

export function LoginForm({ phone, newPin }: { phone: boolean; newPin: boolean }) {
  const [state, action, pending] = useActionState(login, null);
  return (
    <form action={action} style={{ display: "grid", gap: 14 }}>
      <label className="f">Senha do app
        <input type="password" name="senha" autoComplete="current-password" required autoFocus />
      </label>
      {newPin && <input type="hidden" name="novo_pin" value="1" />}
      <DeviceField phone={phone} />
      {state?.error && <p className="msg err" role="alert">{state.error}</p>}
      <button className="btn lime" disabled={pending} style={{ justifyContent: "center" }}>{pending ? "Entrando…" : "Entrar"}</button>
      <Link className="forgot" href="/entrar/recuperar">Esqueci a senha</Link>
    </form>
  );
}
