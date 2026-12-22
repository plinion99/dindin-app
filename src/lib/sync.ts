import "server-only";
import { q } from "./db";
import { dropKnown, ingest, type InRow } from "./ingest";
import { getItem, listAccounts, listInvestments, listTransactions, type PTransaction } from "./pluggy";
import { bankDay, today } from "./money";
import { guessPending } from "./guess";
import { pluggyConfigured } from "./secrets";

const toCents = (n: number | undefined | null) => Math.round((n ?? 0) * 100);
const isoDay = (s: string) => s.slice(0, 10);
function minusDays(iso: string, n: number) {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

// Descrição no formato que as regras entendem: "Tipo - NOME".
// Se a Pluggy trouxer o nome de quem pagou/recebeu e ele não estiver no texto, acrescenta.
function describeTx(t: PTransaction, kind: "BANK" | "CREDIT") {
  const base = (t.description || t.descriptionRaw || "Sem descrição").trim();
  const party = t.amount < 0 ? t.paymentData?.receiver?.name : t.paymentData?.payer?.name;
  if (kind === "BANK" && party && !base.toUpperCase().includes(party.toUpperCase())) return `${base} - ${party}`;
  return base;
}

function toRows(txs: PTransaction[], kind: "BANK" | "CREDIT"): InRow[] {
  return txs.filter((t) => (t.status ?? "POSTED") === "POSTED").map((t) => ({
    date: bankDay(t.date),
    description: describeTx(t, kind),
    // Conta corrente: saída já vem negativa. Cartão: compra vem positiva (é dívida), então invertemos.
    amount_cents: kind === "CREDIT" ? -toCents(t.amount) : toCents(t.amount),
    external_id: `pluggy:${t.id}`,
    bank_category: t.merchant?.category || t.category || null,
    merchant: t.merchant?.name || t.merchant?.businessName || null,
  }));
}

// O saldo do app passa a bater com o do banco: saldo inicial = saldo real - soma do que está registrado.
async function matchBankBalance(accountId: number, balance: number) {
  const [{ s }] = await q<{ s: number }>("select coalesce(sum(amount_cents), 0)::int s from transactions where account_id = $1", [accountId]);
  await q("update accounts set opening_cents = $1 where id = $2", [balance - s, accountId]);
}

export type SyncReport = { item: string; ok: boolean; message: string; added: number };

// Atualiza os dados de uma conexão: contas que a Pluggy vê e, nas ligadas, transações e saldo.
export async function syncItem(itemId: string): Promise<SyncReport> {
  const [row] = await q<{ label: string | null; history_from: string | null }>(
    "select label, history_from::text from pluggy_items where item_id = $1",
    [itemId],
  );
  const label = row?.label || "Conexão";
  try {
    const item = await getItem(itemId);
    // bank_updated_at: quando a Pluggy buscou no banco pela última vez (no Meu Pluggy, ~1x a cada 24h).
    await q("update pluggy_items set status = $1, consent_expires_at = $2, bank_updated_at = $4 where item_id = $3", [item.status, item.consentExpiresAt ?? null, itemId, item.lastUpdatedAt ?? null]);
    if (item.error?.code === "USER_AUTHORIZATION_EXPIRED" || item.status === "LOGIN_ERROR") {
      throw new Error("A autorização no Meu Pluggy venceu. Renove a conexão na Pluggy; se o itemId mudar, conecte de novo em Ajustes.");
    }

    const accounts = await listAccounts(itemId);
    for (const a of accounts) {
      await q(
        `insert into pluggy_accounts(id, item_id, name, type, subtype, number, owner, tax_number, balance_cents, updated_at)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9, now())
         on conflict (id) do update set name = excluded.name, type = excluded.type, subtype = excluded.subtype, number = excluded.number,
           owner = excluded.owner, tax_number = excluded.tax_number, balance_cents = excluded.balance_cents, updated_at = now()`,
        [a.id, itemId, a.marketingName || a.name || "Conta", a.type, a.subtype ?? null, a.number ?? null, a.owner ?? null, a.taxNumber ?? null, toCents(a.balance)],
      );
    }

    const linked = await q<{ id: string; type: "BANK" | "CREDIT"; account_id: number; balance_cents: number; synced_at: string | null }>(
      "select id, type, account_id, balance_cents, synced_at::text from pluggy_accounts where item_id = $1 and account_id is not null and not ignored",
      [itemId],
    );
    let added = 0;
    for (const pa of linked) {
      // Primeira vez: desde a data escolhida. Depois: uma semana antes da última busca (pega lançamentos atrasados; duplicados são ignorados).
      const from = pa.synced_at ? minusDays(isoDay(pa.synced_at), 7) : row?.history_from || minusDays(today(), 90);
      const rows = toRows(await listTransactions(pa.id, from), pa.type);
      const r = await ingest(pa.account_id, rows, "pluggy");
      added += r.added;
      if (pa.type === "BANK") {
        await matchBankBalance(pa.account_id, pa.balance_cents);
      }
      await q("update pluggy_accounts set synced_at = now() where id = $1", [pa.id]);
    }
    const inv = await syncInvestments(itemId);
    await markOwnTransfers();
    // Palpite de categoria para o que chegou sem regra (a IA só roda se houver chave configurada).
    await guessPending().catch((e) => console.error("Palpites falharam:", (e as Error).message));
    await q("update pluggy_items set last_sync_at = now(), last_error = null where item_id = $1", [itemId]);
    const pending = accounts.length - linked.length;
    const msg = linked.length
      ? `${label}: ${added} ${added === 1 ? "transação nova" : "transações novas"}.`
      : `${label}: ${accounts.length} ${accounts.length === 1 ? "conta encontrada" : "contas encontradas"}. Ligue cada uma a uma conta do app.`;
    const invMsg = inv === null ? " Investimentos não vieram desta vez." : "";
    return { item: itemId, ok: true, message: (pending > 0 && linked.length ? `${msg} ${pending} sem ligar.` : msg) + invMsg, added };
  } catch (e) {
    const message = (e as Error).message;
    await q("update pluggy_items set last_error = $1 where item_id = $2", [message, itemId]);
    return { item: itemId, ok: false, message: `${label}: ${message}`, added: 0 };
  }
}

// Traz transações mais antigas de uma conta que já está ligada, sem desconectar o banco.
// Compara dia e valor com o que já está na conta: o que veio por extrato (outro id) não entra de novo.
// first: a transação mais antiga que o banco entregou (pode ser depois da data pedida).
export async function pullHistory(accountId: number, from: string): Promise<{ added: number; first: string | null } | null> {
  const [pa] = await q<{ id: string; type: "BANK" | "CREDIT"; balance_cents: number }>(
    "select id, type, balance_cents from pluggy_accounts where account_id = $1 and not ignored limit 1", [accountId],
  );
  if (!pa) return null;
  const all = toRows(await listTransactions(pa.id, from), pa.type);
  const [first] = await q<{ d: string | null }>("select min(date)::text d from transactions where account_id = $1", [accountId]);
  const { rows } = await dropKnown(accountId, all);
  const r = await ingest(accountId, rows, "pluggy");
  if (pa.type === "BANK") await matchBankBalance(accountId, pa.balance_cents);
  else {
    // Cartão: histórico antigo não muda o saldo de hoje.
    const s = r.rows.filter((x) => first?.d && x.date < first.d).reduce((t, x) => t + x.amount_cents, 0);
    if (s) await q("update accounts set opening_cents = opening_cents - $1 where id = $2", [s, accountId]);
  }
  await markOwnTransfers();
  await guessPending().catch((e) => console.error("Palpites falharam:", (e as Error).message));
  return { added: r.added, first: all.reduce<string | null>((m, x) => (!m || x.date < m ? x.date : m), null) };
}

// Foto atual dos investimentos da conexão: atualiza os que vieram e apaga os que sumiram (resgate total).
// Falha aqui não derruba a busca de transações: devolve null.
async function syncInvestments(itemId: string): Promise<number | null> {
  let list;
  try {
    list = await listInvestments(itemId);
  } catch {
    return null;
  }
  const c = (n: number | null | undefined) => (n == null ? null : Math.round(n * 100));
  for (const i of list) {
    const taxes = i.taxes == null && i.taxes2 == null ? null : (i.taxes ?? 0) + (i.taxes2 ?? 0);
    await q(
      `insert into pluggy_investments(id, item_id, name, type, subtype, issuer, balance_cents, amount_cents, original_cents, withdrawable_cents,
         taxes_cents, rate, rate_type, fixed_annual_rate, due_date, status, updated_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16, now())
       on conflict (id) do update set name = excluded.name, type = excluded.type, subtype = excluded.subtype, issuer = excluded.issuer,
         balance_cents = excluded.balance_cents, amount_cents = excluded.amount_cents, original_cents = excluded.original_cents,
         withdrawable_cents = excluded.withdrawable_cents, taxes_cents = excluded.taxes_cents, rate = excluded.rate, rate_type = excluded.rate_type,
         fixed_annual_rate = excluded.fixed_annual_rate, due_date = excluded.due_date, status = excluded.status, updated_at = now()`,
      [i.id, itemId, i.name || "Investimento", i.type ?? null, i.subtype ?? null, i.issuer ?? null, c(i.balance ?? i.amount) ?? 0, c(i.amount),
        c(i.amountOriginal), c(i.amountWithdrawal), c(taxes), i.rate ?? null, i.rateType ?? null, i.fixedAnnualRate ?? null,
        i.dueDate ? i.dueDate.slice(0, 10) : null, i.status ?? null],
    );
  }
  await q("delete from pluggy_investments where item_id = $1 and not (id = any($2::text[]))", [itemId, list.map((i) => i.id)]);
  return list.length;
}

// Relê o histórico na Pluggy e acerta só o dia das transações que já estão aqui.
// Não cria nem apaga nada, e não mexe em categoria, nome ou tag.
export async function fixDates() {
  const linked = await q<{ id: string; account_id: number }>(
    `select id, account_id from pluggy_accounts where account_id is not null and not ignored`,
  );
  let fixed = 0;
  for (const pa of linked) {
    const [old] = await q<{ d: string | null }>("select min(date)::text d from transactions where account_id = $1 and source = 'pluggy'", [pa.account_id]);
    if (!old?.d) continue;
    const txs = await listTransactions(pa.id, minusDays(old.d, 2));
    const rows = await q<{ id: number }>(
      `update transactions t set date = x.d::date
       from unnest($2::text[], $3::text[]) as x(ext, d)
       where t.account_id = $1 and t.source = 'pluggy' and t.external_id = x.ext and t.date <> x.d::date returning t.id`,
      [pa.account_id, txs.map((t) => `pluggy:${t.id}`), txs.map((t) => bankDay(t.date))],
    );
    fixed += rows.length;
  }
  return fixed;
}

// Saída numa conta sua + entrada do mesmo valor em outra conta sua (até 2 dias) = transferência própria.
// Assim PJ → PF não conta como gasto nem como renda.
export async function markOwnTransfers() {
  const [cat] = await q<{ id: number }>("select id from categories where kind = 'transfer' order by sort limit 1");
  if (!cat) return;
  const outs = await q<{ id: number; account_id: number; date: string; amount_cents: number }>(
    "select id, account_id, date::text, amount_cents from transactions where status = 'review' and amount_cents < 0 order by date, id",
  );
  const ins = await q<{ id: number; account_id: number; date: string; amount_cents: number }>(
    "select id, account_id, date::text, amount_cents from transactions where status = 'review' and amount_cents > 0 order by date, id",
  );
  const used = new Set<number>();
  const ids: number[] = [];
  const dayDiff = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5;
  const byAmount = Map.groupBy(ins, (i) => i.amount_cents);
  for (const o of outs) {
    // Cada entrada só pode formar par com uma saída: a mais próxima na data.
    const best = (byAmount.get(-o.amount_cents) ?? [])
      .filter((i) => !used.has(i.id) && i.account_id !== o.account_id && dayDiff(i.date, o.date) <= 2)
      .sort((x, y) => dayDiff(x.date, o.date) - dayDiff(y.date, o.date))[0];
    if (best) {
      used.add(best.id);
      ids.push(o.id, best.id);
    }
  }
  if (ids.length) await q("update transactions set category_id = $1, status = 'ok' where id = any($2::int[])", [cat.id, ids]);
}

export async function syncAll(): Promise<SyncReport[]> {
  if (!(await pluggyConfigured())) return [];
  const items = await q<{ item_id: string }>("select item_id from pluggy_items order by id");
  const out: SyncReport[] = [];
  for (const it of items) out.push(await syncItem(it.item_id));
  return out;
}

// Para atualizar sozinho ao abrir o app: só se a última busca tiver mais de 1 hora.
export async function syncIfStale() {
  if (!(await pluggyConfigured())) return;
  const [r] = await q<{ n: number }>(
    "select count(*)::int n from pluggy_items where last_sync_at is null or last_sync_at < now() - interval '1 hour'",
  );
  if (r?.n) await syncAll();
}
