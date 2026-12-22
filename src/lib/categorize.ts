import "server-only";
import { q } from "./db";

// Normaliza a descrição do banco: maiúsculas, sem acento, sem números e datas.
export function normalize(desc: string) {
  return desc
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[0-9/.:\-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Sugestão de padrão para uma regra: o nome da loja ou da pessoa.
// O Nubank escreve "Tipo da operação - NOME", então o nome vem depois do traço.
// "IFOOD *PIZZARIA" vira "IFOOD": o que vem depois do * muda a cada compra.
const FILLER = ["PIX", "COMPRA", "DEBITO", "CREDITO", "NO", "NA", "DE", "DO", "DA", "PELO", "PELA", "TRANSFERENCIA", "ENVIADA", "RECEBIDA", "PAGAMENTO", "LTDA", "ME", "SA", "EIRELI"];
export function suggestPattern(desc: string) {
  const parts = desc.split(/ - |\|/);
  const base = (parts.length > 1 ? parts.slice(1).join(" ") : parts[0]).split("*")[0];
  const words = normalize(base)
    .replace(/[^A-Z ]/g, " ")
    .split(" ")
    .filter((w) => w.length > 1 && !FILLER.includes(w));
  return words.slice(0, 2).join(" ");
}

// Lê as regras uma vez e devolve quem confere cada descrição.
export async function ruleMatcher() {
  const rules = await q<{ pattern: string; category_id: number }>(
    "select pattern, category_id from rules order by length(pattern) desc",
  );
  return (desc: string): number | null => {
    const n = normalize(desc);
    return rules.find((r) => n.includes(r.pattern))?.category_id ?? null;
  };
}
export const ruleFor = async (desc: string) => (await ruleMatcher())(desc);

// Liga a transação a um vencimento aberto parecido (±6 dias, valor ±3%).
export async function matchDue(txId: number, date: string, amount: number) {
  const direction = amount > 0 ? "receive" : "pay";
  const abs = Math.abs(amount);
  const [due] = await q<{ id: number; category_id: number | null }>(
    `select id, category_id from dues
     where done_at is null and not skipped and direction = $1 and abs(due_date - $2::date) <= 6
       and amount_cents between $3 and $4
     order by abs(due_date - $2::date) limit 1`,
    [direction, date, Math.floor(abs * 0.97), Math.ceil(abs * 1.03)],
  );
  if (!due) return false;
  await q("update dues set done_at = $1, transaction_id = $2 where id = $3", [date, txId, due.id]);
  if (due.category_id) {
    await q("update transactions set category_id = $1, status = 'ok' where id = $2 and category_id is null", [due.category_id, txId]);
  }
  return true;
}
