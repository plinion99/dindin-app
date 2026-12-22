"use client";
import { useActionState, useState } from "react";
import { bringAccounts, saveAiKey, savePluggyKeys, type SyncResult } from "@/app/actions";
import { fmt } from "@/lib/money";

const Result = ({ state }: { state: SyncResult }) =>
  state && <p className={`msg wide ${state.ok ? "ok" : "err"}`} role="status">{state.message}</p>;

// Os campos guardam o texto: se a conferência falhar, não precisa colar tudo de novo.
export function PluggyKeysForm() {
  const [state, action, pending] = useActionState<SyncResult, FormData>(savePluggyKeys, null);
  const [id, setId] = useState("");
  const [secret, setSecret] = useState("");
  return (
    <form action={action} className="form">
      <label className="f wide">Client ID<input name="client_id" value={id} onChange={(e) => setId(e.target.value)} required autoComplete="off" autoCapitalize="none" spellCheck={false} /></label>
      <label className="f wide">Client Secret<input type="password" name="client_secret" value={secret} onChange={(e) => setSecret(e.target.value)} required autoComplete="off" /></label>
      <div><button className="btn pri" disabled={pending}>{pending ? "Conferindo…" : "Conferir e guardar"}</button></div>
      <Result state={state} />
    </form>
  );
}

export function AiKeyForm() {
  const [state, action, pending] = useActionState<SyncResult, FormData>(saveAiKey, null);
  const [key, setKey] = useState("");
  return (
    <form action={action} className="form">
      <label className="f wide">Chave da IA<input type="password" name="chave" value={key} onChange={(e) => setKey(e.target.value)} placeholder="sk-ant-…" required autoComplete="off" /></label>
      <div><button className="btn pri" disabled={pending}>{pending ? "Conferindo…" : "Conferir e guardar"}</button></div>
      <Result state={state} />
    </form>
  );
}

export function BringAccountsForm({ accounts }: { accounts: { id: string; name: string; detail: string; balance: number }[] }) {
  const [state, action, pending] = useActionState<SyncResult, FormData>(bringAccounts, null);
  return (
    <form action={action}>
      <div className="list">
        {accounts.map((a) => (
          <label className="it pick" key={a.id}>
            <input type="checkbox" name="conta" value={a.id} defaultChecked />
            <span className="what">{a.name}<small>{a.detail}</small></span>
            <span className="amt">{fmt(a.balance)}</span>
          </label>
        ))}
      </div>
      <button className="btn lime" disabled={pending} style={{ marginTop: 12 }}>{pending ? "Buscando transações…" : "Trazer as marcadas"}</button>
      <Result state={state} />
    </form>
  );
}
