import "server-only";
import { q, one } from "./db";
import { addMonths, daysInMonth, monthOf, today } from "./money";
import { NOT_TRANSFER, WHO, searchWhere } from "./txsql";

export type Category = { id: number; name: string; kind: "in" | "out" | "transfer"; budget_cents: number | null };
export type Account = { id: number; name: string; holder: string; kind: string; opening_cents: number; balance_cents: number };
export type Tx = {
  id: number; date: string; description: string; amount_cents: number; status: string; source: string;
  account_id: number; account: string; category_id: number | null; category: string | null; tag: string | null; tag_id: number | null;
  guess_source: string | null; guess_note: string | null; title: string | null;
};
export type Due = {
  id: number; recurring_id: number | null; name: string; direction: "pay" | "receive"; amount_cents: number;
  due_date: string; category: string | null; category_id: number | null; kind: string | null; done_at: string | null;
  is_subscription: boolean; skipped: boolean; day: number | null;
};
export type Recurring = { id: number; name: string; direction: string; amount_cents: number; day: number; category: string | null; is_subscription: boolean };
export type Debt = {
  id: number; name: string; note: string | null; balance_cents: number; original_cents: number | null;
  installments_total: number | null; installments_paid: number | null; installment_cents: number | null; status: string;
  kind: string | null; rate_pct: number | null; late_since: string | null;
};
export type Goal = { id: number; name: string; note: string | null; target_cents: number; saved_cents: number; monthly_cents: number | null; tag: string | null; tag_spent_cents: number };
export type Tag = { id: number; name: string; spent_cents: number; count: number };

export const getCategories = () => q<Category>("select id, name, kind, budget_cents from categories order by sort, name");

export const getAccounts = () =>
  q<Account>(`select a.id, a.name, a.holder, a.kind, a.opening_cents,
    (a.opening_cents + coalesce((select sum(amount_cents) from transactions t where t.account_id = a.id), 0))::int as balance_cents
    from accounts a order by a.id`);

// Cria os vencimentos do mês a partir das contas recorrentes (uma vez por mês).
export async function ensureDues(ym: string) {
  const last = daysInMonth(ym);
  const recs = await q<{ id: number; name: string; direction: string; amount_cents: number; day: number; category_id: number | null; created_at: string }>(
    "select id, name, direction, amount_cents, day, category_id, to_char(created_at, 'YYYY-MM') as created_at from recurring where active",
  );
  for (const r of recs) {
    if (r.created_at > ym) continue;
    const date = `${ym}-${String(Math.min(r.day, last)).padStart(2, "0")}`;
    await q(
      `insert into dues(recurring_id, name, direction, amount_cents, due_date, category_id)
       values ($1,$2,$3,$4,$5,$6) on conflict do nothing`,
      [r.id, r.name, r.direction, r.amount_cents, date, r.category_id],
    );
  }
}

export async function getDues(ym: string) {
  await ensureDues(ym);
  return q<Due>(
    `select d.id, d.recurring_id, d.name, d.direction, d.amount_cents, d.due_date::text, c.name as category, d.category_id, d.kind,
       d.done_at::text, coalesce(r.is_subscription, false) as is_subscription, d.skipped, r.day
     from dues d left join categories c on c.id = d.category_id left join recurring r on r.id = d.recurring_id
     where to_char(d.due_date, 'YYYY-MM') = $1 order by d.due_date, d.id`,
    [ym],
  );
}

// Valor igual (±3%) caiu fora da data (até 20 dias): não dá baixa sozinho, pergunta.
// Ex.: salário do dia 31 que entrou dia 18 por causa do recesso.
export type DueMatch = { due_id: number; name: string; direction: "pay" | "receive"; due_date: string; tx_id: number; tx_date: string; amount_cents: number; who: string };
export const dueMatches = () =>
  q<DueMatch>(
    `select distinct on (x.tx_id) x.* from (
       select distinct on (d.id) d.id as due_id, d.name, d.direction, d.due_date::text, t.id as tx_id, t.date::text as tx_date, t.amount_cents, ${WHO} as who, abs(d.due_date - t.date) as gap
       from dues d
       join transactions t on sign(t.amount_cents) = case when d.direction = 'receive' then 1 else -1 end
         and abs(t.amount_cents) between d.amount_cents * 0.97 and d.amount_cents * 1.03 and abs(d.due_date - t.date) <= 20
       left join categories c on c.id = t.category_id
       where d.done_at is null and not d.skipped and d.due_date between $1::date - 31 and $1::date + 31
         and ${NOT_TRANSFER} and not (t.id = any(d.not_tx)) and not exists (select 1 from dues o where o.transaction_id = t.id)
       order by d.id, abs(d.due_date - t.date)
     ) x order by x.tx_id, x.gap`,
    [today()],
  );

