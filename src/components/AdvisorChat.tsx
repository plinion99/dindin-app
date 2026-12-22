"use client";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useRef, useState, useTransition } from "react";
import { answerProposal } from "@/app/actions";
import type { Item, StreamEvent } from "@/lib/advisor";
import type { ProposalCard, ScenarioCard, SpendCard } from "@/lib/advisor-tools";
import { Scenarios, SpendCharts } from "./AdvisorCharts";
import { Icon } from "./Icons";

const IDEAS = [
  "Olhe minhas contas e me diga o que merece atenção",
  "Qual dívida eu devo resolver primeiro?",
  "Vou receber um bônus. Quais são as melhores opções para ele?",
  "Como ficam meus próximos 6 meses se nada mudar?",
];

type Row = Item | { kind: "error"; text: string };
const isProposal = (r: Row): r is ProposalCard => r.kind === "proposta";

export function AdvisorChat({ conversation, initial }: { conversation: number | null; initial: Item[] }) {
  const router = useRouter();
  const [rows, setRows] = useState<Row[]>(initial);
  const [text, setText] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const id = useRef(conversation);
  const end = useRef<HTMLDivElement>(null);
  const busy = status !== null;

  const count = rows.length;
  useEffect(() => {
    if (count) end.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [count, busy]);

  async function send(message: string) {
    const msg = message.trim();
    if (!msg || busy) return;
    setText("");
    setRows((l) => [...l, { kind: "user", text: msg }]);
    setStatus("Pensando");
    let finished = false;
    let failed = false;
    const fail = (v: string) => {
      failed = true;
      setRows((l) => [...l, { kind: "error", text: v }]);
    };
    const on = (e: StreamEvent) => {
      if (e.t === "start") id.current = e.conversation;
      else if (e.t === "status") setStatus(e.v);
      else if (e.t === "card") setRows((l) => [...l, e.card]);
      else if (e.t === "error") fail(e.v);
      else if (e.t === "done") finished = true;
      else if (e.t === "text") {
        setStatus("");
        setRows((l) => {
          const last = l[l.length - 1];
          return last?.kind === "text" ? [...l.slice(0, -1), { kind: "text", text: last.text + e.v }] : [...l, { kind: "text", text: e.v }];
        });
      }
    };
    try {
      const res = await fetch("/api/consultor", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ conversation: id.current, text: msg }),
      });
      if (res.redirected || res.status === 401) fail("Sua sessão expirou. Entre de novo para continuar.");
      else if (!res.ok || !res.body) fail("O consultor não respondeu. Tente de novo.");
      else {
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
        let buf = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += value;
          const lines = buf.split("\n");
          buf = lines.pop()!;
          for (const l of lines) if (l) on(JSON.parse(l) as StreamEvent);
        }
        if (!finished) fail("A conexão caiu. Reabra esta conversa em instantes: a resposta continua sendo escrita.");
      }
    } catch {
      fail("A conexão caiu. Reabra esta conversa em instantes: se a resposta terminou, ela estará aqui.");
    }
    setStatus(null);
    // Com erro na tela, não recarrega: a mensagem sumiria.
    if (failed) return;
    // Numa conversa nova, o endereço passa a apontar para ela (recarregar volta para cá).
    if (id.current && id.current !== conversation) window.history.replaceState(null, "", `/consultor?c=${id.current}`);
    router.refresh();
  }

  return (
    <div className="ask adv">
      <div className="ask-log" aria-live="polite" aria-busy={busy}>
        {rows.map((r, i) => {
          if (r.kind === "user") return <p className="ask-q" key={i}>{r.text}</p>;
          if (r.kind === "text") return <div className="adv-t" key={i}><Rich text={r.text} /></div>;
          if (r.kind === "error") return <p className="msg err" role="alert" key={i}>{r.text}</p>;
          if (isProposal(r)) return <Proposal card={r} key={`p${r.id}`} />;
          if (r.kind === "gastos") return <SpendCharts card={r as SpendCard} key={i} />;
          return <Scenarios card={r as ScenarioCard} key={i} />;
        })}
        {status && <p className="adv-s lbl">{status}…</p>}
        <div ref={end} className="ask-end" />
      </div>

      {!rows.length && (
        <div className="ask-ideas">
          {IDEAS.map((i) => <button type="button" key={i} onClick={() => send(i)}><Icon n="spark" size={18} />{i}</button>)}
        </div>
      )}

      <form className="ask-form" onSubmit={(e) => { e.preventDefault(); send(text); }}>
        <textarea
          value={text} rows={1} onChange={(e) => setText(e.target.value)} placeholder="Escreva aqui…" aria-label="Mensagem para o consultor" maxLength={4000}
          onKeyDown={(e) => {
            // No computador, Enter envia; no celular, pula linha e o botão envia.
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia("(pointer: fine)").matches) { e.preventDefault(); send(text); }
          }}
        />
        <button className="btn pri" disabled={busy || !text.trim()}>Enviar</button>
      </form>
    </div>
  );
}

function Proposal({ card }: { card: ProposalCard }) {
  const [status, setStatus] = useState(card.status);
  const [error, setError] = useState(false);
  const [pending, start] = useTransition();
  const decide = (accept: boolean) => start(async () => {
    setError(false);
    try {
      await answerProposal(card.id, accept);
      setStatus(accept ? "ok" : "recusada");
    } catch {
      setError(true);
    }
  });
  return (
    <div className="card prop">
      <b>{card.title}</b>
      {card.lines.map((l, i) => <p key={i}>{l.replace(/\*\*/g, "")}</p>)}
      {status === "pendente" ? (
        <div className="inline">
          <button className="btn pri sm" disabled={pending} onClick={() => decide(true)}>Confirmar</button>
          <button className="btn ghost sm" disabled={pending} onClick={() => decide(false)}>Agora não</button>
        </div>
      ) : <span className={`chip ${status === "ok" ? "pos" : ""}`}>{status === "ok" ? "Salvo no Din Din ✓" : "Não salvo"}</span>}
      {error && <p className="neg" role="alert">Não consegui salvar. Tente de novo.</p>}
    </div>
  );
}

// Só o que o consultor usa: parágrafos, listas e **negrito**. Nada vira HTML.
function Rich({ text }: { text: string }) {
  const inline = (s: string) => s.split(/(\*\*[^*]+\*\*)/).map((p, i) => (p.startsWith("**") && p.endsWith("**") && p.length > 4 ? <b key={i}>{p.slice(2, -2)}</b> : <Fragment key={i}>{p}</Fragment>));
  const blocks: { type: "p" | "ul" | "ol"; lines: string[] }[] = [];
  let open = false;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line) { open = false; continue; }
    const li = /^(?:([-•*])|\d+[.)])\s+(.*)$/.exec(line);
    const type = li ? (li[1] ? "ul" : "ol") : "p";
    const body = li ? li[2] : line.replace(/^#+\s*/, "");
    const last = blocks[blocks.length - 1];
    if (last && last.type === type && (open || type !== "p")) last.lines.push(body);
    else blocks.push({ type, lines: [body] });
    open = true;
  }
  return blocks.map((b, i) => {
    if (b.type === "p") return <p key={i}>{inline(b.lines.join(" "))}</p>;
    const items = b.lines.map((l, k) => <li key={k}>{inline(l)}</li>);
    return b.type === "ul" ? <ul key={i}>{items}</ul> : <ol key={i}>{items}</ol>;
  });
}
