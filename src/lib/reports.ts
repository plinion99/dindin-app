import "server-only";
import { q } from "./db";
import { addMonths, daysInMonth } from "./money";
import { NOT_TRANSFER, WHO } from "./txsql";

// Tudo aqui ignora transferências entre contas próprias.
// "Palpite" = transação ainda não revisada, com categoria provisória.
// Até 3 meses antes de ym que estejam completos no histórico (depois do primeiro mês com dados).
export async function baseMonths(ym: string) {
  const [r] = await q<{ first: string | null }>("select to_char(min(date), 'YYYY-MM') first from transactions");
  if (!r?.first) return [];
  return [addMonths(ym, -3), addMonths(ym, -2), addMonths(ym, -1)].filter((m) => m > r.first!);
}

export async function monthFlow(from: string, months: number) {
  const rows = await q<{ ym: string; inc: number; out: number }>(
    `select to_char(t.date, 'YYYY-MM') ym,
       coalesce(sum(t.amount_cents) filter (where t.amount_cents > 0), 0)::int inc,
       coalesce(-sum(t.amount_cents) filter (where t.amount_cents < 0), 0)::int out
     from transactions t left join categories c on c.id = t.category_id
     where ${NOT_TRANSFER} and to_char(t.date, 'YYYY-MM') >= $1 group by 1`,
    [from],
  );
  return Array.from({ length: months }, (_, i) => {
    const ym = addMonths(from, i);
    const r = rows.find((x) => x.ym === ym);
    return { ym, inc: r?.inc ?? 0, out: r?.out ?? 0 };
  });
}

export type CatSpend = { id: number | null; name: string; total: number; guess: number; count: number; avg3: number };
export async function spendByCategory(ym: string): Promise<CatSpend[]> {
  const rows = await q<{ id: number | null; name: string | null; total: number; guess: number; count: number }>(
    `select c.id, c.name, -sum(t.amount_cents)::int total,
       coalesce(-sum(t.amount_cents) filter (where t.status = 'review' and t.category_id is not null), 0)::int guess, count(*)::int count
     from transactions t left join categories c on c.id = t.category_id
     where t.amount_cents < 0 and ${NOT_TRANSFER} and to_char(t.date, 'YYYY-MM') = $1
     group by 1, 2 order by 3 desc`,
    [ym],
  );
  // Média só com meses completos: o primeiro mês do histórico costuma vir pela metade.
  const base = await baseMonths(ym);
  const prev = base.length
    ? await q<{ id: number | null; total: number }>(
        `select c.id, (-sum(t.amount_cents) / $3::numeric)::int total
         from transactions t left join categories c on c.id = t.category_id
         where t.amount_cents < 0 and ${NOT_TRANSFER} and to_char(t.date, 'YYYY-MM') between $1 and $2
         group by 1`,
        [base[0], base[base.length - 1], base.length],
      )
    : [];
  return rows.map((r) => ({
    ...r,
    name: r.name ?? "Sem categoria",
    avg3: prev.find((p) => p.id === r.id)?.total ?? 0,
  }));
}

// Gasto acumulado dia a dia: este mês e o anterior, para comparar o ritmo.
export async function cumulative(ym: string) {
  const prev = addMonths(ym, -1);
  const rows = await q<{ ym: string; d: number; v: number }>(
    `select to_char(t.date, 'YYYY-MM') ym, extract(day from t.date)::int d, -sum(t.amount_cents)::int v
     from transactions t left join categories c on c.id = t.category_id
     where t.amount_cents < 0 and ${NOT_TRANSFER} and to_char(t.date, 'YYYY-MM') in ($1, $2) group by 1, 2`,
    [ym, prev],
  );
  const run = (m: string) => {
    let s = 0;
    return Array.from({ length: daysInMonth(m) }, (_, i) => (s += rows.find((r) => r.ym === m && r.d === i + 1)?.v ?? 0));
  };
  return { cur: run(ym), prev: run(prev) };
}

export async function topMerchants(ym: string, limit = 8) {
  return q<{ who: string; total: number; count: number }>(
    `select ${WHO} who, -sum(t.amount_cents)::int total, count(*)::int count
     from transactions t left join categories c on c.id = t.category_id
     where t.amount_cents < 0 and ${NOT_TRANSFER} and to_char(t.date, 'YYYY-MM') = $1
     group by 1 order by 2 desc limit $2`,
    [ym, limit],
  );
}

export async function biggest(ym: string, limit = 5) {
  return q<{ id: number; date: string; who: string; total: number; category: string | null; status: string }>(
    `select t.id, t.date::text, ${WHO} who, -t.amount_cents total, c.name category, t.status
     from transactions t left join categories c on c.id = t.category_id
     where t.amount_cents < 0 and ${NOT_TRANSFER} and to_char(t.date, 'YYYY-MM') = $1
     order by t.amount_cents limit $2`,
    [ym, limit],
  );
}