export const getRecurring = () =>
  q<Recurring>(`select r.id, r.name, r.direction, r.amount_cents, r.day, c.name as category, r.is_subscription
    from recurring r left join categories c on c.id = r.category_id where r.active order by r.direction, r.day`);

const TX_SELECT = `select t.id, t.date::text, t.description, t.amount_cents, t.status, t.source, t.account_id, a.name as account,
  t.category_id, c.name as category, g.name as tag, t.tag_id, t.guess_source, t.title,
  (select mg.note from merchant_guesses mg where t.guess_source = 'ia' and mg.category_id = t.category_id
     and upper(t.description) like '%' || mg.key || '%' limit 1) as guess_note
  from transactions t join accounts a on a.id = t.account_id
  left join categories c on c.id = t.category_id left join tags g on g.id = t.tag_id`;

export type TxFilter = "review" | "all" | "in" | "out";
// cats, from e to vêm dos links das respostas em Perguntar e dos relatórios.
export type TxSearch = { text?: string; cats?: number[]; from?: string; to?: string; noTransfer?: boolean };

function txWhere(filter: TxFilter, s: TxSearch, params: unknown[]) {
  const where: string[] = [];
  if (filter === "review") where.push("t.status = 'review'");
  if (filter === "in") where.push("t.amount_cents > 0");
  if (filter === "out") where.push("t.amount_cents < 0");
  if (s.noTransfer) where.push(NOT_TRANSFER);
  if (s.text) where.push(...searchWhere(s.text, params));
  if (s.cats?.length) {
    params.push(s.cats);
    where.push(`t.category_id = any($${params.length}::int[])`);
  }
  if (s.from) {
    params.push(s.from);
    where.push(`t.date >= $${params.length}::date`);
  }
  if (s.to) {
    params.push(s.to);
    where.push(`t.date <= $${params.length}::date`);
  }
  return where.length ? "where " + where.join(" and ") : "";
}

export function getTransactions(filter: TxFilter, search: TxSearch = {}) {
  const params: unknown[] = [];
  const where = txWhere(filter, search, params);
  return q<Tx>(`${TX_SELECT} ${where} order by t.date desc, t.id desc limit 500`, params);
}

// Quantas são e quanto somam, contando também o que passa do limite da lista.
export async function searchTotals(filter: TxFilter, search: TxSearch) {
  const params: unknown[] = [];
  const where = txWhere(filter, search, params);
  const r = await one<{ n: number; inc: number; out: number }>(
    `select count(*)::int n, coalesce(sum(t.amount_cents) filter (where t.amount_cents > 0), 0)::int inc,
       coalesce(-sum(t.amount_cents) filter (where t.amount_cents < 0), 0)::int out
     from transactions t join accounts a on a.id = t.account_id
     left join categories c on c.id = t.category_id left join tags g on g.id = t.tag_id ${where}`,
    params,
  );
  return r ?? { n: 0, inc: 0, out: 0 };
}

export async function reviewCount() {
  const r = await one<{ n: number }>("select count(*)::int as n from transactions where status = 'review'");
  return r?.n ?? 0;
}

// Quanto do que falta revisar já tem um palpite.
export async function guessCount() {
  return (await one<{ n: number }>("select count(*)::int as n from transactions where status = 'review' and category_id is not null and guess_source is not null"))?.n ?? 0;
}

// Gasto e entrada do mês, sem transferências entre contas próprias.
export async function monthTotals(ym: string) {
  const r = await one<{ inc: number; out: number }>(
    `select coalesce(sum(case when t.amount_cents > 0 then t.amount_cents end), 0)::int as inc,
            coalesce(-sum(case when t.amount_cents < 0 then t.amount_cents end), 0)::int as out
     from transactions t left join categories c on c.id = t.category_id
     where to_char(t.date, 'YYYY-MM') = $1 and coalesce(c.kind, '') <> 'transfer'`,
    [ym],
  );
  return r ?? { inc: 0, out: 0 };
}

