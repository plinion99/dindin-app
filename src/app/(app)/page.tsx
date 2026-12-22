import { Suspense } from "react";
import Link from "next/link";
import { UpdateNotice } from "@/components/UpdateNotice";
import { Icon } from "@/components/Icons";
import { DueMatches } from "@/components/DueMatches";
import { FlowChart } from "@/components/FlowChart";
import {
  avgDailyVariable, balanceSeries, budgetUsage, dueMatches, getAccounts, getDebts, getDues, investedTotal, monthTotals, monthlySpending, reviewCount,
} from "@/lib/data";
import { emailWaiting } from "@/lib/recovery";
import { dayMonth, daysInMonth, fmt, fmt0, monthOf, today } from "@/lib/money";

export default async function Inicio() {
  const t = today();
  const ym = monthOf(t);
  const [accounts, dues, totals, budget, review, debts, dailyVar, hist, invested] = await Promise.all([
    getAccounts(), getDues(ym), monthTotals(ym), budgetUsage(ym), reviewCount(), getDebts(), avgDailyVariable(), monthlySpending(2), investedTotal(),
  ]);
  const cash = accounts.filter((a) => a.kind === "corrente");
  const balance = cash.reduce((s, a) => s + a.balance_cents, 0);
  const assets = accounts.reduce((s, a) => s + a.balance_cents, 0) + invested;
  const owed = debts.reduce((s, d) => s + d.balance_cents, 0);
  const open = dues.filter((d) => !d.done_at && !d.skipped);
  const toPay = open.filter((d) => d.direction === "pay");
  const toReceive = open.filter((d) => d.direction === "receive");
  const sum = (l: { amount_cents: number }[]) => l.reduce((s, d) => s + d.amount_cents, 0);
  const matches = await dueMatches();
  const { start, series, todayIdx, todayDay } = await balanceSeries(balance, open, dailyVar);
  const endBal = series[series.length - 1];
  const daysLeft = daysInMonth(ym) - todayDay + 1;
  const perDay = Math.max(0, (balance + sum(toReceive) - sum(toPay)) / daysLeft);
  const prevOut = hist[0].out;
  const change = prevOut ? Math.round(((totals.out - prevOut) / prevOut) * 100) : null;
  const budgets = budget.filter((b) => b.budget_cents).sort((a, b) => b.spent_cents / b.budget_cents! - a.spent_cents / a.budget_cents!).slice(0, 6);

  const alerts: { icon: string; title: string; sub: string; tone?: string; label?: string; href: string }[] = [];
  // No celular o app reabre no Início depois do PIN: daqui a pessoa volta para o código.
  if (await emailWaiting()) alerts.push({ icon: "lock", title: "Digite o código que chegou no e-mail", sub: "Para confirmar o e-mail de recuperação", label: "abrir", href: "/ajustes/seguranca" });
  if (review) alerts.push({ icon: "check", title: `${review} ${review === 1 ? "transação" : "transações"} para revisar`, sub: "Confirme a categoria e eu aprendo", label: "revisar", href: "/transacoes" });
  for (const b of budget) if (b.budget_cents && b.spent_cents >= b.budget_cents * 0.8)
    alerts.push({ icon: "bars", title: `${b.name} em ${Math.round((b.spent_cents / b.budget_cents) * 100)}% do orçamento`, sub: `${fmt0(b.spent_cents)} de ${fmt0(b.budget_cents)}`, tone: "neg", label: "atenção", href: "/relatorios" });
  for (const d of toPay.filter((d) => d.due_date <= addDays(t, 3)).slice(0, 3))
    alerts.push({ icon: "cal", title: `${d.name} ${d.due_date < t ? "atrasada" : d.due_date === t ? "vence hoje" : `vence ${dayMonth(d.due_date)}`}`, sub: fmt(d.amount_cents), tone: d.due_date < t ? "neg" : undefined, label: d.due_date < t ? "atrasada" : undefined, href: "/contas" });
  for (const d of toReceive.slice(0, 2))
    alerts.push({ icon: "in", title: `${d.name}: ${d.due_date < t ? "atrasado" : `cai ${dayMonth(d.due_date)}`}`, sub: `${fmt(d.amount_cents)} a receber`, tone: "pos", label: d.due_date < t ? "cobrar" : "a caminho", href: "/contas" });

  const empty = accounts.every((a) => a.balance_cents === 0) && !dues.length;

  return (
    <section>
      <Suspense fallback={null}><UpdateNotice /></Suspense>
      <p className="lbl">Saldo nas contas</p>
      <div className="bal">
        <p className="money"><small>R$</small> {fmt0(balance).replace(/^R\$\s?/, "")}</p>
        {change != null && <span className={`chip ${change > 0 ? "neg" : "pos"}`}>gasto {change > 0 ? "+" : ""}{change}% vs mês passado</span>}
      </div>
      <div className="acts">
        <Link className="act" href="/importar"><Icon n="plus" />Lançar</Link>
        <Link className="act" href="/transacoes"><Icon n="check" />Revisar</Link>
        <Link className="act" href="/contas"><Icon n="cal" />A pagar</Link>
        <Link className="act" href="/metas"><Icon n="target" />Metas</Link>
      </div>

      <DueMatches list={matches} />

      <Link href="/perguntar" className="asklink sec"><Icon n="chat" />Pergunte: “média de transporte nos últimos 3 meses”</Link>

      {empty && (
        <div className="card sec">
          <h3>Comece por aqui</h3>
          <p className="lbl" style={{ marginTop: 6 }}>Ponha o saldo atual das contas em <Link href="/ajustes/contas">Ajustes</Link>, importe um extrato em <Link href="/importar">Importar</Link> e cadastre suas contas fixas em <Link href="/contas">A pagar e receber</Link>.</p>
        </div>
      )}

      <div className="layout sec">
        <div className="card proj">
          <div className="row">
            <div><p className="lbl">Previsto em {daysInMonth(ym)}/{ym.slice(5)}</p><p className="n">{fmt0(endBal)}</p></div>
            <div><p className="lbl">Pode gastar por dia</p><p className="n">{fmt0(perDay)}</p></div>
          </div>
          <FlowChart start={start} series={series} today={todayIdx} dailyVar={fmt0(dailyVar)}
            incoming={toReceive.map((d) => ({ day: Math.max(todayDay + 1, Number(d.due_date.slice(8, 10))), cents: d.amount_cents }))} />
        </div>
        <div className="grid">
          <div className="grid k2">
            <div className="card kpi"><p className="lbl">Falta pagar</p><p className="v">{fmt0(sum(toPay))}</p><span className="chip">{toPay.length} {toPay.length === 1 ? "conta" : "contas"}</span></div>
            <div className="card kpi"><p className="lbl">A receber</p><p className="v">{fmt0(sum(toReceive))}</p><span className="chip pos">{toReceive.length} {toReceive.length === 1 ? "previsto" : "previstos"}</span></div>
            <div className="card kpi"><p className="lbl">Gasto do mês</p><p className="v">{fmt0(totals.out)}</p><span className="chip">entrou {fmt0(totals.inc)}</span></div>
            <div className="card kpi"><p className="lbl">Patrimônio líquido</p><p className="v">{fmt0(assets - owed)}</p><span className={`chip ${assets - owed < 0 ? "neg" : "pos"}`}>dívidas {fmt0(owed)}</span></div>
          </div>
          <div className="card">
            <div className="ttl"><h3>Orçamento do dia a dia</h3><Link href="/relatorios?v=categorias">Ver tudo</Link></div>
            {!budgets.length && <p className="empty">Sem limites definidos. Dê um teto para mercado, delivery e lazer em <Link href="/ajustes/orcamento">Ajustes</Link>.</p>}
            {budgets.map((b) => {
              const p = Math.min(100, (b.spent_cents / b.budget_cents!) * 100);
              return (
                <div className="bar" key={b.id}>
                  <span>{b.name}</span>
                  <span className="track"><i className={p >= 80 ? "warn" : ""} style={{ width: `${p}%` }} /></span>
                  <span className="num">{Math.round((b.spent_cents / b.budget_cents!) * 100)}%</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="card sec">
        <div className="ttl"><h3>Precisa da sua atenção</h3></div>
        {alerts.length ? (
          <div className="list">
            {alerts.map((a, i) => (
              <Link key={i} href={a.href} className="it" style={{ textDecoration: "none" }}>
                <span className="ic"><Icon n={a.icon} /></span>
                <div className="what">{a.title}<small>{a.sub}</small></div>
                {a.label && <span className={`chip ${a.tone ?? ""}`}>{a.label}</span>}
              </Link>
            ))}
          </div>
        ) : <p className="empty">Nada pendente. Tudo em dia.</p>}
      </div>
    </section>
  );
}

function addDays(iso: string, n: number) {
  const d = new Date(iso + "T12:00:00");
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
}
