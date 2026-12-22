import Link from "next/link";
import { getAccounts, getInvestments, type InvestmentRow } from "@/lib/data";
import { dayMonth, fmt, fmt0 } from "@/lib/money";

const TYPES: Record<string, string> = {
  FIXED_INCOME: "Renda fixa", MUTUAL_FUND: "Fundos", EQUITY: "Ações e FIIs", ETF: "ETFs", SECURITY: "Previdência", COE: "COE", OTHER: "Outros",
};
const SUBTYPES: Record<string, string> = {
  CDB: "CDB", LCI: "LCI", LCA: "LCA", LC: "LC", CRI: "CRI", CRA: "CRA", TREASURY: "Tesouro Direto", DEBENTURES: "Debênture", LIG: "LIG", LF: "LF",
  RETIREMENT: "Previdência", PGBL: "PGBL", VGBL: "VGBL",
  INVESTMENT_FUND: "Fundo", STOCK_FUND: "Fundo de ações", MULTIMARKET_FUND: "Multimercado", EXCHANGE_FUND: "Fundo cambial", FIXED_INCOME_FUND: "Fundo de renda fixa",
  FIP_FUND: "FIP", OFFSHORE_FUND: "Fundo no exterior", ETF_FUND: "ETF",
  STOCK: "Ação", BDR: "BDR", REAL_ESTATE_FUND: "FII", DERIVATIVES: "Derivativo", OPTION: "Opção", ETF: "ETF", STRUCTURED_NOTE: "COE",
};
const num = (n: number) => n.toLocaleString("pt-BR", { maximumFractionDigits: 2 });

// "100% do CDI", "IPCA + 6,2% ao ano", "12,5% ao ano"
function rateText(i: InvestmentRow) {
  if (i.rate_type && i.rate != null && i.fixed_annual_rate) return `${num(i.rate)}% do ${i.rate_type} + ${num(i.fixed_annual_rate)}% ao ano`;
  if (i.rate_type && i.fixed_annual_rate) return `${i.rate_type} + ${num(i.fixed_annual_rate)}% ao ano`;
  if (i.rate_type && i.rate != null) return `${num(i.rate)}% do ${i.rate_type}`;
  if (i.fixed_annual_rate) return `${num(i.fixed_annual_rate)}% ao ano`;
  return null;
}
const due = (d: string | null) => (d ? `vence ${dayMonth(d)}/${d.slice(0, 4)}` : null);

export default async function Investimentos() {
  const [list, accounts] = await Promise.all([getInvestments(), getAccounts()]);
  const total = list.reduce((s, i) => s + i.balance_cents, 0);
  const cash = accounts.filter((a) => a.kind === "corrente").reduce((s, a) => s + a.balance_cents, 0);
  const withdrawable = list.reduce((s, i) => s + (i.withdrawable_cents ?? i.balance_cents), 0);
  const withOrig = list.filter((i) => i.original_cents != null);
  const applied = withOrig.reduce((s, i) => s + i.original_cents!, 0);
  const gain = withOrig.reduce((s, i) => s + i.balance_cents, 0) - applied;
  const byType = Object.entries(
    list.reduce<Record<string, number>>((m, i) => ((m[i.type ?? "OTHER"] = (m[i.type ?? "OTHER"] ?? 0) + i.balance_cents), m), {}),
  ).sort((a, b) => b[1] - a[1]);
  const updated = list.reduce<string | null>((m, i) => (!m || i.updated_at > m ? i.updated_at : m), null);

  return (
    <section>
      <p className="lbl">Investido</p>
      <div className="bal">
        <p className="money">{fmt0(total)}</p>
        <span className="chip">fora do saldo das contas</span>
      </div>
      <div className="grid g4">
        <div className="card kpi"><p className="lbl">Dá para resgatar agora</p><p className="v">{fmt0(withdrawable)}</p></div>
        <div className="card kpi"><p className="lbl">Contas + investimentos</p><p className="v">{fmt0(cash + total)}</p><span className="chip">em conta {fmt0(cash)}</span></div>
        {withOrig.length > 0 ? (
          <div className="card kpi"><p className="lbl">Rendeu até hoje</p><p className="v">{fmt0(gain)}</p><span className={`chip ${gain < 0 ? "neg" : "pos"}`}>sobre {fmt0(applied)} aplicados</span></div>
        ) : (
          <div className="card kpi"><p className="lbl">Aplicações</p><p className="v">{list.length}</p></div>
        )}
      </div>

      {!list.length ? (
        <div className="card sec">
          <p className="empty">
            Nenhum investimento por aqui ainda. Eles vêm da mesma conexão do Meu Pluggy que traz as contas: toque em{" "}
            <Link href="/ajustes/bancos">Ajustes › Bancos conectados › Buscar agora</Link> e as caixinhas e aplicações aparecem nesta tela.
          </p>
        </div>
      ) : (
        <div className="grid g2 sec">
          <div className="card">
            <h3>Aplicações</h3>
            <div className="list">
              {list.map((i) => (
                <div className="it" key={i.id}>
                  <div className="what">
                    {i.name}
                    <small>{[SUBTYPES[i.subtype ?? ""] ?? TYPES[i.type ?? ""], i.issuer, rateText(i), due(i.due_date)].filter(Boolean).join(" · ")}</small>
                    {i.withdrawable_cents != null && i.withdrawable_cents < i.balance_cents && (
                      <small>resgatável agora: {fmt(i.withdrawable_cents)}</small>
                    )}
                  </div>
                  <span className="amt">{fmt(i.balance_cents)}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="card">
            <h3>Onde está o dinheiro</h3>
            {byType.map(([t, v]) => {
              const p = total ? (v / total) * 100 : 0;
              return (
                <div className="bar" key={t}>
                  <span>{TYPES[t] ?? t}</span>
                  <span className="track"><i style={{ width: `${p}%` }} /></span>
                  <span className="num">{Math.round(p)}%</span>
                </div>
              );
            })}
            <p className="empty" style={{ marginTop: 16 }}>
              Valores líquidos, já sem IR e IOF. O Open Finance não informa o rendimento mês a mês, só a taxa contratada.
              {updated && <> Atualizado em {dayMonth(updated.slice(0, 10))}.</>}
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
