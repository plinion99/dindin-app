import "server-only";
import { one, q } from "./db";
import { matchDue, normalize, ruleFor } from "./categorize";

export type InRow = {
  date: string; description: string; amount_cents: number; external_id?: string | null;
  bank_category?: string | null; merchant?: string | null;
};
export type IngestResult = { added: number; skipped: number; auto: number; matched: number; rows: { date: string; amount_cents: number }[] };

// Grava transações de uma conta: sem duplicar (id do banco), aplicando as regras aprendidas
// e dando baixa em contas a pagar e receber. Usada pelo extrato (OFX/CSV) e pela Pluggy.
export async function ingest(account: number, rows: InRow[], source: string): Promise<IngestResult> {
  const r: IngestResult = { added: 0, skipped: 0, auto: 0, matched: 0, rows: [] };
  const seen = new Map<string, number>();
  for (const row of rows) {
    // Sem id do banco, o id vira data+valor+descrição (com contador para repetições no mesmo lote).
    let ext = row.external_id;
    if (!ext) {
      const base = `h:${row.date}|${row.amount_cents}|${normalize(row.description)}`;
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);
      ext = `${base}|${n}`;
    }
    const category = await ruleFor(row.description);
    const ins = await one<{ id: number }>(
      `insert into transactions(account_id, date, description, amount_cents, category_id, status, source, external_id, bank_category, merchant)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) on conflict do nothing returning id`,
      [account, row.date, row.description, row.amount_cents, category, category ? "ok" : "review", source, ext, row.bank_category ?? null, row.merchant ?? null],
    );
    if (!ins) {
      r.skipped++;
      // Já existia: só completa o que o banco informa (categoria e loja), se ainda não tinha.
      if (row.bank_category || row.merchant) {
        await one(
          "update transactions set bank_category = coalesce(bank_category, $1), merchant = coalesce(merchant, $2) where account_id = $3 and external_id = $4 returning id",
          [row.bank_category ?? null, row.merchant ?? null, account, ext],
        );
      }
      continue;
    }
    r.added++;
    r.rows.push({ date: row.date, amount_cents: row.amount_cents });
    if (category) r.auto++;
    if (await matchDue(ins.id, row.date, row.amount_cents)) r.matched++;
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
