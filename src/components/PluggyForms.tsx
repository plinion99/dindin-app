"use client";
import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { addPluggyItem, syncNow, type SyncResult } from "@/app/actions";

export function AddItemForm() {
  const [state, action, pending] = useActionState<SyncResult, FormData>(addPluggyItem, null);
  // Guarda o texto: se der erro, não precisa colar de novo.
  const [name, setName] = useState("");
  const [item, setItem] = useState("");
  return (
    <form action={action} className="form">
      <label className="f">Nome do banco<input name="nome" value={name} onChange={(e) => setName(e.target.value)} placeholder="Nubank" required /></label>
      <label className="f wide">itemId (o código que fica abaixo do nome do banco)<input name="item" value={item} onChange={(e) => setItem(e.target.value)} required autoCapitalize="none" placeholder="1a2b3c4d-5e6f-…" autoComplete="off" spellCheck={false} /></label>
      <label className="f">Trazer histórico de
        <select name="meses" defaultValue="3">
          <option value="1">1 mês</option><option value="3">3 meses</option><option value="6">6 meses</option><option value="12">12 meses</option>
        </select>
      </label>
      <div><button className="btn pri" disabled={pending}>{pending ? "Conectando…" : "Conectar"}</button></div>
      {state && <p className={`msg wide ${state.ok ? "ok" : "err"}`} role="status">{state.message}</p>}
    </form>
  );
}

export function SyncButton() {
  const [state, action, pending] = useActionState<SyncResult, FormData>(syncNow, null);
  return (
    <form action={action} className="inline">
      <button className="btn sm" disabled={pending}>{pending ? "Buscando…" : "Buscar agora"}</button>
      {state && <span className={state.ok ? "pos" : "neg"} role="status" style={{ fontSize: 14 }}>{state.message}</span>}
    </form>
  );
}

// Botão que mostra que está trabalhando (a busca no banco leva alguns segundos).
export function PendingButton({ idle, busy, className = "btn pri sm" }: { idle: string; busy: string; className?: string }) {
  const { pending } = useFormStatus();
  return <button className={className} disabled={pending}>{pending ? busy : idle}</button>;
}
