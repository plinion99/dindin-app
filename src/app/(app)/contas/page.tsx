import { AddBill, EditBill } from "@/components/BillForm";
import { DueMatches } from "@/components/DueMatches";
import { dueMatches, getCategories, getDues } from "@/lib/data";
import { fmt, monthLong, monthOf, today } from "@/lib/money";
import { toggleDue } from "@/app/actions";

export default async function Contas() {
  const t = today();
  const ym = monthOf(t);
  const [dues, cats] = await Promise.all([getDues(ym), getCategories()]);
  const matches = await dueMatches();
  const pay = dues.filter((d) => d.direction === "pay");
  const rec = dues.filter((d) => d.direction === "receive");
  const open = (l: typeof dues) => l.filter((d) => !d.done_at && !d.skipped).reduce((s, d) => s + d.amount_cents, 0);
  const fixedOut = pay.filter((d) => d.recurring_id && !d.skipped).reduce((s, d) => s + d.amount_cents, 0);
  const subs = pay.filter((d) => d.is_subscription);
  const subSum = subs.reduce((s, d) => s + d.amount_cents, 0);

  const row = (d: (typeof dues)[number]) => {
    const late = !d.done_at && !d.skipped && d.due_date < t;
    const day = Number(d.due_date.slice(8, 10));
    const isPay = d.direction === "pay";
    return (
      <div className={`it${d.skipped ? " skipped" : ""}`} key={d.id}>
        <span className="ic">{day}</span>
        <div className="what">{d.name}
          <small>{[d.recurring_id ? "todo mês" : "só uma vez", d.category, d.is_subscription ? "assinatura" : null, d.skipped ? "pulada este mês" : null].filter(Boolean).join(" · ")}</small>
        </div>
        <span className={`amt ${isPay ? "" : "pos"}`}>{fmt(d.amount_cents)}{late && <small className="neg">{isPay ? "atrasada" : "atrasado"}</small>}</span>
        <div className="acts">
        {!d.skipped && (
          <form action={toggleDue}>
            <input type="hidden" name="id" value={d.id} />
            <button className={`btn sm ${d.done_at ? "done" : "pri"}`} aria-pressed={!!d.done_at}>
              {d.done_at ? (isPay ? "Paga ✓" : "Recebido ✓") : isPay ? "Marcar paga" : "Recebi"}
            </button>
          </form>
        )}
        <EditBill bill={d} cats={cats} />
        </div>
      </div>
    );
  };

  return (
    <section>
      <div className="ttl" style={{ alignItems: "end" }}>
        <div><h1>A pagar e a receber</h1><p className="sub" style={{ marginBottom: 0 }}>{monthLong(ym).replace(/^./, (c) => c.toUpperCase())}. As fixas entram sozinhas todo mês.</p></div>
        <AddBill cats={cats} today={t} />
      </div>
      <DueMatches list={matches} />
      <div className="grid k4 sec">
        <div className="card kpi"><p className="lbl">Falta pagar</p><p className="v">{fmt(open(pay))}</p></div>
        <div className="card kpi"><p className="lbl">Falta receber</p><p className="v pos">{fmt(open(rec))}</p></div>
        <div className="card kpi"><p className="lbl">Contas fixas por mês</p><p className="v">{fmt(fixedOut)}</p></div>
        <div className="card kpi"><p className="lbl">Assinaturas por ano</p><p className="v">{fmt(subSum * 12)}</p></div>
      </div>
      <div className="grid g2 sec">
        <div className="card">
          <div className="ttl"><h3>A pagar</h3></div>
          <div className="list">{pay.length ? pay.map(row) : <p className="empty">Nada cadastrado. Use “Adicionar” para aluguel, assinaturas, DAS…</p>}</div>
        </div>
        <div className="card" style={{ alignSelf: "start" }}>
          <div className="ttl"><h3>A receber</h3></div>
          <div className="list">{rec.length ? rec.map(row) : <p className="empty">Nada previsto. Cadastre o contrato fixo e os freelas.</p>}</div>
        </div>
      </div>
      <p className="lbl sec" style={{ fontSize: 14 }}>Quando o extrato mostra o pagamento (valor parecido, até 6 dias de diferença), eu marco como paga sozinho. Com mais dias de diferença, eu pergunto antes.</p>
    </section>
  );
}
