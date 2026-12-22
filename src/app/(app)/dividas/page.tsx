import { Icon } from "@/components/Icons";
import { getAccounts, getDebts, investedTotal } from "@/lib/data";
import { dayMonth, fmt, fmt0 } from "@/lib/money";
import { addDebt, deleteDebt, payInstallment, updateDebtBalance, updateDebtDetails } from "@/app/actions";

const KINDS = [["cartao", "Cartão de crédito"], ["emprestimo", "Empréstimo"], ["condominio", "Condomínio"], ["outro", "Outra"]] as const;
const KindSelect = ({ value }: { value?: string | null }) => (
  <select name="tipo" defaultValue={value ?? ""}><option value="">Sem tipo</option>{KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
);
const pct = (n: number) => String(n).replace(".", ",");

export default async function Dividas() {
  const [accounts, debts, invested] = await Promise.all([getAccounts(), getDebts(), investedTotal()]);
  const assets = accounts.reduce((s, a) => s + a.balance_cents, 0) + invested;
  const owed = debts.reduce((s, d) => s + d.balance_cents, 0);
  const net = assets - owed;
  return (
    <section>
      <p className="lbl">Patrimônio líquido</p>
      <div className="bal">
        <p className={`money ${net < 0 ? "neg" : ""}`}>{fmt0(net)}</p>
        <span className="chip">o que você tem menos o que deve</span>
      </div>
      <div className="grid g4">
        <div className="card kpi"><p className="lbl">O que você tem</p><p className="v">{fmt0(assets)}</p>{invested > 0 && <span className="chip">investido {fmt0(invested)}</span>}</div>
        <div className="card kpi"><p className="lbl">O que você deve</p><p className="v">{fmt0(owed)}</p></div>
        <div className="card kpi"><p className="lbl">Dívidas ativas</p><p className="v">{debts.filter((d) => d.status !== "quitada").length}</p></div>
      </div>
      <div className="grid g2 sec">
        <div className="card">
          <h3>Dívidas</h3>
          <div className="list">
            {!debts.length && <p className="empty">Nenhuma dívida cadastrada.</p>}
            {debts.map((d) => {
              const orig = d.original_cents || d.balance_cents;
              const p = orig ? Math.round(((orig - d.balance_cents) / orig) * 100) : 0;
              return (
                <div className="it" key={d.id}>
                  <div className="what">
                    {d.name} {d.status !== "ativa" && <span className={`chip ${d.status === "quitada" ? "pos" : ""}`}>{d.status}</span>}
                    <small>{[KINDS.find(([v]) => v === d.kind)?.[1], d.rate_pct != null ? `${pct(d.rate_pct)}% ao mês` : null, d.late_since ? `atrasada desde ${dayMonth(d.late_since)}/${d.late_since.slice(0, 4)}` : null, d.note, d.installments_total ? `${d.installments_paid ?? 0} de ${d.installments_total} parcelas${d.installment_cents ? ` de ${fmt(d.installment_cents)}` : ""}` : null].filter(Boolean).join(" · ")}</small>
                    <div className="prog" role="img" aria-label={`${p}% quitado`}><i style={{ width: `${p}%` }} /></div>
                    <small>{p}% quitado</small>
                  </div>
                  <span className="amt">{fmt0(d.balance_cents)}</span>
                  <div className="inline" style={{ flexBasis: "100%" }}>
                    {d.installment_cents && d.status !== "quitada" ? (
                      <form action={payInstallment}><input type="hidden" name="id" value={d.id} /><button className="btn pri sm">Paguei uma parcela</button></form>
                    ) : null}
                    <form action={updateDebtBalance} className="inline">
                      <input type="hidden" name="id" value={d.id} />
                      <input name="saldo" inputMode="decimal" placeholder="novo saldo" aria-label={`Novo saldo de ${d.name}`} style={{ width: 140 }} />
                      <button className="btn sm">Atualizar</button>
                    </form>
                    <details className="edit">
                      <summary className="btn sm">Juros e situação</summary>
                      <form action={updateDebtDetails} className="form">
                        <input type="hidden" name="id" value={d.id} />
                        <label className="f">Tipo<KindSelect value={d.kind} /></label>
                        <label className="f">Juros ao mês (%)<input name="juros" inputMode="decimal" defaultValue={d.rate_pct != null ? pct(d.rate_pct) : ""} placeholder="se souber" /></label>
                        <label className="f">Atrasada desde<input type="date" name="atraso" defaultValue={d.late_since ?? ""} /></label>
                        <label className="f">Situação
                          <select name="status" defaultValue={d.status === "negociando" ? "negociando" : "ativa"}><option value="ativa">Ativa</option><option value="negociando">Em negociação</option></select>
                        </label>
                        <div><button className="btn pri sm">Salvar</button></div>
                      </form>
                    </details>
                    <form action={deleteDebt}><input type="hidden" name="id" value={d.id} />
                      <button className="btn ghost sm" aria-label={`Apagar ${d.name}`}><Icon n="trash" size={16} /></button></form>
                  </div>
                </div>
              );
            })}
          </div>
          <details className="add" open={!debts.length}>
            <summary className="btn lime sm"><Icon n="plus" size={18} />Nova dívida</summary>
            <form action={addDebt} className="form">
              <label className="f">Nome<input name="nome" required placeholder="Cartão, empréstimo, amigo…" /></label>
              <label className="f">Quanto deve hoje<input name="saldo" inputMode="decimal" required /></label>
              <label className="f">Tipo<KindSelect /></label>
              <label className="f">Juros ao mês (%)<input name="juros" inputMode="decimal" placeholder="se souber" /></label>
              <label className="f">Atrasada desde<input type="date" name="atraso" /></label>
              <label className="f">Valor original<input name="original" inputMode="decimal" placeholder="opcional" /></label>
              <label className="f">Parcelas no total<input type="number" name="parcelas" min={1} /></label>
              <label className="f">Parcelas pagas<input type="number" name="pagas" min={0} /></label>
              <label className="f">Valor da parcela<input name="parcela" inputMode="decimal" /></label>
              <label className="f">Situação
                <select name="status"><option value="ativa">Ativa</option><option value="negociando">Em negociação</option></select>
              </label>
              <label className="f wide">Observação<input name="obs" placeholder="Sem juros, combinado para março…" /></label>
              <div><button className="btn pri">Adicionar</button></div>
            </form>
          </details>
        </div>
        <div className="card">
          <h3>O que você tem</h3>
          <div className="list">
            {accounts.map((a) => (
              <div className="it" key={a.id}>
                <div className="what">{a.name}<small>{a.holder} · {a.kind}</small></div>
                <span className="amt">{fmt0(a.balance_cents)}</span>
              </div>
            ))}
          </div>
          <p className="lbl" style={{ marginTop: 12, fontSize: 14 }}>Os saldos vêm das transações. Ajuste o saldo inicial de cada conta em Ajustes.</p>
        </div>
      </div>
    </section>
  );
}
