import { answerMatch } from "@/app/actions";
import type { DueMatch } from "@/lib/data";
import { dayMonth, fmt } from "@/lib/money";

// Caiu o mesmo valor, mas longe da data prevista: pergunta em vez de adivinhar.
export function DueMatches({ list }: { list: DueMatch[] }) {
  if (!list.length) return null;
  return (
    <div className="card match sec">
      {list.map((m) => (
        <form action={answerMatch} key={m.due_id} className="it">
          <input type="hidden" name="due" value={m.due_id} />
          <input type="hidden" name="tx" value={m.tx_id} />
          <div className="what">
            {m.direction === "receive" ? "Entraram" : "Saíram"} {fmt(Math.abs(m.amount_cents))} em {dayMonth(m.tx_date)}. É “{m.name}” de {dayMonth(m.due_date)}?
            <small>{m.who} · se for, sai do que falta {m.direction === "receive" ? "receber" : "pagar"}</small>
          </div>
          <div className="acts">
            <button className="btn pri sm" name="sim" value="1">É esse</button>
            <button className="btn sm">Não é</button>
          </div>
        </form>
      ))}
    </div>
  );
}
