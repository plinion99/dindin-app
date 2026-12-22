// Conta dos cenários. Só matemática, sem banco e sem IA: o consultor manda os eventos e recebe os números.
import { addMonths, daysInMonth, monthOf } from "./money";

export type Flow = { name: string; date: string; cents: number };            // + entra, − sai
export type Event = { label: string; month: string; day?: number; cents: number; repeat: number; debtId?: number };
export type Scenario = { name: string; events: Event[]; dailyVar?: number };
export type PlanDebt = { id: number; name: string; balance: number; ratePct: number | null };
export type PlanBase = { today: string; balance: number; dailyVar: number; months: string[]; flows: Flow[]; debts: PlanDebt[] };
export type MonthPoint = { month: string; end: number; low: number; debt: number };
export type ScenarioResult = {
  name: string; months: MonthPoint[]; lowest: { cents: number; date: string };
  debts: { name: string; left: number; clearedIn: string | null; ratePct: number | null }[];
  debtLeft: number; interest: number;
};

const iso = (ym: string, d: number) => `${ym}-${String(Math.min(Math.max(d, 1), daysInMonth(ym))).padStart(2, "0")}`;

export const monthRange = (today: string, n: number) => Array.from({ length: n }, (_, i) => addMonths(monthOf(today), i));

export function simulate(base: PlanBase, sc: Scenario): ScenarioResult {
  const { today, months } = base;
  const daily = sc.dailyVar ?? base.dailyVar;
  const byDay = new Map<string, number>();
  const put = (date: string, cents: number) => {
    // O que já venceu e segue em aberto cai no próximo dia.
    const d = date <= today ? nextDay(today) : date;
    byDay.set(d, (byDay.get(d) ?? 0) + cents);
  };
  for (const f of base.flows) put(f.date, f.cents);

  const debts = base.debts.map((d) => ({ ...d, left: d.balance, clearedIn: null as string | null }));
  const payments: { month: string; debtId: number; cents: number }[] = [];
  for (const e of sc.events) {
    for (let i = 0; i < e.repeat; i++) {
      const ym = addMonths(e.month, i);
      if (!months.includes(ym)) continue;
      // Sem dia informado, o pior caso: sai no começo do mês e entra só no fim.
      put(iso(ym, e.day ?? (e.cents > 0 ? 31 : 1)), e.cents);
      if (e.debtId && e.cents < 0) payments.push({ month: ym, debtId: e.debtId, cents: -e.cents });
    }
  }

  let bal = base.balance;
  let lowest = { cents: bal, date: today };
  let interest = 0;
  const points: MonthPoint[] = [];
  for (const ym of months) {
    const last = daysInMonth(ym);
    const first = ym === monthOf(today) ? Number(today.slice(8, 10)) + 1 : 1;
    let low = bal;
    for (let d = first; d <= last; d++) {
      const date = iso(ym, d);
      bal += (byDay.get(date) ?? 0) - daily;
      if (bal < low) low = bal;
      if (bal < lowest.cents) lowest = { cents: bal, date };
    }
    for (const d of debts) {
      if (d.left <= 0) continue;
      for (const p of payments) if (p.debtId === d.id && p.month === ym) d.left -= p.cents;
      if (d.left <= 0) {
        d.left = 0;
        d.clearedIn = ym;
        continue;
      }
      const grow = d.left * ((d.ratePct ?? 0) / 100) * ((last - first + 1) / last);
      d.left += grow;
      interest += grow;
    }
    points.push({ month: ym, end: Math.round(bal), low: Math.round(low), debt: Math.round(debts.reduce((s, d) => s + d.left, 0)) });
  }
  return {
    name: sc.name, months: points, lowest: { cents: Math.round(lowest.cents), date: lowest.date },
    debts: debts.map((d) => ({ name: d.name, left: Math.round(d.left), clearedIn: d.clearedIn, ratePct: d.ratePct })),
    debtLeft: Math.round(debts.reduce((s, d) => s + d.left, 0)), interest: Math.round(interest),
  };
}

function nextDay(d: string) {
  const x = new Date(d + "T12:00:00Z");
  x.setUTCDate(x.getUTCDate() + 1);
  return x.toISOString().slice(0, 10);
}
