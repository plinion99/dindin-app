"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { q, one } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { daysInMonth, parseCents, today } from "@/lib/money";
import { matchDue, normalize, ruleFor } from "@/lib/categorize";
import { parseStatement } from "@/lib/importers";
import { describe, dropKnown, ingest } from "@/lib/ingest";
import Anthropic from "@anthropic-ai/sdk";
import { login as pluggyLogin } from "@/lib/pluggy";
import { applyCategories, applyPj, getProfile, OUT_CATEGORIES, toPj } from "@/lib/profile";
import { pluggyConfigured, setSecret } from "@/lib/secrets";
import { fixDates, pullHistory, syncAll, syncItem } from "@/lib/sync";
import { guessPending } from "@/lib/guess";
import { createBill } from "@/lib/bills";
import { decideProposal } from "@/lib/advisor-tools";
import { setSetting } from "@/lib/settings";
import { newClaudeKey, removeClaudeKey } from "@/lib/claude-key";
import { applyUpdate } from "@/lib/version";
import { answer, type Answer } from "@/lib/ask";
import type { Query } from "@/lib/ask-parse";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const num = (f: FormData, k: string) => {
  const v = str(f, k);
  return v ? Number(v) : null;
};
const cents = (f: FormData, k: string) => {
  const v = str(f, k);
  return v ? parseCents(v) : null;
};
// "2,5" ou "2.5%" → 2.5
const percent = (f: FormData, k: string) => {
  const v = str(f, k).replace("%", "").replace(",", ".").trim();
  if (!v) return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 100) throw new Error("Juros ao mês precisa ficar entre 0 e 100%.");
  return n;
};
const done = () => revalidatePath("/", "layout");

// ---------- transações ----------
export async function addTransaction(f: FormData) {
  await requireUser();
  const amount = cents(f, "valor");
  if (!amount) throw new Error("Informe o valor.");
  const signed = str(f, "tipo") === "entrada" ? Math.abs(amount) : -Math.abs(amount);
  const date = str(f, "data") || today();
  const description = str(f, "descricao") || "Lançamento manual";
  let category = num(f, "categoria");
  if (!category) category = await ruleFor(description);
  const row = await one<{ id: number }>(
    `insert into transactions(account_id, date, description, amount_cents, category_id, tag_id, status, source)
     values ($1,$2,$3,$4,$5,$6,$7,'manual') returning id`,
    [num(f, "conta"), date, description, signed, category, num(f, "tag"), category ? "ok" : "review"],
  );
  if (row) await matchDue(row.id, date, signed);
  done();
}

