"use client";
import { useActionState } from "react";
import { importStatement, type ImportResult } from "@/app/actions";

export function ImportForm({ accounts }: { accounts: { id: number; name: string }[] }) {
  const [state, action, pending] = useActionState<ImportResult | null, FormData>(importStatement, null);
  return (
    <form action={action} className="form">
      <label className="f">Conta
        <select name="conta" required defaultValue={accounts[0]?.id}>
          {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
      </label>
      <label className="f">Arquivo do extrato (.ofx ou .csv)
        <input type="file" name="arquivo" accept=".ofx,.csv,.txt" required />
      </label>
      <div><button className="btn pri" disabled={pending}>{pending ? "Importando…" : "Importar"}</button></div>
      {state && <p className={`msg wide ${state.ok ? "ok" : "err"}`} role="status">{state.message}</p>}
    </form>
  );
}
