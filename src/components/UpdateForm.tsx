"use client";
import { useActionState, useEffect, useState } from "react";
import { updateNow, type UpdateResult } from "@/app/actions";
import { GithubSteps } from "./Steps";

const WAIT_MS = 12 * 60_000;

// Depois do pedido, a Vercel monta a versão nova. A tela pergunta a cada 10 s até ela responder.
function Waiting({ from }: { from: string }) {
  const [state, setState] = useState<"indo" | "pronto" | "demorou">("indo");
  useEffect(() => {
    const start = Date.now();
    const t = setInterval(async () => {
      try {
        const res = await fetch("/api/versao", { cache: "no-store" });
        const v = res.ok && !res.redirected ? (await res.json()).versao : null;
        if (v && v !== from) { clearInterval(t); setState("pronto"); return; }
      } catch { /* a troca de versão pode derrubar uma pergunta: tenta na próxima */ }
      if (Date.now() - start > WAIT_MS) { clearInterval(t); setState("demorou"); }
    }, 10_000);
    return () => clearInterval(t);
  }, [from]);
  if (state === "pronto") return <div className="inline" role="status"><span className="pos">Pronto, a versão nova está no ar.</span><button className="btn lime sm" onClick={() => location.reload()}>Abrir a versão nova</button></div>;
  if (state === "demorou") return <p className="msg err" role="status">Está demorando mais que o normal. Abra a Vercel e veja, em Deployments, se a última publicação deu erro. O app continua funcionando na versão de antes.</p>;
  return <p className="msg ok" role="status">Atualizando. Costuma levar alguns minutos. Pode usar o app enquanto isso: seus dados ficam no lugar.</p>;
}

export function UpdateForm({ hasKey, repo, version }: { hasKey: boolean; repo: string; version: string }) {
  const [state, action, pending] = useActionState<UpdateResult, FormData>(updateNow, null);
  const [key, setKey] = useState("");
  if (state?.ok) return <Waiting from={version} />;
  const ask = !hasKey || state?.badKey;
  const error = state && !(state.badKey && !key && !hasKey) && <p className="msg err wide" role="status">{state.message}</p>;
  if (!ask) return <form action={action}><button className="btn lime" disabled={pending}>{pending ? "Pedindo ao GitHub…" : "Atualizar agora"}</button>{error}</form>;
  return (
    <details className="add" open={!!state}>
      <summary className="btn lime">Atualizar agora</summary>
      <p className="lbl" style={{ fontSize: 14, margin: "12px 0" }}>Só nesta primeira vez, o app precisa de uma chave para atualizar a sua cópia. Depois disso, é um toque.</p>
      <GithubSteps repo={repo} />
      <form action={action} className="form">
        <label className="f wide">Chave do GitHub<input type="password" name="chave" value={key} onChange={(e) => setKey(e.target.value)} placeholder="github_pat_…" required autoComplete="off" /></label>
        <div><button className="btn pri" disabled={pending}>{pending ? "Pedindo ao GitHub…" : "Guardar e atualizar"}</button></div>
        {error}
      </form>
    </details>
  );
}
