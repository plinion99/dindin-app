"use client";
import { useActionState, useSyncExternalStore } from "react";
import { login } from "@/app/actions";

// O iPad se apresenta como Mac: só o navegador sabe que a tela é de toque.
const isTablet = () => /Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
const never = () => () => {};

export function LoginForm({ phone, newPin }: { phone: boolean; newPin: boolean }) {
  const [state, action, pending] = useActionState(login, null);
  const tablet = useSyncExternalStore(never, isTablet, () => false);
  return (
    <form action={action} style={{ display: "grid", gap: 14 }}>
      <label className="f">Senha
        <input type="password" name="senha" autoComplete="current-password" required autoFocus />
      </label>
      {newPin && <input type="hidden" name="novo_pin" value="1" />}
      {phone || tablet ? <input type="hidden" name="celular" value="1" /> : (
        <label className="keep">
          <input type="checkbox" name="manter" />
          <span>Manter conectado neste computador<small>Por 30 dias. Sem marcar, a senha é pedida de novo quando você fecha o navegador, ou em até 12 horas.</small></span>
        </label>
      )}
      {state?.error && <p className="msg err" role="alert">{state.error}</p>}
      <button className="btn lime" disabled={pending} style={{ justifyContent: "center" }}>{pending ? "Entrando…" : "Entrar"}</button>
    </form>
  );
}
