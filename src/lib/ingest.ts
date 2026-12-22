import "server-only";
import { q } from "./db";
import { matchDue, normalize, ruleMatcher } from "./categorize";

export type InRow = {
  date: string; description: string; amount_cents: number; external_id?: string | null;
  bank_category?: string | null; merchant?: string | null;
};
export type IngestResult = { added: number; skipped: number; auto: number; matched: number; rows: { date: string; amount_cents: number }[] };

// Grava transações de uma conta: sem duplicar (id do banco), aplicando as regras aprendidas
// e dando baixa em contas a pagar e receber. Usada pelo extrato (OFX/CSV) e pela Pluggy.
export async function ingest(account: number, rows: InRow[], source: string): Promise<IngestResult> {
  const r: IngestResult = { added: 0, skipped: 0, auto: 0, matched: 0, rows: [] };
  if (!rows.length) return r;
  const [match, dues] = await Promise.all([
    ruleMatcher(),
    q<{ direction: string; due_date: string; amount_cents: number }>("select direction, due_date::text, amount_cents from dues where done_at is null and not skipped"),
  ]);
  const seen = new Map<string, number>();
  const list = rows.map((row) => {
    // Sem id do banco, o id vira data+valor+descrição (com contador para repetições no mesmo lote).
    let ext = row.external_id;
    if (!ext) {
      const base = `h:${row.date}|${row.amount_cents}|${normalize(row.description)}`;
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);
      ext = `${base}|${n}`;
    }
    return { date: row.date, description: row.description, amount: row.amount_cents, ext, cat: match(row.description), bank: row.bank_category ?? null, merchant: row.merchant ?? null };
  });
  // Tudo em poucas idas ao banco: um ano de extrato, linha por linha, passava do tempo que o servidor dá.
  const SET = "jsonb_to_recordset($1::text::jsonb) as x(date date, description text, amount int, ext text, cat int, bank text, merchant text)";
  for (let i = 0; i < list.length; i += 500) {
    const part = list.slice(i, i + 500);
    const json = JSON.stringify(part);
    const added = await q<{ id: number; external_id: string }>(
      `insert into transactions(account_id, date, description, amount_cents, category_id, status, source, external_id, bank_category, merchant)
       select $2::int, x.date, x.description, x.amount, x.cat, case when x.cat is null then 'review' else 'ok' end, $3, x.ext, x.bank, x.merchant from ${SET}
       on conflict do nothing returning id, external_id`,
      [json, account, source],
    );
    // Já existia: só completa o que o banco informa (categoria e loja), se ainda não tinha.
    if (added.length < part.length) {
      await q(
        `update transactions t set bank_category = coalesce(t.bank_category, x.bank), merchant = coalesce(t.merchant, x.merchant) from ${SET}
         where t.account_id = $2::int and t.external_id = x.ext
           and ((t.bank_category is null and x.bank is not null) or (t.merchant is null and x.merchant is not null))`,
        [json, account],
      );
    }
    const ids = new Map(added.map((a) => [a.external_id, a.id]));
    for (const row of part) {
      const id = ids.get(row.ext);
      if (!id) { r.skipped++; continue; }
      ids.delete(row.ext);
      r.added++;
      r.rows.push({ date: row.date, amount_cents: row.amount });
      if (row.cat) r.auto++;
      // Só pergunta ao banco quando existe um vencimento em aberto parecido.
      const near = dues.some((d) => d.direction === (row.amount > 0 ? "receive" : "pay") && Math.abs(Date.parse(d.due_date) - Date.parse(row.date)) <= 6 * 864e5
        && Math.abs(d.amount_cents - Math.abs(row.amount)) <= Math.abs(row.amount) * 0.03 + 1);
      if (near && await matchDue(id, row.date, row.amount)) r.matched++;
    }
  }
  return r;
}

export function describe(r: IngestResult) {
  const parts = [`${r.added} ${r.added === 1 ? "transação nova" : "transações novas"}`];
  if (r.skipped) parts.push(`${r.skipped} já estavam aqui`);
  if (r.auto) parts.push(`${r.auto} categorizadas pelas suas regras`);
  if (r.matched) parts.push(`${r.matched} ligadas a contas a pagar ou receber`);
  return parts.join(" · ") + ".";
}

function shiftDay(iso: string, n: number) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// Extrato importado à mão: tira o que já está na conta por outro caminho (Pluggy ou outro arquivo),
// comparando dia e valor. Os ids do arquivo e os da Pluggy são diferentes, então só o id não basta.
// Conta repetições: duas compras de R$ 10 no mesmo dia no arquivo e só uma no app → entra uma.
// Primeiro casa no mesmo dia; o que sobrar casa com um dia de diferença (fuso do banco).
export async function dropKnown<T extends InRow>(account: number, rows: T[]): Promise<{ rows: T[]; known: number }> {
  if (!rows.length) return { rows, known: 0 };
  const dates = rows.map((r) => r.date).sort();
  const have = await q<{ date: string; amount_cents: number }>(
    "select date::text, amount_cents from transactions where account_id = $1 and date between $2 and $3",
    [account, shiftDay(dates[0], -1), shiftDay(dates[dates.length - 1], 1)],
  );
  const pool = new Map<string, number>();
  for (const h of have) pool.set(`${h.date}|${h.amount_cents}`, (pool.get(`${h.date}|${h.amount_cents}`) ?? 0) + 1);
  const take = (k: string) => {
    const n = pool.get(k) ?? 0;
    if (!n) return false;
    pool.set(k, n - 1);
    return true;
  };
  const known = new Set<number>();
  rows.forEach((r, i) => { if (take(`${r.date}|${r.amount_cents}`)) known.add(i); });
  rows.forEach((r, i) => {
    if (known.has(i)) return;
    if (take(`${shiftDay(r.date, -1)}|${r.amount_cents}`) || take(`${shiftDay(r.date, 1)}|${r.amount_cents}`)) known.add(i);
  });
  return { rows: rows.filter((_, i) => !known.has(i)), known: known.size };
}
