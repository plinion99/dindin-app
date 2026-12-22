"use client";
import { useActionState, useState } from "react";
import { changePassword, confirmRecovery, logoutAll, saveRecovery, type Step } from "@/app/account-actions";

export const Note = ({ state }: { state: Step }) =>
  state?.message ? <p className={`msg wide ${state.ok ? "ok" : "err"}`} role="status">{state.message}</p> : null;

export const CodeField = (props: { value?: string; onChange?: (e: React.ChangeEvent<HTMLInputElement>) => void }) => (
  <label className="f">Código de 8 números<input name="codigo" inputMode="numeric" autoComplete="one-time-code" required maxLength={12} placeholder="0000 0000" {...props} /></label>
);

export const EmailSteps = () => (
  <ol className="steps">
    <li>Crie uma conta grátis no <a href="https://resend.com/signup" target="_blank" rel="noreferrer">Resend</a>, o serviço que envia o código, usando o seu e-mail pessoal.</li>
    <li>Abra <a href="https://resend.com/api-keys" target="_blank" rel="noreferrer">API Keys</a>, crie uma chave com a permissão <b>Sending access</b> e copie.</li>
    <li>Escreva aqui o mesmo e-mail e cole a chave.</li>
  </ol>
);

export function RecoveryForm({ askPassword }: { askPassword?: boolean }) {
  const [sent, send, sending] = useActionState<Step, FormData>(saveRecovery, null);
  const [done, confirm, confirming] = useActionState<Step, FormData>(confirmRecovery, null);
  const [email, setEmail] = useState("");
  const [key, setKey] = useState("");
  if (done?.ok) return <Note state={done} />;
  return (
    <>
      <form action={send} className="form">
        <label className="f">Seu e-mail<input type="email" name="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" /></label>
        <label className="f">Chave do Resend<input type="password" name="chave" value={key} onChange={(e) => setKey(e.target.value)} placeholder="re_…" required autoComplete="off" /></label>
        {askPassword && <label className="f">Senha do app<input type="password" name="senha" required autoComplete="current-password" /></label>}
        <div><button className={`btn ${sent?.sent ? "" : "pri"}`} disabled={sending}>{sending ? "Enviando…" : sent?.sent ? "Enviar outro código" : "Enviar código"}</button></div>
        <Note state={sent} />
      </form>
      {sent?.sent && (
        <form action={confirm} className="form" style={{ marginTop: 14 }}>
          <CodeField />
          <div><button className="btn pri" disabled={confirming}>{confirming ? "Conferindo…" : "Confirmar e-mail"}</button></div>
          <Note state={done} />
        </form>
      )}
    </>
  );
}

export function ChangePasswordForm() {
  const [state, action, pending] = useActionState<Step, FormData>(changePassword, null);
  return (
    <form action={action} className="form">
      <label className="f">Senha atual<input type="password" name="atual" required autoComplete="current-password" /></label>
      <label className="f">Senha nova<input type="password" name="nova" required minLength={12} autoComplete="new-password" /></label>
      <div><button className="btn pri" disabled={pending}>{pending ? "Trocando…" : "Trocar a senha"}</button></div>
      <p className="lbl wide" style={{ fontSize: 14 }}>Pelo menos 12 caracteres. Os outros aparelhos vão precisar da senha nova.</p>
      <Note state={state} />
    </form>
  );
}

export function LogoutAllForm() {
  const [state, action, pending] = useActionState<Step, FormData>(logoutAll, null);
  return (
    <form action={action} className="form">
      <label className="f">Senha do app<input type="password" name="senha" required autoComplete="current-password" /></label>
      <div><button className="btn neg" disabled={pending}>{pending ? "Saindo…" : "Sair de todos"}</button></div>
      <p className="lbl wide" style={{ fontSize: 14 }}>Use se perdeu um aparelho. Todos vão pedir a senha de novo, inclusive este.</p>
      <Note state={state} />
    </form>
  );
}