// Orçamento é para o gasto do dia a dia: pagamentos de contas fixas (ligados a um vencimento) ficam fora.
export const budgetUsage = (ym: string, variableOnly = true) =>
  q<{ id: number; name: string; budget_cents: number | null; spent_cents: number }>(
    `select c.id, c.name, c.budget_cents,
       coalesce(-(select sum(amount_cents) from transactions t where t.category_id = c.id and t.amount_cents < 0
         and to_char(t.date, 'YYYY-MM') = $1
         and ($2::boolean = false or not exists (select 1 from dues d where d.transaction_id = t.id))), 0)::int as spent_cents
     from categories c where c.kind = 'out' order by c.sort`,
    [ym, variableOnly],
  );

export async function monthlySpending(months = 6) {
  const now = monthOf(today());
  const from = addMonths(now, -(months - 1));
  const rows = await q<{ ym: string; out: number }>(
    `select to_char(t.date, 'YYYY-MM') as ym, coalesce(-sum(t.amount_cents), 0)::int as out
     from transactions t left join categories c on c.id = t.category_id
     where t.amount_cents < 0 and coalesce(c.kind, '') <> 'transfer' and to_char(t.date, 'YYYY-MM') >= $1
     group by 1`,
    [from],
  );
  return Array.from({ length: months }, (_, i) => {
    const ym = addMonths(from, i);
    return { ym, out: rows.find((r) => r.ym === ym)?.out ?? 0 };
  });
}

// Média de gasto variável por dia (sem contas previstas nem transferências), últimos 60 dias.
export async function avgDailyVariable() {
  const r = await one<{ v: number }>(
    `select coalesce(-sum(t.amount_cents), 0)::int as v from transactions t
     left join categories c on c.id = t.category_id
     where t.amount_cents < 0 and coalesce(c.kind, '') <> 'transfer'
       and t.date > (current_date - 60) and not exists (select 1 from dues d where d.transaction_id = t.id)`,
  );
  const first = await one<{ d: string | null }>("select min(date)::text as d from transactions where date > (current_date - 60)");
  if (!r || !first?.d) return 0;
  const days = Math.max(1, Math.round((Date.now() - new Date(first.d + "T12:00:00").getTime()) / 864e5));
  return Math.round(r.v / days);
}

// Saldo das contas correntes dia a dia: desde o primeiro lançamento até hoje e, depois, o previsto até o fim do mês.
export async function balanceSeries(currentBalance: number, openDues: Due[], dailyVar: number) {
  const t = today();
  const ym = monthOf(t);
  const rows = await q<{ d: string; v: number }>(
    `select t.date::text as d, sum(t.amount_cents)::int as v from transactions t
     join accounts a on a.id = t.account_id and a.kind = 'corrente'
     where t.date <= $1::date group by 1 order by 1`,
    [t],
  );
  const DAY = 864e5;
  const monthStart = `${ym}-01`;
  const start = rows[0] && rows[0].d < monthStart ? rows[0].d : monthStart;
  const at = (iso: string) => Math.round((Date.parse(iso) - Date.parse(start)) / DAY);
  const todayIdx = at(t);
  const byDay = new Map(rows.map((r) => [at(r.d), r.v]));
  // Volta no tempo a partir do saldo de hoje, desfazendo o que entrou e saiu em cada dia.
  const series: number[] = new Array(todayIdx + 1);
  let bal = currentBalance;
  for (let i = todayIdx; i >= 0; i--) {
    series[i] = bal;
    bal -= byDay.get(i) ?? 0;
  }
  bal = currentBalance;
  const todayDay = Number(t.slice(8, 10));
  for (let d = todayDay + 1; d <= daysInMonth(ym); d++) {
    for (const due of openDues) {
      const dd = Number(due.due_date.slice(8, 10));
      if (dd === d || (d === todayDay + 1 && dd <= todayDay)) bal += due.direction === "receive" ? due.amount_cents : -due.amount_cents;
    }
    bal -= dailyVar;
    series.push(bal);
  }
  return { start, series, todayIdx, todayDay };
}

