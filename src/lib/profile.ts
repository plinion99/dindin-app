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
export const needsOnboarding = async () => (await onboardingStep()) !== null;

// Em que passo a pessoa está (1 = ainda não começou), ou null se já terminou.
export async function onboardingStep(): Promise<number | null> {
  const state = await getSetting("onboarding");
  if (state === "feito") return null;
  // Versões antigas guardavam só "andamento", depois de salvar o nome.
  if (state) return Number(state) || 2;
  return (await one("select 1 from accounts limit 1")) ? null : 1;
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

// Cada consulta é uma ida ao banco, que pode estar longe: tudo vai em poucas, e não uma por categoria.
export async function applyCategories(keep: Set<string>) {
  const list = JSON.stringify(OUT_CATEGORIES.map((c, sort) => ({ key: c.key, sort, keep: keep.has(c.key) })));
  const picked = "jsonb_to_recordset($1::text::jsonb) as p(key text, sort int, keep boolean)";
  await Promise.all([
    q(
      `insert into categories(name, key, kind, sort) select p.key, p.key, 'out', p.sort from ${picked}
       where p.keep and not exists (select 1 from categories c where c.key = p.key or c.name = p.key) on conflict (name) do nothing`,
      [list],
    ),
    q(`delete from categories c using ${picked} where not p.keep and c.key = p.key and c.kind = 'out' and ${UNUSED}`, [list]),
  ]);
}

// Sem PJ, os nomes que falam de PJ viram nomes comuns e as categorias de freela saem.
export async function applyPj(pj: Pj) {
  const has = pj !== "nao";
  await Promise.all([
    ...[["Contrato PJ", "Salário"], ["Impostos e PJ", "Impostos e taxas"]].map(([key, plain]) =>
      q(
        `update categories set name = $2 where key = $1 and name = $3 and not exists (select 1 from categories where name = $2)`,
        has ? [key, key, plain] : [key, plain, key],
      ),
    ),
    has
      ? q(
          `insert into categories(name, key, kind, sort) select p.key, p.key, 'in', p.sort
           from (values ('Freela pontual', 13), ('Freela recorrente', 14)) p(key, sort)
           where not exists (select 1 from categories c where c.key = p.key or c.name = p.key) on conflict (name) do nothing`,
        )
      : q(`delete from categories c where c.key in ('Freela pontual', 'Freela recorrente') and ${UNUSED}`),
  ]);
}