// Na revisão dá para escolher "+ Nova categoria" / "+ Nova tag" e digitar o nome ali mesmo.
// Se já existir uma com esse nome, usa a existente.
async function pickCategory(f: FormData, field: string, sign: number) {
  if (str(f, field) !== "nova") return num(f, field);
  const name = str(f, `${field}_nome`);
  if (!name) return null;
  const [c] = await q<{ id: number }>(
    "insert into categories(name, key, kind) values ($1, $1, $2) on conflict (name) do update set name = excluded.name returning id",
    [name, sign > 0 ? "in" : "out"],
  );
  return c.id;
}
async function pickTag(f: FormData) {
  if (str(f, "tag") !== "nova") return num(f, "tag");
  const name = str(f, "tag_nome").replace(/^#/, "");
  if (!name) return null;
  const [t] = await q<{ id: number }>("insert into tags(name) values ($1) on conflict (name) do update set name = excluded.name returning id", [name]);
  return t.id;
}

export async function confirmTransaction(f: FormData) {
  await requireUser();
  const id = num(f, "id");
  const sign = Math.sign(num(f, "sinal") ?? -1);
  const category = await pickCategory(f, "categoria", sign);
  if (!id || !category) return;
  await q("update transactions set category_id = $1, tag_id = $2, status = 'ok', guess_source = null where id = $3", [category, await pickTag(f), id]);
  // Dividir: parte do valor vai para outra categoria (ex.: aluguel + parte de uma dívida no mesmo Pix).
  const part = Math.abs(cents(f, "parte2") ?? 0);
  const cat2 = part ? await pickCategory(f, "categoria2", sign) : null;
  if (part && cat2) {
    const [t] = await q<{ amount_cents: number; account_id: number; date: string; description: string; source: string; external_id: string | null }>(
      "select amount_cents, account_id, date::text, description, source, external_id from transactions where id = $1", [id],
    );
    if (t && part < Math.abs(t.amount_cents)) {
      const sign = Math.sign(t.amount_cents);
      await q("update transactions set amount_cents = $1 where id = $2", [sign * (Math.abs(t.amount_cents) - part), id]);
      await q(
        `insert into transactions(account_id, date, description, amount_cents, category_id, tag_id, status, source, external_id, note)
         values ($1,$2,$3,$4,$5,$6,'ok',$7,$8,'Parte de um lançamento dividido')`,
        [t.account_id, t.date, t.description, sign * part, cat2, num(f, "tag"), t.source, `${t.external_id ?? "id:" + id}#parte2`],
      );
    }
  }
  const pattern = normalize(str(f, "padrao"));
  if (f.get("lembrar") && pattern.length >= 3) {
    await q(
      "insert into rules(pattern, category_id) values ($1,$2) on conflict (pattern) do update set category_id = excluded.category_id",
      [pattern, category],
    );
    // Aplica a regra nova às outras transações que ainda esperam revisão.
    const pending = await q<{ id: number; description: string }>("select id, description from transactions where status = 'review'");
    for (const t of pending) {
      if (normalize(t.description).includes(pattern)) {
        await q("update transactions set category_id = $1, status = 'ok' where id = $2", [category, t.id]);
      }
    }
  }
  done();
}

export async function reopenTransaction(f: FormData) {
  await requireUser();
  await q("update transactions set status = 'review' where id = $1", [num(f, "id")]);
  done();
}

export async function deleteTransaction(f: FormData) {
  await requireUser();
  await q("delete from transactions where id = $1", [num(f, "id")]);
  done();
}

export async function deleteRule(f: FormData) {
  await requireUser();
  await q("delete from rules where id = $1", [num(f, "id")]);
  done();
}

// ---------- importação ----------
export type ImportResult = { ok: boolean; message: string };

export async function importStatement(_: unknown, f: FormData): Promise<ImportResult> {
  await requireUser();
  const file = f.get("arquivo");
  const account = num(f, "conta");
  if (!(file instanceof File) || !file.size || !account) return { ok: false, message: "Escolha a conta e o arquivo do extrato." };
  let text = await file.text();
  if (text.includes("�")) text = new TextDecoder("latin1").decode(await file.arrayBuffer());
  let rows;
  try {
    rows = parseStatement(file.name, text);
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
  if (!rows.length) return { ok: false, message: "Não encontrei transações nesse arquivo." };
  const { rows: fresh, known } = await dropKnown(account, rows);
  // Saldo de hoje não muda com histórico antigo: o que entrar antes da primeira transação da conta
  // sai do saldo inicial. Conta ligada ao banco volta a bater com o saldo real logo depois.
  const [first] = await q<{ d: string | null }>("select min(date)::text d from transactions where account_id = $1", [account]);
  const r = await ingest(account, fresh, /\.ofx$/i.test(file.name) ? "ofx" : "csv");
  const [bank] = await q<{ balance_cents: number }>(
    "select balance_cents from pluggy_accounts where account_id = $1 and type = 'BANK' and not ignored limit 1", [account],
  );
  if (bank) {
    const [{ s }] = await q<{ s: number }>("select coalesce(sum(amount_cents), 0)::int s from transactions where account_id = $1", [account]);
    await q("update accounts set opening_cents = $1 where id = $2", [bank.balance_cents - s, account]);
  } else if (first?.d) {
    const s = r.rows.filter((x) => x.date < first.d!).reduce((t, x) => t + x.amount_cents, 0);
    if (s) await q("update accounts set opening_cents = opening_cents - $1 where id = $2", [s, account]);
  }
  await guessPending().catch(() => null);
  done();
  const base = describe(r);
  return { ok: true, message: known ? `${base.slice(0, -1)} · ${known} já tinham vindo do banco ou de outro extrato.` : base };
}

// ---------- contas a pagar e receber ----------
// Um formulário só: a pagar ou a receber, todo mês ou uma vez.
export async function addBill(f: FormData) {
  await requireUser();
  const name = str(f, "nome");
  const amount = cents(f, "valor");
  const direction = str(f, "direcao") === "receive" ? "receive" : "pay";
  const categoryId = num(f, "categoria");
  if (!name || !amount) throw new Error("Preencha nome e valor.");
  if (str(f, "repete") === "mensal") {
    const day = num(f, "dia");
    if (!day || day < 1 || day > 31) throw new Error("Escolha o dia do mês.");
    await createBill({ name, direction, cents: amount, categoryId, day, subscription: direction === "pay" && !!f.get("assinatura") });
  } else {
    const date = str(f, "data");
    if (!date) throw new Error("Escolha a data.");
    await createBill({ name, direction, cents: amount, categoryId, date });
  }
  done();
}

// Editar: numa fixa, muda a regra e os meses em aberto daqui para frente.
export async function updateBill(f: FormData) {
  await requireUser();
  const id = num(f, "id");
  const name = str(f, "nome");
  const amount = cents(f, "valor");
  const cat = num(f, "categoria");
  if (!id || !name || !amount) throw new Error("Preencha nome e valor.");
  const [d] = await q<{ recurring_id: number | null; due_date: string }>("select recurring_id, due_date::text from dues where id = $1", [id]);
  if (!d) return;
  if (d.recurring_id) {
    const day = num(f, "dia");
    if (!day || day < 1 || day > 31) throw new Error("Escolha o dia do mês.");
    await q("update recurring set name = $1, amount_cents = $2, day = $3, category_id = $4, is_subscription = $5 where id = $6", [
      name, Math.abs(amount), day, cat, !!f.get("assinatura"), d.recurring_id,
    ]);
    const open = await q<{ id: number; due_date: string }>(
      "select id, due_date::text from dues where recurring_id = $1 and (id = $3 or (done_at is null and due_date >= date_trunc('month', $2::date)))",
      [d.recurring_id, d.due_date, id],
    );
    for (const o of open) {
      const ym = o.due_date.slice(0, 7);
      const date = `${ym}-${String(Math.min(day, daysInMonth(ym))).padStart(2, "0")}`;
      await q("update dues set name = $1, amount_cents = $2, due_date = $3, category_id = $4 where id = $5", [name, Math.abs(amount), date, cat, o.id]);
    }
  } else {
    await q("update dues set name = $1, amount_cents = $2, due_date = $3, category_id = $4 where id = $5", [
      name, Math.abs(amount), str(f, "data") || d.due_date, cat, id,
    ]);
  }
  done();
}

export async function toggleDue(f: FormData) {
  await requireUser();
  await q("update dues set done_at = case when done_at is null then $2::date else null end where id = $1", [num(f, "id"), today()]);
  done();
}

// Resposta a "este lançamento é desta conta?".
export async function answerMatch(f: FormData) {
  await requireUser();
  const due = num(f, "due");
  const tx = num(f, "tx");
  if (!due || !tx) return;
  if (f.get("sim")) {
    await q(
      `update dues d set done_at = t.date, transaction_id = t.id from transactions t
       where d.id = $1 and t.id = $2 and d.done_at is null and not exists (select 1 from dues o where o.transaction_id = t.id)`,
      [due, tx],
    );
    await q("update transactions t set category_id = d.category_id, status = 'ok' from dues d where t.id = $2 and d.id = $1 and d.transaction_id = t.id and t.category_id is null and d.category_id is not null", [due, tx]);
  } else {
    await q("update dues set not_tx = array_append(not_tx, $2::int) where id = $1 and not ($2::int = any(not_tx))", [due, tx]);
  }
  done();
}

// Pular só este mês (a fixa continua nos próximos) ou desfazer.
export async function skipDue(f: FormData) {
  await requireUser();
  await q("update dues set skipped = not skipped where id = $1 and recurring_id is not null", [num(f, "id")]);
  done();
}

// Apagar: avulsa some; fixa para de repetir (o histórico pago fica).
export async function deleteBill(f: FormData) {
  await requireUser();
  const id = num(f, "id");
  const [d] = await q<{ recurring_id: number | null }>("select recurring_id from dues where id = $1", [id]);
  if (!d) return;
  if (d.recurring_id) {
    await q("update recurring set active = false where id = $1", [d.recurring_id]);
    // Some deste mês em diante; o que já foi ligado a uma transação do extrato fica no histórico.
    await q(
      "delete from dues where recurring_id = $1 and transaction_id is null and (done_at is null or due_date >= date_trunc('month', current_date))",
      [d.recurring_id],
    );
  } else {
    await q("delete from dues where id = $1", [id]);
  }
  done();
}

// ---------- dívidas ----------
export async function addDebt(f: FormData) {
  await requireUser();
  const balance = cents(f, "saldo");
  if (!str(f, "nome") || balance == null) throw new Error("Preencha nome e quanto deve.");
  await q(
    `insert into debts(name, note, balance_cents, original_cents, installments_total, installments_paid, installment_cents, status, kind, rate_pct, late_since)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [str(f, "nome"), str(f, "obs") || null, balance, cents(f, "original") ?? balance, num(f, "parcelas"), num(f, "pagas") ?? 0, cents(f, "parcela"), str(f, "status") || "ativa", str(f, "tipo") || null, percent(f, "juros"), str(f, "atraso") || null],
  );
  done();
}

export async function payInstallment(f: FormData) {
  await requireUser();
  await q(
    `update debts set installments_paid = coalesce(installments_paid, 0) + 1,
       balance_cents = greatest(0, balance_cents - coalesce(installment_cents, 0)),
       status = case when balance_cents - coalesce(installment_cents, 0) <= 0 then 'quitada' else status end
     where id = $1`,
    [num(f, "id")],
  );
  // A parcela costuma estar também em "A pagar" (ex.: "Empréstimo: parcela 5 de 5"). Dá baixa na
  // mais antiga em aberto com o mesmo valor (±3%), perto de hoje e com a 1ª palavra do nome da dívida.
  await q(
    `update dues set done_at = $2::date where id = (
       select d.id from dues d, debts b
       where b.id = $1 and d.direction = 'pay' and d.done_at is null and not d.skipped
         and b.installment_cents > 0 and d.amount_cents between b.installment_cents * 0.97 and b.installment_cents * 1.03
         and d.due_date between $2::date - 45 and $2::date + 45
         and lower(d.name) like lower(regexp_replace(split_part(trim(b.name), ' ', 1), '[^[:alnum:]]', '', 'g')) || '%'
       order by d.due_date limit 1)`,
    [num(f, "id"), today()],
  );
  done();
}

export async function updateDebtBalance(f: FormData) {
  await requireUser();
  const v = cents(f, "saldo");
  if (v == null) return;
  await q("update debts set balance_cents = $1, status = case when $1 = 0 then 'quitada' else status end where id = $2", [v, num(f, "id")]);
  done();
}

// Juros e atraso mudam enquanto a negociação anda.
export async function updateDebtDetails(f: FormData) {
  await requireUser();
  await q("update debts set kind = $1, rate_pct = $2, late_since = $3, status = case when status = 'quitada' then status else $4 end where id = $5", [
    str(f, "tipo") || null, percent(f, "juros"), str(f, "atraso") || null, str(f, "status") || "ativa", num(f, "id"),
  ]);
  done();
}

export async function deleteDebt(f: FormData) {
  await requireUser();
  await q("delete from debts where id = $1", [num(f, "id")]);
  done();
}

// ---------- metas e tags ----------
export async function addGoal(f: FormData) {
  await requireUser();
  const name = str(f, "nome");
  const target = cents(f, "alvo");
  if (!name || !target) throw new Error("Preencha nome e valor da meta.");
  let tagId: number | null = null;
  if (f.get("criar_tag")) {
    const t = await one<{ id: number }>("insert into tags(name) values ($1) on conflict (name) do update set name = excluded.name returning id", [name]);
    tagId = t?.id ?? null;
  }
  await q("insert into goals(name, note, target_cents, saved_cents, monthly_cents, tag_id) values ($1,$2,$3,$4,$5,$6)", [
    name, str(f, "obs") || null, target, cents(f, "guardado") ?? 0, cents(f, "mensal"), tagId,
  ]);
  done();
}

export async function addToGoal(f: FormData) {
  await requireUser();
  const v = cents(f, "valor");
  if (!v) return;
  await q("update goals set saved_cents = greatest(0, saved_cents + $1) where id = $2", [v, num(f, "id")]);
  done();
}

export async function deleteGoal(f: FormData) {
  await requireUser();
  await q("delete from goals where id = $1", [num(f, "id")]);
  done();
}

export async function addTag(f: FormData) {
  await requireUser();
  if (str(f, "nome")) await q("insert into tags(name) values ($1) on conflict do nothing", [str(f, "nome")]);
  done();
}

export type TagResult = { message: string } | null;

// As transações e metas apontam para o id, então acompanham o nome novo. null = deu certo.
export async function renameTag(_: TagResult, f: FormData): Promise<TagResult> {
  await requireUser();
  const id = num(f, "id");
  const name = str(f, "nome").replace(/^#+/, "").trim();
  if (!id) return null;
  if (!name) return { message: "Escreva um nome para a tag." };
  const taken = { message: `Já existe uma tag chamada “${name}”. Escolha outro nome.` };
  if (await one("select 1 as x from tags where lower(name) = lower($1) and id <> $2", [name, id])) return taken;
  await q("update tags set name = $1 where id = $2", [name, id]);
  done();
  return null;
}

// O banco tira a tag das transações e metas (on delete set null); nada mais é apagado.
export async function deleteTag(f: FormData) {
  await requireUser();
  await q("delete from tags where id = $1", [num(f, "id")]);
  done();
}

// ---------- configurações ----------
// Salva todos os limites da tela de uma vez.
export async function updateBudgets(f: FormData) {
  await requireUser();
  const names = [...f.keys()].filter((k) => /^orcamento_\d+$/.test(k));
  if (!names.length) return;
  await q(
    "update categories c set budget_cents = v.cents from unnest($1::int[], $2::int[]) as v(id, cents) where c.id = v.id",
    [names.map((k) => Number(k.slice(10))), names.map((k) => cents(f, k))],
  );
  done();
}

export async function addCategory(f: FormData) {
  await requireUser();
  if (!str(f, "nome")) return;
  await q("insert into categories(name, kind, budget_cents) values ($1,$2,$3) on conflict do nothing", [str(f, "nome"), str(f, "tipo") || "out", cents(f, "orcamento")]);
  done();
}

export async function updateAccount(f: FormData) {
  await requireUser();
  const kind = ["corrente", "reserva", "investimento", "beneficio", "credito"].includes(str(f, "tipo")) ? str(f, "tipo") : null;
  await q("update accounts set name = $1, opening_cents = $2, kind = coalesce($4, kind) where id = $3", [str(f, "nome"), cents(f, "inicial") ?? 0, num(f, "id"), kind]);
  done();
}

export async function addAccount(f: FormData) {
  await requireUser();
  if (!str(f, "nome")) return;
  await q("insert into accounts(name, holder, kind, opening_cents) values ($1,$2,$3,$4)", [str(f, "nome"), str(f, "titular") || "PF", str(f, "tipo") || "corrente", cents(f, "inicial") ?? 0]);
  done();
}

// ---------- Pluggy (Open Finance) ----------
export type SyncResult = { ok: boolean; message: string } | null;

function monthsAgo(n: number) {
  const [y, m, d] = today().split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 - n, d)).toISOString().slice(0, 10);
}

// Mais histórico de uma conta já ligada ao banco.
export async function pullMoreHistory(_: unknown, f: FormData): Promise<SyncResult> {
  await requireUser();
  const months = Math.min(12, Math.max(1, num(f, "meses") ?? 12));
  try {
    const r = await pullHistory(num(f, "conta") ?? 0, monthsAgo(months));
    if (!r) return { ok: false, message: "Essa conta não está ligada a um banco. Ligue em Ajustes › Bancos conectados." };
    done();
    if (!r.first) return { ok: true, message: "O banco não entregou nenhuma transação desse período." };
    const since = r.first.split("-").reverse().join("/");
    const news = r.added ? `${r.added} ${r.added === 1 ? "transação nova" : "transações novas"}.` : "Nada novo: você já tinha tudo.";
    return { ok: true, message: `${news} A mais antiga que o banco entregou é de ${since}.` };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

export async function addPluggyItem(_: unknown, f: FormData): Promise<SyncResult> {
  await requireUser();
  if (!(await pluggyConfigured())) return { ok: false, message: "Antes, cole as chaves da Pluggy." };
  const itemId = str(f, "item").replace(/[^0-9a-f-]/gi, "");
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(itemId)) return { ok: false, message: "Esse itemId não parece certo. Copie o código inteiro, no formato 1a2b3c4d-5e6f-…" };
  const months = Math.min(12, Math.max(1, num(f, "meses") ?? 3));
  const from = monthsAgo(months);
  await q(
    "insert into pluggy_items(item_id, label, history_from) values ($1,$2,$3) on conflict (item_id) do update set label = excluded.label, history_from = excluded.history_from",
    [itemId, str(f, "nome") || "Banco", from],
  );
  const r = await syncItem(itemId);
  // Código errado não vira um banco com erro na lista.
  if (!r.ok) await q("delete from pluggy_items i where item_id = $1 and not exists (select 1 from pluggy_accounts a where a.item_id = i.item_id)", [itemId]);
  done();
  return { ok: r.ok, message: r.message };
}

// Liga uma conta da Pluggy a uma conta do app (ou cria uma nova, ou ignora).
export async function linkPluggyAccount(f: FormData) {
  await requireUser();
  const id = str(f, "pluggy");
  const target = str(f, "destino");
  const [pa] = await q<{ item_id: string; name: string; type: string; tax_number: string | null }>(
    "select item_id, name, type, tax_number from pluggy_accounts where id = $1",
    [id],
  );
  if (!pa) return;
  if (target === "ignorar") {
    await q("update pluggy_accounts set ignored = true, account_id = null where id = $1", [id]);
  } else {
    let accountId = Number(target);
    if (target === "nova") {
      const holder = (pa.tax_number ?? "").replace(/\D/g, "").length === 14 ? "PJ" : "PF";
      const [a] = await q<{ id: number }>("insert into accounts(name, holder, kind) values ($1,$2,$3) returning id", [
        pa.name, holder, pa.type === "CREDIT" ? "credito" : "corrente",
      ]);
      accountId = a.id;
    }
    if (!accountId) return;
    // Uma conta do app só recebe dados de uma conta da Pluggy.
    await q("update pluggy_accounts set account_id = null where account_id = $1 and id <> $2", [accountId, id]);
    await q("update pluggy_accounts set account_id = $1, ignored = false, synced_at = null where id = $2", [accountId, id]);
  }
  await syncItem(pa.item_id);
  done();
}

export async function syncNow(): Promise<SyncResult> {
  await requireUser();
  const r = await syncAll();
  if (!r.length) return { ok: false, message: "Nenhuma conexão cadastrada." };
  const messages = r.map((x) => x.message);
  let ok = r.every((x) => x.ok);
  try {
    const n = await fixDates();
    if (n) messages.push(`${n} ${n === 1 ? "data corrigida" : "datas corrigidas"}.`);
  } catch (e) {
    ok = false;
    messages.push(`Não consegui conferir as datas antigas: ${(e as Error).message}`);
  }
  done();
  return { ok, message: messages.join(" ") };
}

export async function removePluggyItem(f: FormData) {
  await requireUser();
  await q("delete from pluggy_items where item_id = $1", [str(f, "item")]);
  done();
}

// Recalcula os palpites de categoria do que ainda não foi revisado (sem mexer no que você já confirmou).
export async function guessNow() {
  await requireUser();
  await q("update transactions set category_id = null, guess_source = null where status = 'review' and guess_source is not null");
  await guessPending();
  done();
}

// Aceita de uma vez todos os palpites. O que ficou sem palpite continua esperando.
export async function confirmGuesses() {
  await requireUser();
  await q("update transactions set status = 'ok', guess_source = null where status = 'review' and category_id is not null and guess_source is not null");
  done();
}

// Confirma de uma vez vários lançamentos para o mesmo destinatário.
export async function confirmGroup(f: FormData) {
  await requireUser();
  const ids = String(f.get("ids") ?? "").split(",").map(Number).filter(Boolean);
  const category = await pickCategory(f, "categoria", Math.sign(num(f, "sinal") ?? -1));
  if (!ids.length || !category) return;
  await q("update transactions set category_id = $1, status = 'ok', guess_source = null where id = any($2::int[]) and status = 'review'", [category, ids]);
  const pattern = normalize(str(f, "padrao"));
  if (f.get("lembrar") && pattern.length >= 3) {
    await q("insert into rules(pattern, category_id) values ($1,$2) on conflict (pattern) do update set category_id = excluded.category_id", [pattern, category]);
  }
  done();
}

export async function renameCategory(f: FormData) {
  await requireUser();
  const id = num(f, "id");
  const name = str(f, "nome");
  if (!id || !name) return;
  await q("update categories set name = $1 where id = $2", [name, id]);
  done();
}

// Nome seu para o lançamento; vazio volta a mostrar o texto do banco.
export async function renameTransaction(f: FormData) {
  await requireUser();
  const id = num(f, "id");
  if (!id) return;
  await q("update transactions set title = $1 where id = $2", [str(f, "titulo") || null, id]);
  done();
}

// ---------- perguntas ----------
export async function askQuestion(question: string, prev: Query | null): Promise<Answer> {
  await requireUser();
  return answer(String(question).slice(0, 200), prev);
}

// ---------- consultor ----------
export async function answerProposal(id: number, accept: boolean) {
  await requireUser();
  await decideProposal(Number(id), accept === true);
  done();
}

export async function deleteConversation(f: FormData) {
  await requireUser();
  await q("delete from advisor_conversations where id = $1", [num(f, "id")]);
  done();
  redirect("/consultor");
}

export async function savePlan(f: FormData) {
  await requireUser();
  await setSetting("plano", str(f, "plano").slice(0, 1500) || null);
  done();
}

export async function saveAiSettings(f: FormData) {
  await requireUser();
  const limit = Number(str(f, "limite").replace(",", "."));
  if (!Number.isFinite(limit) || limit < 0 || limit > 200) throw new Error("O limite precisa ficar entre 0 e 200 dólares.");
  await setSetting("ia_limite_usd", String(limit));
  await setSetting("ia_categorias", f.get("categorias") ? "sim" : null);
  done();
}

// ---------- perfil e chaves ----------
export async function saveProfile(f: FormData) {
  await requireUser();
  await Promise.all([
    setSetting("nome", str(f, "nome").slice(0, 40) || null),
    setSetting("pj", toPj(str(f, "pj"))),
  ]);
  done();
}

export async function savePluggyKeys(_: unknown, f: FormData): Promise<SyncResult> {
  await requireUser();
  const id = str(f, "client_id"), secret = str(f, "client_secret");
  if (!id || !secret) return { ok: false, message: "Cole os dois códigos." };
  try {
    await pluggyLogin(id, secret);
  } catch (e) {
    return { ok: false, message: (e as Error).name === "TimeoutError" ? "A Pluggy demorou para responder. Tente de novo." : (e as Error).message };
  }
  await setSecret("pluggy_client_id", id);
  await setSecret("pluggy_client_secret", secret);
  await setSetting("pluggy_desde", today());
  done();
  return { ok: true, message: "Chaves conferidas e guardadas." };
}

export async function saveAiKey(_: unknown, f: FormData): Promise<SyncResult> {
  await requireUser();
  const key = str(f, "chave");
  if (!key) return { ok: false, message: "Cole a chave." };
  try {
    // Listar modelos não gasta créditos: serve só para conferir a chave.
    await new Anthropic({ apiKey: key, timeout: 15000, maxRetries: 1 }).models.list({ limit: 1 });
  } catch (e) {
    const refused = e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError;
    return { ok: false, message: refused ? "Essa chave não foi aceita. Confira se copiou inteira." : "Não deu para conferir a chave agora. Tente de novo." };
  }
  await setSecret("anthropic_api_key", key);
  done();
  return { ok: true, message: "Chave conferida e guardada." };
}

// A tela não é recarregada aqui: a chave precisa continuar visível para ser copiada.
export async function createClaudeKey(): Promise<{ key: string }> {
  await requireUser();
  return { key: await newClaudeKey() };
}
export async function disconnectClaude() {
  await requireUser();
  await removeClaudeKey();
  done();
}

export type UpdateResult = { ok: boolean; message: string; badKey?: boolean } | null;
export async function updateNow(_: unknown, f: FormData): Promise<UpdateResult> {
  await requireUser();
  return applyUpdate(str(f, "chave") || undefined);
}

export async function dismissUpdate(f: FormData) {
  await requireUser();
  await setSetting("versao_dispensada", str(f, "versao").slice(0, 20) || null);
  done();
}

// ---------- primeiros passos ----------
export async function startProfile(f: FormData) {
  await requireUser();
  await Promise.all([saveProfile(f), applyPj(toPj(str(f, "pj")))]);
  await setSetting("onboarding", "2");
  redirect("/comecar?p=2");
}

export async function startCategories(f: FormData) {
  await requireUser();
  const keep = new Set(f.getAll("cat").map(String));
  await applyCategories(new Set(OUT_CATEGORIES.map((c) => c.key).filter((k) => keep.has(k))));
  // Categoria que voltou nasce com o nome de fábrica: acerta de novo conforme a pessoa ter PJ ou não.
  await applyPj((await getProfile()).pj);
  await setSetting("onboarding", "3");
  done();
  redirect("/comecar?p=3");
}

// Cria uma conta no app para cada conta do banco que a pessoa marcou e busca as transações.
export async function bringAccounts(_: unknown, f: FormData): Promise<SyncResult> {
  await requireUser();
  const picked = new Set(f.getAll("conta").map(String));
  const found = await q<{ id: string; item_id: string; name: string | null; label: string | null; type: string; tax_number: string | null }>(
    `select p.id, p.item_id, p.name, i.label, p.type, p.tax_number from pluggy_accounts p join pluggy_items i on i.item_id = p.item_id
     where p.account_id is null and not p.ignored order by p.type, p.name`,
  );
  const used = new Set((await q<{ name: string }>("select name from accounts")).map((a) => a.name));
  for (const p of found) {
    if (!picked.has(p.id)) {
      await q("update pluggy_accounts set ignored = true where id = $1", [p.id]);
      continue;
    }
    const pj = (p.tax_number ?? "").replace(/\D/g, "").length === 14;
    let name = `${p.label || "Banco"}${p.type === "CREDIT" ? " cartão" : ""}${pj ? " PJ" : ""}`;
    if (used.has(name)) name = `${name} ${p.name ?? ""}`.trim();
    used.add(name);
    const [a] = await q<{ id: number }>("insert into accounts(name, holder, kind) values ($1,$2,$3) returning id", [name, pj ? "PJ" : "PF", p.type === "CREDIT" ? "credito" : "corrente"]);
    await q("update pluggy_accounts set account_id = $1, synced_at = null where id = $2", [a.id, p.id]);
  }
  const reports = [];
  for (const item of new Set(found.map((p) => p.item_id))) reports.push(await syncItem(item));
  done();
  return { ok: reports.every((r) => r.ok), message: reports.map((r) => r.message).join(" ") };
}

export async function finishOnboarding() {
  await requireUser();
  await setSetting("onboarding", "feito");
  done();
  redirect("/");
}
