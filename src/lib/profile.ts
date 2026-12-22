import "server-only";
import { one, q } from "./db";
import { getSetting } from "./settings";

export const PJ = [
  ["nao", "Não"],
  ["simples", "Sim, no Simples"],
  ["mei", "Sim, sou MEI"],
  ["outro", "Sim, em outro regime"],
] as const;
export type Pj = (typeof PJ)[number][0];
export const toPj = (v: string): Pj => PJ.find(([k]) => k === v)?.[0] ?? "nao";

export async function getProfile(): Promise<{ name: string | null; pj: Pj }> {
  const [name, pj, legacy] = await Promise.all([
    getSetting("nome"),
    getSetting("pj"),
    one<{ n: number }>("select count(*)::int n from accounts where holder = 'PJ'"),
  ]);
  // Bancos criados antes do onboarding não têm a resposta: vale a existência de conta PJ.
  return { name, pj: pj ? toPj(pj) : legacy?.n ? "simples" : "nao" };
}

// Quem já tem contas e nunca passou pelo onboarding já usava o app: segue direto.
export async function needsOnboarding() {
  const state = await getSetting("onboarding");
  if (state) return state !== "feito";
  return !(await one("select 1 from accounts limit 1"));
}

// Categorias de fábrica. key é o nome que os palpites procuram; o nome mostrado pode mudar.
// As que não estão aqui (Outras entradas, Transferência própria...) o app precisa ter sempre.
export const OUT_CATEGORIES: { key: string; name?: string; hint: string }[] = [
  { key: "Moradia", hint: "aluguel, luz, internet" },
  { key: "Mercado", hint: "compras de casa" },
  { key: "Delivery", hint: "iFood e afins" },
  { key: "Comer fora", hint: "restaurante, café" },
  { key: "Transporte", hint: "Uber, gasolina, passagem" },
  { key: "Saúde", hint: "farmácia, plano, academia" },
  { key: "Compras", hint: "roupa, eletrônico, loja online" },
  { key: "Assinaturas", hint: "streaming, aplicativos" },
  { key: "Lazer", hint: "cinema, viagem, jogos" },
  { key: "Educação", hint: "curso, livro, escola" },
  { key: "Dívidas", hint: "empréstimo, juros, parcelas" },
  { key: "Impostos e PJ", hint: "impostos, contador, taxas" },
];

export async function chosenCategories() {
  return new Set((await q<{ key: string }>("select coalesce(key, name) as key from categories where kind = 'out'")).map((c) => c.key));
}

// Só mexe no que é de fábrica e nunca apaga categoria que já tem uso.
const UNUSED = `not exists (select 1 from transactions t where t.category_id = c.id)
  and not exists (select 1 from rules r where r.category_id = c.id)`;

export async function applyCategories(keep: Set<string>) {
  for (const [i, c] of OUT_CATEGORIES.entries()) {
    if (keep.has(c.key)) {
      await q(
        `insert into categories(name, key, kind, sort) select $1, $1, 'out', $2
         where not exists (select 1 from categories where key = $1 or name = $1) on conflict (name) do nothing`,
        [c.key, i],
      );
    } else await q(`delete from categories c where c.key = $1 and c.kind = 'out' and ${UNUSED}`, [c.key]);
  }
}

// Sem PJ, os nomes que falam de PJ viram nomes comuns e as categorias de freela saem.
export async function applyPj(pj: Pj) {
  const has = pj !== "nao";
  for (const [key, plain] of [["Contrato PJ", "Salário"], ["Impostos e PJ", "Impostos e taxas"]]) {
    await q(
      `update categories set name = $2 where key = $1 and name = $3 and not exists (select 1 from categories where name = $2)`,
      has ? [key, key, plain] : [key, plain, key],
    );
  }
  for (const [i, key] of ["Freela pontual", "Freela recorrente"].entries()) {
    if (has) {
      await q(
        `insert into categories(name, key, kind, sort) select $1, $1, 'in', $2
         where not exists (select 1 from categories where key = $1 or name = $1)`,
        [key, 13 + i],
      );
    } else await q(`delete from categories c where c.key = $1 and ${UNUSED}`, [key]);
  }
}