// Média de gasto por dia da semana nos últimos 90 dias (0 = domingo).
export async function byWeekday() {
  const rows = await q<{ dow: number; total: number; days: number }>(
    `with d as (select generate_series(current_date - 89, current_date, '1 day')::date dia),
     g as (select t.date, -sum(t.amount_cents) v from transactions t left join categories c on c.id = t.category_id
           where t.amount_cents < 0 and ${NOT_TRANSFER} and t.date > current_date - 90 group by 1)
     select extract(dow from d.dia)::int dow, coalesce(sum(g.v), 0)::int total, count(*)::int days
     from d left join g on g.date = d.dia group by 1 order by 1`,
  );
  return rows.map((r) => ({ dow: r.dow, avg: Math.round(r.total / Math.max(1, r.days)) }));
}

// Cobranças que se repetem: mesmo destino em pelo menos 3 dos últimos 4 meses, valor parecido.
export async function repeating() {
  return q<{ who: string; months: number; avg: number; last: string }>(
    `with x as (
       select ${WHO} who, to_char(t.date, 'YYYY-MM') ym, -sum(t.amount_cents) v, max(t.date) last
       from transactions t left join categories c on c.id = t.category_id
       where t.amount_cents < 0 and ${NOT_TRANSFER} and t.date >= date_trunc('month', current_date) - interval '3 months'
       group by 1, 2)
     select who, count(*)::int months, avg(v)::int avg, max(last)::text last from x
     group by who having count(*) >= 3 and stddev_pop(v) <= avg(v) * 0.2
     order by avg(v) desc limit 10`,
  );
}

// Entradas e saídas por titular (PJ / PF) no mês, mais o que a PJ mandou para a PF.
export async function byHolder(ym: string) {
  const rows = await q<{ holder: string; inc: number; out: number; moved_out: number }>(
    `select a.holder,
       coalesce(sum(t.amount_cents) filter (where t.amount_cents > 0 and ${NOT_TRANSFER}), 0)::int inc,
       coalesce(-sum(t.amount_cents) filter (where t.amount_cents < 0 and ${NOT_TRANSFER}), 0)::int out,
       coalesce(-sum(t.amount_cents) filter (where t.amount_cents < 0 and c.kind = 'transfer'), 0)::int moved_out
     from transactions t join accounts a on a.id = t.account_id left join categories c on c.id = t.category_id
     where to_char(t.date, 'YYYY-MM') = $1 group by 1 order by 1 desc`,
    [ym],
  );
  return rows;
}

export async function fixedShare(ym: string) {
  const [r] = await q<{ fixed: number; total: number }>(
    `select coalesce(-sum(t.amount_cents) filter (where exists (select 1 from dues d where d.transaction_id = t.id)), 0)::int fixed,
       coalesce(-sum(t.amount_cents), 0)::int total
     from transactions t left join categories c on c.id = t.category_id
     where t.amount_cents < 0 and ${NOT_TRANSFER} and to_char(t.date, 'YYYY-MM') = $1`,
    [ym],
  );
  return r ?? { fixed: 0, total: 0 };
}

export async function firstDate() {
  const [r] = await q<{ d: string | null }>("select min(date)::text d from transactions");
  return r?.d ?? null;
}

// Gasto por categoria em cada mês, do mais antigo ao mais novo.
export type CatMonths = { id: number | null; name: string; byMonth: number[]; total: number };
export async function categoryByMonth(months: string[]): Promise<CatMonths[]> {
  const rows = await q<{ id: number | null; name: string | null; ym: string; v: number }>(
    `select c.id, c.name, to_char(t.date, 'YYYY-MM') ym, -sum(t.amount_cents)::int v
     from transactions t left join categories c on c.id = t.category_id
     where t.amount_cents < 0 and ${NOT_TRANSFER} and to_char(t.date, 'YYYY-MM') = any($1::text[]) group by 1, 2, 3`,
    [months],
  );
  const out = new Map<number | null, CatMonths>();
  for (const r of rows) {
    const c = out.get(r.id) ?? { id: r.id, name: r.name ?? "Sem categoria", byMonth: months.map(() => 0), total: 0 };
    c.byMonth[months.indexOf(r.ym)] = r.v;
    c.total += r.v;
    out.set(r.id, c);
  }
  return [...out.values()].sort((x, y) => y.total - x.total);
}

// Gasto por categoria do mês contra outro mês (ou a média de vários), sempre do dia 1 até o mesmo dia.
export type CatDiff = { id: number | null; name: string; cur: number; ref: number };
export async function compareCategories(ym: string, refs: string[], untilDay: number): Promise<CatDiff[]> {
  if (!refs.length) return [];
  const rows = await q<{ id: number | null; name: string | null; cur: number; ref: number }>(
    `select c.id, c.name,
       coalesce(-sum(t.amount_cents) filter (where to_char(t.date, 'YYYY-MM') = $1), 0)::int cur,
       (coalesce(-sum(t.amount_cents) filter (where to_char(t.date, 'YYYY-MM') = any($2::text[])), 0) / $3::numeric)::int ref
     from transactions t left join categories c on c.id = t.category_id
     where t.amount_cents < 0 and ${NOT_TRANSFER} and extract(day from t.date) <= $4
       and (to_char(t.date, 'YYYY-MM') = $1 or to_char(t.date, 'YYYY-MM') = any($2::text[]))
     group by 1, 2`,
    [ym, refs, refs.length, untilDay],
  );
  return rows
    .map((r) => ({ ...r, name: r.name ?? "Sem categoria" }))
    .sort((x, y) => Math.abs(y.cur - y.ref) - Math.abs(x.cur - x.ref));
}
