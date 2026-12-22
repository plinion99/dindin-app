"use client";
import { useActionState, useState } from "react";
import { changePassword, confirmRecovery, logoutAll, resendRecovery, saveRecovery, type Step } from "@/app/account-actions";

export const Note = ({ state }: { state: Step }) =>
  state?.message ? <p className={`msg wide ${state.ok ? "ok" : "err"}`} role="status">{state.message}</p> : null;

export const CodeField = (props: { value?: string; onChange?: (e: React.ChangeEvent<HTMLInputElement>) => void }) => (
  <label className="f">Código de 8 números<input name="codigo" inputMode="numeric" autoComplete="one-time-code" required maxLength={12} placeholder="0000 0000" {...props} /></label>
);

const EmailSteps = () => (
  <ol className="steps">
    <li>Crie uma conta grátis no <a href="https://resend.com/signup" target="_blank" rel="noreferrer">Resend</a>, o serviço que envia o código, usando o seu e-mail pessoal.</li>
    <li>Abra <a href="https://resend.com/api-keys" target="_blank" rel="noreferrer">API Keys</a>, crie uma chave com a permissão <b>Sending access</b> e copie.</li>
    <li>Escreva aqui o mesmo e-mail e cole a chave.</li>
  </ol>
);

// `waiting` vem do servidor: o e-mail que já recebeu um código. Assim o campo continua na tela mesmo se a página recarregar.
export function RecoveryForm({ askPassword, waiting }: { askPassword?: boolean; waiting?: string | null }) {
  const [sent, send, sending] = useActionState<Step, FormData>(saveRecovery, null);
  const [again, resend, resending] = useActionState<Step>(resendRecovery, null);
  const [done, confirm, confirming] = useActionState<Step, FormData>(confirmRecovery, null);
  const [email, setEmail] = useState("");
  const [key, setKey] = useState("");
  const [code, setCode] = useState("");
  if (done?.ok) return <Note state={done} />;
  const start = (
    <>
      <EmailSteps />
      <form action={send} className="form">
        <label className="f">Seu e-mail<input type="email" name="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" /></label>
        <label className="f">Chave do Resend<input type="password" name="chave" value={key} onChange={(e) => setKey(e.target.value)} placeholder="re_…" required autoComplete="off" /></label>
        {askPassword && <label className="f">Senha do app<input type="password" name="senha" required autoComplete="current-password" /></label>}
        <div><button className="btn pri" disabled={sending}>{sending ? "Enviando…" : "Enviar código"}</button></div>
        {!sent?.ok && <Note state={sent} />}
      </form>
    </>
  );
  if (!waiting) return start;
  return (
    <>
      <p style={{ margin: "4px 0 14px" }}>Enviamos um código para <b>{waiting}</b>. Pode sair para copiar: este campo continua aqui quando você voltar. Olhe também o spam.</p>
      <form action={confirm} className="form">
        <CodeField value={code} onChange={(e) => setCode(e.target.value)} />
        <div><button className="btn pri" disabled={confirming}>{confirming ? "Conferindo…" : "Confirmar e-mail"}</button></div>
        <Note state={done} />
      </form>
      <form action={resend} style={{ marginTop: 14 }}>
        <button className="btn sm" disabled={resending}>{resending ? "Enviando…" : "Enviar outro código"}</button>
        <Note state={again} />
      </form>
      <details className="add" key={waiting}><summary className="btn ghost sm">Usar outro e-mail</summary>{start}</details>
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
