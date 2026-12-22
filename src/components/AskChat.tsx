"use client";
import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { askQuestion } from "@/app/actions";
import type { Answer } from "@/lib/ask";
import { Icon } from "./Icons";

type Turn = { q: string; a: Answer | null };

const IDEAS = [
  "Qual minha média de transporte nos últimos 3 meses?",
  "Compare delivery deste mês com o mês passado",
  "Em que mais gastei este mês?",
  "Quanto sobrou em novembro?",
  "Quantas vezes usei Uber em outubro?",
  "Em que mês gastei mais com mercado?",
  "Quanto gasto por dia em comida?",
  "Quais foram os maiores gastos do mês passado?",
];

export function AskChat() {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const [pending, start] = useTransition();
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (turns.length) end.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [turns]);

  function ask(question: string) {
    const qn = question.trim();
    if (!qn || pending) return;
    // A última pergunta entendida serve de contexto para "e em outubro?".
    const prev = [...turns].reverse().find((t) => t.a?.query)?.a?.query ?? null;
    setText("");
    setTurns((l) => [...l, { q: qn, a: null }]);
    start(async () => {
      let a: Answer;
      try {
        a = await askQuestion(qn, prev);
      } catch {
        a = { text: "Não consegui consultar agora. Tente de novo." };
      }
      setTurns((l) => l.map((t, i) => (i === l.length - 1 ? { ...t, a } : t)));
    });
  }

  return (
    <div className="ask">
      <div className="ask-log" aria-live="polite">
        {turns.map((t, i) => (
          <div className="ask-turn" key={i}>
            <p className="ask-q">{t.q}</p>
            <div className="card ask-a">
              {!t.a ? <p className="lbl">Calculando…</p> : (
                <>
                  <p className="ask-t">{t.a.text}</p>
                  {t.a.rows && t.a.rows.length > 0 && (
                    <div className="list">
                      {t.a.rows.map((r, k) => (
                        <div className="it" key={k}>
                          <div className="what">{r.label}{r.sub && <small>{r.sub}</small>}</div>
                          <span className="amt">{r.value}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  {t.a.note && <p className="hint">{t.a.note}</p>}
                  {(t.a.used || t.a.href) && (
                    <div className="ask-f">
                      {t.a.used && <small>Considerei: {t.a.used.join(" · ")}</small>}
                      {t.a.href && <Link href={t.a.href}>{t.a.href.startsWith("/transacoes") ? "Ver transações" : "Abrir"}</Link>}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        ))}
        <div ref={end} className="ask-end" />
      </div>

      <form className="ask-form" onSubmit={(e) => { e.preventDefault(); ask(text); }}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Quanto gastei com…" aria-label="Sua pergunta" autoComplete="off" enterKeyHint="send" maxLength={200} />
        <button className="btn pri" disabled={pending || !text.trim()}>Perguntar</button>
      </form>

      {!turns.length && (
        <div className="ask-ideas">
          {IDEAS.map((i) => <button type="button" key={i} onClick={() => ask(i)}><Icon n="chat" size={18} />{i}</button>)}
        </div>
      )}
    </div>
  );
}
