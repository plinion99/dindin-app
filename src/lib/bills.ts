import "server-only";
import { q } from "./db";
import { daysInMonth, monthOf, today } from "./money";

type Bill = {
  name: string; direction: "pay" | "receive"; cents: number; categoryId: number | null;
  date?: string;            // uma vez só
  day?: number;             // todo mês
  startMonth?: string;      // primeiro mês da fixa (AAAA-MM); sem isso, o mês atual
  subscription?: boolean;
};

// Cria uma conta a pagar ou a receber. Usado pelo formulário e pelas propostas do consultor.
export async function createBill(b: Bill) {
  const amount = Math.abs(b.cents);
  if (b.day) {
    const t = today();
    const ym = monthOf(t);
    const start = b.startMonth && b.startMonth > ym ? b.startMonth : ym;
    // Os vencimentos só nascem a partir do mês de created_at (ver ensureDues).
    const [r] = await q<{ id: number }>(
      `insert into recurring(name, direction, amount_cents, day, category_id, is_subscription, created_at)
       values ($1,$2,$3,$4,$5,$6, case when $7::text is null then now() else $7::timestamptz end) returning id`,
      [b.name, b.direction, amount, b.day, b.categoryId, !!b.subscription, start > ym ? `${start}-02T12:00:00Z` : null],
    );
    if (start > ym) return;
    // Se o dia já passou neste mês, o deste mês conta como já resolvido (dá para desmarcar).
    const date = `${ym}-${String(Math.min(b.day, daysInMonth(ym))).padStart(2, "0")}`;
    await q(
      `insert into dues(recurring_id, name, direction, amount_cents, due_date, category_id, done_at)
       values ($1,$2,$3,$4,$5,$6,$7) on conflict do nothing`,
      [r.id, b.name, b.direction, amount, date, b.categoryId, date < t ? t : null],
    );
  } else {
    await q("insert into dues(name, direction, amount_cents, due_date, category_id) values ($1,$2,$3,$4,$5)", [
      b.name, b.direction, amount, b.date, b.categoryId,
    ]);
  }
}
