"use client";
import { useActionState, useState } from "react";
import { createClaudeKey } from "@/app/actions";

function Copy({ label, value }: { label: string; value: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="copy">
      <label className="f wide">{label}<input readOnly value={value} onFocus={(e) => e.target.select()} spellCheck={false} /></label>
      <button type="button" className="btn sm" onClick={() => navigator.clipboard.writeText(value).then(() => setDone(true), () => setDone(false))}>{done ? "Copiado" : "Copiar"}</button>
    </div>
  );
}

// A chave só existe nesta tela: ao sair dela, é preciso criar outra.
export function ClaudeKeyForm({ url, exists }: { url: string; exists: boolean }) {
  const [state, action, pending] = useActionState<{ key: string } | null, FormData>(createClaudeKey, null);
  return (
    <>
      <Copy label="Endereço" value={url} />
      {state ? (
        <>
          <Copy label="Chave" value={state.key} />
          <p className="tip">A chave só aparece agora. Cole no Claude antes de sair desta tela. Não mande para ninguém: quem tiver a chave vê os seus dados.</p>
        </>
      ) : (
        <form action={action}>
          <button className={exists ? "btn" : "btn pri"} disabled={pending}>{pending ? "Criando…" : exists ? "Criar outra chave" : "Criar a chave"}</button>
          {exists && <p className="hint">A chave de agora para de funcionar na hora.</p>}
        </form>
      )}
    </>
  );
}