export const getDebts = () =>
  q<Debt>(`select id, name, note, balance_cents, original_cents, installments_total, installments_paid, installment_cents, status,
    kind, rate_pct::float8 as rate_pct, late_since::text as late_since
    from debts order by status = 'quitada', balance_cents desc`);

export const getGoals = () =>
  q<Goal>(`select g.id, g.name, g.note, g.target_cents, g.saved_cents, g.monthly_cents, t.name as tag,
    coalesce(-(select sum(amount_cents) from transactions x where x.tag_id = g.tag_id and x.amount_cents < 0), 0)::int as tag_spent_cents
    from goals g left join tags t on t.id = g.tag_id order by g.id`);

export const getTags = () =>
  q<Tag>(`select g.id, g.name,
    coalesce(-(select sum(amount_cents) from transactions x where x.tag_id = g.id and x.amount_cents < 0), 0)::int as spent_cents,
    (select count(*) from transactions x where x.tag_id = g.id)::int as count
    from tags g order by g.name`);

export const getRules = () =>
  q<{ id: number; pattern: string; category: string }>(
    "select r.id, r.pattern, c.name as category from rules r join categories c on c.id = r.category_id order by r.pattern",
  );

export type PluggyItemRow = { item_id: string; label: string | null; status: string | null; consent_expires_at: string | null; last_sync_at: string | null; last_error: string | null; bank_updated_at: string | null };
export type PluggyAccountRow = { id: string; item_id: string; name: string; type: string; number: string | null; owner: string | null; balance_cents: number; account_id: number | null; ignored: boolean };
export async function getPluggy() {
  const [items, accounts] = await Promise.all([
    q<PluggyItemRow>("select item_id, label, status, consent_expires_at::text, last_sync_at::text, last_error, bank_updated_at::text from pluggy_items order by id"),
    q<PluggyAccountRow>("select id, item_id, name, type, number, owner, balance_cents, account_id, ignored from pluggy_accounts order by item_id, type, name"),
  ]);
  return { items, accounts };
}

// Lançamentos a revisar agrupados por destinatário (ou por quem pagou).
export type ReviewGroup = { who: string; dir: number; ids: number[]; count: number; total: number; first: string; last: string; category_id: number | null; amounts: number[] };
export async function getReviewGroups() {
  return q<ReviewGroup>(
    `with x as (
       select t.*, coalesce(nullif(t.title, ''), nullif(t.merchant, ''), nullif(trim(regexp_replace(split_part(replace(t.description, '|', ' - '), ' - ', 2), '\\*.*$', '')), ''), t.description) who
       from transactions t where t.status = 'review')
     select upper(translate(who, 'áàâãéêíóôõúçÁÀÂÃÉÊÍÓÔÕÚÇ', 'aaaaeeiooouCAAAAEEIOOOUC')) who, sign(amount_cents)::int dir, array_agg(id order by date desc) ids, count(*)::int count, sum(amount_cents)::int total,
       min(date)::text first, max(date)::text last, mode() within group (order by category_id) category_id,
       array_agg(amount_cents order by date desc) amounts
     from x group by 1, 2 order by abs(sum(amount_cents)) desc`,
  );
}

export type InvestmentRow = {
  id: string; item_id: string; name: string; type: string | null; subtype: string | null; issuer: string | null;
  balance_cents: number; amount_cents: number | null; original_cents: number | null; withdrawable_cents: number | null; taxes_cents: number | null;
  rate: number | null; rate_type: string | null; fixed_annual_rate: number | null; due_date: string | null; status: string | null; updated_at: string;
};
// Investimentos que ainda têm dinheiro (resgate total fica de fora).
export const getInvestments = () =>
  q<InvestmentRow>(
    `select id, item_id, name, type, subtype, issuer, balance_cents, amount_cents, original_cents, withdrawable_cents, taxes_cents,
       rate::float8 rate, rate_type, fixed_annual_rate::float8 fixed_annual_rate, due_date::text, status, updated_at::text
     from pluggy_investments where coalesce(status, 'ACTIVE') <> 'TOTAL_WITHDRAWAL' and balance_cents > 0
     order by balance_cents desc`,
  );
export async function investedTotal() {
  const [r] = await q<{ s: number }>("select coalesce(sum(balance_cents), 0)::int s from pluggy_investments where coalesce(status, 'ACTIVE') <> 'TOTAL_WITHDRAWAL'");
  return r?.s ?? 0;
}
