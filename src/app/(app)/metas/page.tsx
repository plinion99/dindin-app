import { Icon } from "@/components/Icons";
import { EditTag } from "@/components/TagForms";
import { getGoals, getTags } from "@/lib/data";
import { fmt0 } from "@/lib/money";
import { addGoal, addTag, addToGoal, deleteGoal } from "@/app/actions";

function Ring({ p }: { p: number }) {
  const r = 50, c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 120 120" aria-hidden="true">
      <circle cx="60" cy="60" r={r} fill="none" stroke="var(--s3)" strokeWidth="12" />
      <circle cx="60" cy="60" r={r} fill="none" stroke="var(--chart)" strokeWidth="12" strokeLinecap="round" strokeDasharray={`${(c * p) / 100} ${c}`} transform="rotate(-90 60 60)" />
    </svg>
  );
}

function eta(left: number, monthly: number | null) {
  if (left <= 0) return "meta batida";
  if (!monthly) return null;
  const n = Math.ceil(left / monthly);
  const d = new Date();
  d.setMonth(d.getMonth() + n);
  return `chega lá em ${new Intl.DateTimeFormat("pt-BR", { month: "short", year: "numeric" }).format(d).replace(".", "")}`;
}

export default async function Metas() {
  const [goals, tags] = await Promise.all([getGoals(), getTags()]);
  return (
    <section>
      <h1>Metas e tags</h1>
      <p className="sub">A meta junta o dinheiro. A tag de mesmo nome mostra quanto já saiu para ela.</p>
      <div className="grid g2">
        {goals.map((g) => {
          const p = Math.min(100, Math.round((g.saved_cents / g.target_cents) * 100));
          return (
            <div className="card" key={g.id}>
              <div className="ring">
                <Ring p={p} />
                <div>
                  <p className="pct">{p}%</p>
                  <h3>{g.name}</h3>
                  <p className="lbl" style={{ fontSize: 14 }}>{[g.note, g.tag ? `#${g.tag}: ${fmt0(g.tag_spent_cents)} gastos` : null].filter(Boolean).join(" · ")}</p>
                </div>
              </div>
              <div className="it" style={{ marginTop: 14 }}>
                <div className="what"><b>{fmt0(g.saved_cents)}</b> de {fmt0(g.target_cents)}
                  <small>{[g.monthly_cents ? `${fmt0(g.monthly_cents)} por mês` : null, eta(g.target_cents - g.saved_cents, g.monthly_cents)].filter(Boolean).join(" · ")}</small></div>
              </div>
              <div className="inline">
                <form action={addToGoal} className="inline" style={{ flex: 1 }}>
                  <input type="hidden" name="id" value={g.id} />
                  <input name="valor" inputMode="decimal" placeholder="valor (use - para tirar)" aria-label={`Valor para ${g.name}`} style={{ flex: 1 }} />
                  <button className="btn lime sm">Guardar</button>
                </form>
                <form action={deleteGoal}><input type="hidden" name="id" value={g.id} />
                  <button className="btn ghost sm" aria-label={`Apagar meta ${g.name}`}><Icon n="trash" size={16} /></button></form>
              </div>
            </div>
          );
        })}
        <div className="card">
          <h3>Nova meta</h3>
          <form action={addGoal} className="form" style={{ marginTop: 12 }}>
            <label className="f">Nome<input name="nome" required placeholder="Viagem de férias" /></label>
            <label className="f">Quanto quer juntar<input name="alvo" inputMode="decimal" required /></label>
            <label className="f">Já tem guardado<input name="guardado" inputMode="decimal" placeholder="0" /></label>
            <label className="f">Quanto por mês<input name="mensal" inputMode="decimal" /></label>
            <label className="f wide">Observação<input name="obs" /></label>
            <label className="chk wide"><input type="checkbox" name="criar_tag" defaultChecked />criar tag com o mesmo nome para os gastos</label>
            <div><button className="btn pri">Criar meta</button></div>
          </form>
        </div>
      </div>
      <div className="card sec">
        <div className="ttl"><h3>Tags de projeto</h3></div>
        <div className="list tags">
          {!tags.length && <p className="empty">Nenhuma tag ainda.</p>}
          {tags.map((t) => (
            <div className="it" key={`${t.id}|${t.name}`}>
              <span className="ic">#</span>
              <div className="what" style={{ flexBasis: 90 }}>{t.name}<small>{t.count} {t.count === 1 ? "transação" : "transações"}</small></div>
              <span className="amt">{fmt0(t.spent_cents)}</span>
              <EditTag id={t.id} name={t.name} count={t.count} />
            </div>
          ))}
        </div>
        <form action={addTag} className="inline" style={{ marginTop: 12 }}>
          <input name="nome" placeholder="Reforma sala, Natal 2026…" aria-label="Nome da tag" style={{ flex: 1 }} required />
          <button className="btn sm">Criar tag</button>
        </form>
      </div>
    </section>
  );
}
