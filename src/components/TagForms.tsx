"use client";
import { useActionState, useRef, useState } from "react";
import { deleteTag, renameTag, type TagResult } from "@/app/actions";

// Editar ou apagar dentro da própria linha.
export function EditTag({ id, name, count }: { id: number; name: string; count: number }) {
  const box = useRef<HTMLDetailsElement>(null);
  const [value, setValue] = useState(name);
  const [state, save, saving] = useActionState<TagResult, FormData>(async (prev, f) => {
    const r = await renameTag(prev, f);
    if (!r && box.current) box.current.open = false;
    return r;
  }, null);
  const [, remove, removing] = useActionState<null, FormData>(async (_, f) => {
    await deleteTag(f);
    return null;
  }, null);
  const uses = count === 0 ? "Nenhuma transação usa essa tag." : count === 1 ? "A transação com essa tag continua no app, só fica sem ela." : `As ${count} transações com essa tag continuam no app, só ficam sem ela.`;
  return (
    <details className="edit" ref={box}>
      <summary className="btn ghost sm" aria-label={`Editar tag ${name}`}>Editar</summary>
      <form action={save} className="inline">
        <input type="hidden" name="id" value={id} />
        <input name="nome" required value={value} onChange={(e) => setValue(e.target.value)} aria-label={`Nome da tag ${name}`} style={{ flex: "1 1 160px", minWidth: 0, width: "auto" }} />
        <button className="btn sm" disabled={saving || removing}>{saving ? "Salvando…" : "Salvar"}</button>
        <button className="btn ghost neg sm" formAction={remove} formNoValidate disabled={saving || removing} aria-label={`Apagar tag ${name}`}
          onClick={(e) => { if (!confirm(`Apagar a tag "${name}"?\n\n${uses}`)) e.preventDefault(); }}>{removing ? "Apagando…" : "Apagar"}</button>
        {state && <p className="msg err" role="alert" style={{ flexBasis: "100%" }}>{state.message}</p>}
      </form>
    </details>
  );
}
