import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { one, q } from "./db";
import { dueMatches, getAccounts, getDebts, getGoals, budgetUsage, searchTotals } from "./data";
import { isCompany } from "./guess";
import { monthFlow } from "./reports";
import { createBill } from "./bills";
import { getSetting, setSetting } from "./settings";
import { NOT_TRANSFER, WHO, searchWhere } from "./txsql";
import { addMonths, dayMonth, daysInMonth, fmt, monthLong, monthOf, today } from "./money";
import { monthRange, simulate, type Event, type Flow, type PlanBase, type Scenario, type ScenarioResult } from "./plan";

// O que o consultor enxerga e pode propor. Nenhuma ferramenta grava nos seus dados:
// as de "propor" criam um cartão, e quem grava é a ação de Confirmar (applyProposal).

type Input = Record<string, unknown>;
type Tool = Anthropic.Beta.Messages.BetaTool;
export class ToolError extends Error {}

const reais = (c: number) => Math.round(c) / 100;
const toCents = (v: number) => Math.round(v * 100);

// ---------- leitura dos parâmetros ----------
function str(i: Input, k: string, max = 200): string | undefined {
  const v = i[k];
  if (v == null || v === "") return undefined;
  if (typeof v !== "string") throw new ToolError(`${k} precisa ser texto.`);
  return v.trim().slice(0, max);
}
function num(i: Input, k: string, min: number, max: number): number | undefined {
  const v = i[k];
  if (v == null) return undefined;
  if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) throw new ToolError(`${k} precisa ser um número entre ${min} e ${max}.`);
  return v;
}
function int(i: Input, k: string, min: number, max: number) {
  const v = num(i, k, min, max);
  if (v != null && !Number.isInteger(v)) throw new ToolError(`${k} precisa ser inteiro.`);
  return v;
}
function pick<T extends string>(i: Input, k: string, opts: readonly T[]): T | undefined {
  const v = str(i, k);
  if (v === undefined) return undefined;
  if (!opts.includes(v as T)) throw new ToolError(`${k} precisa ser um destes: ${opts.join(", ")}.`);
  return v as T;
}
function date(i: Input, k: string) {
  const v = str(i, k);
  if (v === undefined) return undefined;
  if (!/^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(v) || Number(v.slice(8)) < 1 || Number(v.slice(8)) > daysInMonth(v.slice(0, 7))) throw new ToolError(`${k} precisa ser uma data AAAA-MM-DD.`);
  return v;
}
function month(i: Input, k: string) {
  const v = str(i, k);
  if (v === undefined) return undefined;
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(v)) throw new ToolError(`${k} precisa ser um mês AAAA-MM.`);
  return v;
}
function need<T>(v: T | undefined, k: string): T {
  if (v === undefined) throw new ToolError(`Faltou informar ${k}.`);
  return v;
}

// ---------- definição ----------
const S = (description: string) => ({ type: "string", description });
const N = (description: string) => ({ type: "number", description });
const I = (description: string) => ({ type: "integer", description });
const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object" as const, properties, required, additionalProperties: false });

export const TOOLS: Tool[] = [
  {
    name: "panorama",
    description: "Retrato atual das finanças: saldos, entradas e saídas dos últimos meses, gasto variável médio, contas fixas, vencimentos e recebimentos dos próximos 90 dias, dívidas (com id), metas, orçamentos e o plano combinado. Chame no começo da conversa e de novo depois que a pessoa confirmar ou mudar algo.",
    input_schema: obj({}),
  },
  {
    name: "gastos_por_categoria",
    description: "Quanto saiu por categoria em cada mês, sem transferências entre contas próprias. Use para achar onde dá para cortar.",
    input_schema: obj({ meses: I("Quantos meses olhar, contando o atual (1 a 12). Padrão 4.") }),
  },
  {
    name: "grafico_gastos",
    description: "Mostra à pessoa um gráfico de barras dos gastos por categoria, mês a mês, e devolve os números. Use quando a conversa for sobre onde cortar, como os gastos mudaram, ou quando pedirem para ver num gráfico. Não repita os números todos no texto.",
    input_schema: obj({
      meses: I("Quantos meses, contando o atual (2 a 6). Padrão 4."),
      categorias: { type: "array", items: { type: "string" }, description: "De 1 a 6 nomes de categorias. Sem isso, as 6 com maior gasto." },
    }),
  },
  {
    name: "buscar_lancamentos",
    description: "Lista lançamentos do extrato (até 40, do mais recente) e o total do que foi encontrado. Pessoas físicas aparecem sem nome.",
    input_schema: obj({
      texto: S("Palavras da loja, descrição, categoria ou tag. Opcional."),
      de: S("Data inicial AAAA-MM-DD. Opcional."),
      ate: S("Data final AAAA-MM-DD. Opcional."),
      tipo: { type: "string", enum: ["saidas", "entradas", "todos"], description: "Padrão: saidas." },
    }),
  },
  {
    name: "simular",
    description: "Calcula o saldo das contas correntes mês a mês em até 4 cenários, partindo do saldo de hoje. A base já inclui as contas fixas e os recebimentos cadastrados e o gasto variável médio. NÃO inclui parcelas de dívidas nem renda que não está cadastrada: coloque nos eventos. A pessoa vê o resultado num gráfico de linhas (saldo e dívida mês a mês) com tabela, então não repita os números todos. Use sempre que a resposta depender de conta.",
    input_schema: obj({
      meses: I("Quantos meses simular, contando o atual (2 a 18)."),
      grafico: { type: "string", enum: ["saldo", "divida"], description: "Qual gráfico abre primeiro: o saldo das contas ou a dívida diminuindo. Padrão: saldo." },
      cenarios: {
        type: "array", description: "De 1 a 4 cenários para comparar.",
        items: obj({
          nome: S("Nome curto, até 4 palavras. Ex.: Quitar condomínio já."),
          gasto_variavel_mes: N("Só se o cenário muda o gasto variável: total por mês em reais."),
          eventos: {
            type: "array", description: "O que este cenário tem além da base.",
            items: obj({
              descricao: S("Ex.: Bônus, Parcela do acordo."),
              mes: S("Primeiro mês, AAAA-MM."),
              dia: I("Dia do mês. Sem ele, saídas contam no dia 1 e entradas no último dia."),
              valor: N("Em reais. Positivo entra, negativo sai."),
              repetir: I("Por quantos meses seguidos. Padrão 1."),
              divida_id: I("Id da dívida que este pagamento abate. Opcional."),
            }, ["descricao", "mes", "valor"]),
          },
        }, ["nome", "eventos"]),
      },
    }, ["meses", "cenarios"]),
  },
  {
    name: "propor_conta",
    description: "Prepara uma conta a pagar ou um recebimento (uma vez ou todo mês). Vira um cartão com botão Confirmar; nada é gravado antes disso. Use quando a pessoa contar sobre dinheiro que vai entrar ou sair.",
    input_schema: obj({
      nome: S("Ex.: Bônus de meta, Salário."),
      direcao: { type: "string", enum: ["receber", "pagar"] },
      valor: N("Em reais, positivo."),
      repete: { type: "string", enum: ["uma_vez", "todo_mes"] },
      data: S("AAAA-MM-DD, quando for uma vez."),
      dia: I("Dia do mês, quando for todo mês. 31 = último dia."),
      primeiro_mes: S("AAAA-MM, quando for todo mês. Se o deste mês já foi pago ou recebido, use o mês que vem."),
      categoria: S("Nome de uma categoria existente. Opcional."),
    }, ["nome", "direcao", "valor", "repete"]),
  },
  {
    name: "propor_divida",
    description: "Prepara o cadastro de uma dívida nova ou, com divida_id, a atualização de uma existente. Vira um cartão com botão Confirmar. Não invente juros nem valores: deixe de fora o que a pessoa não souber.",
    input_schema: obj({
      divida_id: I("Só para atualizar uma dívida existente."),
      nome: S("Ex.: Condomínio."),
      tipo: { type: "string", enum: ["cartao", "emprestimo", "condominio", "outro"] },
      saldo: N("Quanto deve hoje, em reais."),
      juros_mes: N("Juros em % ao mês, se souber. Ex.: 2.5."),
      atrasada_desde: S("AAAA-MM-DD, se souber."),
      situacao: { type: "string", enum: ["ativa", "negociando", "quitada"] },
      parcelas_total: I("Número de parcelas do acordo."),
      valor_parcela: N("Valor de cada parcela, em reais."),
      observacao: S("Detalhe curto. Opcional."),
    }),
  },
  {
    name: "propor_plano",
    description: "Prepara o texto do plano combinado, que substitui o anterior e fica disponível nas próximas conversas. Use só quando a pessoa tiver escolhido um caminho.",
    input_schema: obj({ texto: S("O plano inteiro em até 1200 caracteres: decisão, passos com datas e valores, e o que foi assumido.") }, ["texto"]),
  },
];

export const STATUS: Record<string, string> = {
  panorama: "Olhando suas contas",
  gastos_por_categoria: "Vendo seus gastos",
  grafico_gastos: "Montando o gráfico",
  buscar_lancamentos: "Procurando no extrato",
  simular: "Fazendo as contas",
  propor_conta: "Preparando o lançamento",
  propor_divida: "Preparando a dívida",
  propor_plano: "Escrevendo o plano",
};

// ---------- cartões mostrados na conversa ----------
export type ScenarioCard = { kind: "cenarios"; results: ScenarioResult[]; warn: string[]; start: { balance: number; debt: number }; view: "saldo" | "divida" };
export type SpendCard = { kind: "gastos"; months: string[]; current: string; cats: { name: string; vals: number[] }[] };
export type ProposalCard = { kind: "proposta"; id: number; title: string; lines: string[]; status: string };
export type VisualCard = ScenarioCard | SpendCard;
export type Card = VisualCard | ProposalCard;
type Out = { result: unknown; card?: Card };

export async function runTool(name: string, raw: unknown, conversationId: number): Promise<Out> {
  const i = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Input;
  switch (name) {
    case "panorama": return { result: await panorama() };
    case "gastos_por_categoria": return { result: await byCategory(int(i, "meses", 1, 12) ?? 4) };
    case "grafico_gastos": return spendChart(i);
    case "buscar_lancamentos": return { result: await search(i) };
    case "simular": return runSimulation(i);
    case "propor_conta": return propose(conversationId, "conta", await parseBill(i));
    case "propor_divida": return propose(conversationId, "divida", await parseDebt(i));
    case "propor_plano": return propose(conversationId, "plano", { texto: need(str(i, "texto", 1500), "texto") });
    default: throw new ToolError(`Ferramenta desconhecida: ${name}`);
  }
}

// ---------- leitura ----------
// Gasto variável por dia nas contas correntes, últimos 90 dias. Ficam fora transferências, pagamentos
// de dívidas e o que já é conta fixa (senão contaria duas vezes na simulação).
async function variablePerDay() {
  const r = await one<{ v: number; first: string | null }>(
    `select coalesce(-sum(t.amount_cents) filter (where t.amount_cents < 0 and ${NOT_TRANSFER} and coalesce(c.key, '') <> 'Dívidas'
         and not exists (select 1 from dues d where d.transaction_id = t.id)
         and not exists (select 1 from recurring r where r.active and r.direction = 'pay' and r.category_id = t.category_id
           and abs(-t.amount_cents - r.amount_cents) <= r.amount_cents * 0.1)), 0)::float8 v, min(t.date)::text first
     from transactions t join accounts a on a.id = t.account_id and a.kind = 'corrente'
     left join categories c on c.id = t.category_id where t.date > $1::date - 90 and t.date <= $1::date`,
    [today()],
  );
  if (!r?.first) return 0;
  const days = Math.round((Date.parse(today()) - Date.parse(r.first)) / 864e5) + 1;
  return r.v / Math.max(1, days);
}

type DueRow = { recurring_id: number | null; name: string; direction: string; amount_cents: number; d: string; open: boolean };
// Vencimentos e recebimentos em aberto nos meses pedidos, incluindo os das fixas que ainda não nasceram.
async function flowsFor(months: string[]): Promise<Flow[]> {
  const dues = await q<DueRow>(
    `select recurring_id, name, direction, amount_cents, due_date::text d, (done_at is null and not skipped) as open
     from dues where to_char(due_date, 'YYYY-MM') between $1 and $2`,
    [months[0], months[months.length - 1]],
  );
  const recs = await q<{ id: number; name: string; direction: string; amount_cents: number; day: number; start: string }>(
    "select id, name, direction, amount_cents, day, to_char(created_at, 'YYYY-MM') as start from recurring where active",
  );
  const sign = (dir: string, c: number) => (dir === "receive" ? c : -c);
  const out: Flow[] = dues.filter((d) => d.open).map((d) => ({ name: d.name, date: d.d, cents: sign(d.direction, d.amount_cents) }));
  for (const ym of months) for (const r of recs) {
    if (r.start > ym || dues.some((d) => d.recurring_id === r.id && d.d.startsWith(ym))) continue;
    out.push({ name: r.name, date: `${ym}-${String(Math.min(r.day, daysInMonth(ym))).padStart(2, "0")}`, cents: sign(r.direction, r.amount_cents) });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

async function panorama() {
  const t = today();
  const ym = monthOf(t);
  const months = monthRange(t, 4);
  const [accounts, debts, goals, budgets, flow, flows, perDay, plan, recs, maybe, credit] = await Promise.all([
    getAccounts(), getDebts(), getGoals(), budgetUsage(ym), monthFlow(addMonths(ym, -3), 4), flowsFor(months), variablePerDay(), getSetting("plano"),
    q<{ name: string; direction: string; amount_cents: number; day: number }>("select name, direction, amount_cents, day from recurring where active order by direction, day"),
    dueMatches(),
    q<{ name: string; balance_cents: number }>("select coalesce(name, 'Cartão') as name, balance_cents from pluggy_accounts where type = 'CREDIT' and not ignored and balance_cents is not null"),
  ]);
  const limit = new Date(Date.parse(t) + 90 * 864e5).toISOString().slice(0, 10);
  return {
    hoje: t,
    contas: accounts.map((a) => ({ nome: a.name, titular: a.holder, tipo: a.kind, saldo: reais(a.balance_cents) })),
    faturas_de_cartao_em_aberto: credit.map((c) => ({ nome: c.name, valor: reais(c.balance_cents) })),
    entradas_e_saidas_por_mes: flow.map((f) => ({ mes: f.ym, entrou: reais(f.inc), saiu: reais(f.out), parcial: f.ym === ym })),
    gasto_variavel_medio_por_mes: reais(perDay * 30),
    contas_fixas: recs.filter((r) => r.direction === "pay").map((r) => ({ nome: r.name, valor: reais(r.amount_cents), dia: r.day })),
    recebimentos_fixos: recs.filter((r) => r.direction === "receive").map((r) => ({ nome: r.name, valor: reais(r.amount_cents), dia: r.day })),
    em_aberto_proximos_90_dias: flows.filter((f) => f.date <= limit).map((f) => ({ nome: f.name, data: f.date, valor: reais(f.cents), atrasado: f.date < t || undefined })),
    talvez_ja_resolvidos: maybe.map((m) => ({ conta: m.name, previsto: m.due_date, lancamento_parecido: m.tx_date, observacao: "Ainda conta como em aberto. Pergunte se é o mesmo; a pessoa confirma em A pagar e receber." })),
    dividas: debts.filter((d) => d.status !== "quitada").map((d) => ({
        id: d.id, nome: d.name, tipo: d.kind ?? undefined, saldo: reais(d.balance_cents), juros_mes_pct: d.rate_pct ?? "não informado", atrasada_desde: d.late_since ?? undefined,
        situacao: d.status, parcela: d.installment_cents ? reais(d.installment_cents) : undefined, parcelas_pagas: d.installments_paid ?? undefined, parcelas_total: d.installments_total ?? undefined, observacao: d.note ?? undefined,
    })),
    metas: goals.map((g) => ({ nome: g.name, alvo: reais(g.target_cents), guardado: reais(g.saved_cents), por_mes: g.monthly_cents ? reais(g.monthly_cents) : undefined })),
    orcamentos_do_mes: budgets.filter((b) => b.budget_cents).map((b) => ({ categoria: b.name, orcamento: reais(b.budget_cents!), gasto: reais(b.spent_cents) })),
    plano_combinado: plan ?? "nenhum ainda",
  };
}

function categoryRows(n: number) {
  const ym = monthOf(today());
  return q<{ ym: string; name: string; total: number }>(
    `select to_char(t.date, 'YYYY-MM') ym, coalesce(c.name, 'Sem categoria') as name, -sum(t.amount_cents)::int total
     from transactions t left join categories c on c.id = t.category_id
     where t.amount_cents < 0 and ${NOT_TRANSFER} and to_char(t.date, 'YYYY-MM') between $1 and $2 group by 1, 2 order by 3 desc`,
    [addMonths(ym, 1 - n), ym],
  );
}

async function byCategory(n: number) {
  const ym = monthOf(today());
  const rows = await categoryRows(n);
  const out: Record<string, Record<string, number>> = {};
  for (const r of rows) (out[r.name] ??= {})[r.ym] = reais(r.total);
  return { mes_atual_parcial: ym, categorias: out };
}

async function spendChart(i: Input): Promise<Out> {
  const n = int(i, "meses", 2, 6) ?? 4;
  const want = i.categorias;
  if (want != null && (!Array.isArray(want) || want.length > 6 || want.some((x) => typeof x !== "string"))) throw new ToolError("categorias precisa ser uma lista de até 6 nomes.");
  const ym = monthOf(today());
  const months = Array.from({ length: n }, (_, k) => addMonths(ym, k + 1 - n));
  const rows = await categoryRows(n);
  if (!rows.length) throw new ToolError("Não há gastos nesse período.");
  const sum = new Map<string, number>();
  for (const r of rows) sum.set(r.name, (sum.get(r.name) ?? 0) + r.total);
  const ranked = [...sum].sort((a, b) => b[1] - a[1]).map(([name]) => name);
  const names = want?.length
    ? [...new Set((want as string[]).map((w) => {
        const hit = ranked.find((r) => r.toLowerCase() === w.trim().toLowerCase());
        if (!hit) throw new ToolError(`Sem gastos em "${w.slice(0, 40)}" nesse período. Categorias com gasto: ${ranked.join(", ")}.`);
        return hit;
      }))]
    : ranked.slice(0, 6);
  const cats = names.map((name) => ({ name, vals: months.map((m) => rows.find((r) => r.name === name && r.ym === m)?.total ?? 0) }));
  return {
    result: { mes_atual_parcial: ym, meses: months, categorias: cats.map((c) => ({ nome: c.name, valores: c.vals.map(reais) })) },
    card: { kind: "gastos", months, current: ym, cats },
  };
}

async function search(i: Input) {
  const text = str(i, "texto", 80);
  const from = date(i, "de");
  const to = date(i, "ate");
  const kind = pick(i, "tipo", ["saidas", "entradas", "todos"] as const) ?? "saidas";
  const filter = kind === "entradas" ? "in" as const : kind === "todos" ? "all" as const : "out" as const;
  const params: unknown[] = [];
  const where = [NOT_TRANSFER];
  if (text) where.push(...searchWhere(text, params));
  if (from) { params.push(from); where.push(`t.date >= $${params.length}::date`); }
  if (to) { params.push(to); where.push(`t.date <= $${params.length}::date`); }
  if (filter === "in") where.push("t.amount_cents > 0");
  if (filter === "out") where.push("t.amount_cents < 0");
  const [rows, tot] = await Promise.all([
    q<{ d: string; who: string; own: string | null; desc: string; c: string | null; v: number }>(
      `select t.date::text d, ${WHO} who, t.title own, t.description as desc, c.name c, t.amount_cents v
       from transactions t join accounts a on a.id = t.account_id left join categories c on c.id = t.category_id left join tags g on g.id = t.tag_id
       where ${where.join(" and ")} order by t.date desc, t.id desc limit 40`,
      params,
    ),
    searchTotals(filter, { text, from, to, noTransfer: true }),
  ]);
  return {
    encontrados: tot.n, total_saidas: reais(tot.out), total_entradas: reais(tot.inc),
    lancamentos: rows.map((r) => ({ data: r.d, quem: publicName(r), categoria: r.c ?? "Sem categoria", valor: reais(r.v) })),
  };
}

// Nome de pessoa física não sai do app. O nome que você mesmo deu ao lançamento vai como está.
export function publicName(r: { who: string; own: string | null; desc: string }) {
  if (r.own) return r.own;
  if (isCompany(r.who) || !/pix|transfer|\bted\b|\bdoc\b/i.test(r.desc)) return r.who.replace(/[\d.\-/*•]{8,}/g, "").trim() || "Sem nome";
  return "Pessoa física";
}

// ---------- simulação ----------
async function runSimulation(i: Input): Promise<Out> {
  const n = need(int(i, "meses", 2, 18), "meses");
  const list = i.cenarios;
  if (!Array.isArray(list) || !list.length || list.length > 4) throw new ToolError("cenarios precisa ter de 1 a 4 itens.");
  const t = today();
  const months = monthRange(t, n);
  const [accounts, debts, flows, perDay, maybe] = await Promise.all([getAccounts(), getDebts(), flowsFor(months), variablePerDay(), dueMatches()]);
  const active = debts.filter((d) => d.status !== "quitada" && d.balance_cents > 0);
  const base: PlanBase = {
    today: t, months, flows, dailyVar: perDay,
    balance: accounts.filter((a) => a.kind === "corrente").reduce((s, a) => s + a.balance_cents, 0),
    debts: active.map((d) => ({ id: d.id, name: d.name, balance: d.balance_cents, ratePct: d.rate_pct })),
  };
  const scenarios: Scenario[] = list.map((s: Input) => {
    const evs = s?.eventos;
    if (!Array.isArray(evs) || evs.length > 30) throw new ToolError("eventos precisa ser uma lista de até 30 itens.");
    const monthly = num(s, "gasto_variavel_mes", 0, 1e6);
    return {
      name: need(str(s, "nome", 40), "nome"),
      dailyVar: monthly == null ? undefined : toCents(monthly) / 30,
      events: evs.map((e: Input): Event => {
        const m = need(month(e, "mes"), "mes");
        if (!months.includes(m)) throw new ToolError(`O mês ${m} está fora da simulação (${months[0]} a ${months[n - 1]}).`);
        const debtId = int(e, "divida_id", 1, 1e9);
        if (debtId && !active.some((d) => d.id === debtId)) throw new ToolError(`Não existe dívida em aberto com id ${debtId}.`);
        return {
          label: need(str(e, "descricao", 80), "descricao"), month: m, day: int(e, "dia", 1, 31),
          cents: toCents(need(num(e, "valor", -1e7, 1e7), "valor")), repeat: int(e, "repetir", 1, 18) ?? 1, debtId,
        };
      }),
    };
  });
  const results = scenarios.map((s) => simulate(base, s));
  const warn: string[] = [];
  if (!flows.some((f) => f.cents > 0)) warn.push("Nenhum recebimento cadastrado: só conta a renda que está nos cenários.");
  for (const m of maybe) warn.push(`${m.name} de ${dayMonth(m.due_date)} pode já ter ${m.direction === "receive" ? "entrado" : "sido pago"} em ${dayMonth(m.tx_date)} e estar contado duas vezes. Confirme em A pagar e receber.`);
  const noRate = base.debts.filter((d) => d.ratePct == null).map((d) => d.name);
  if (noRate.length) warn.push(`Sem juros informados, o valor fica parado na conta: ${noRate.join(", ")}.`);
  const result = {
    saldo_inicial: reais(base.balance), gasto_variavel_medio_por_mes: reais(perDay * 30), avisos: warn,
    cenarios: results.map((r) => ({
      nome: r.name, saldo_por_mes: r.months.map((m) => ({ mes: m.month, fim: reais(m.end), menor_do_mes: reais(m.low) })),
      menor_saldo: { valor: reais(r.lowest.cents), data: r.lowest.date },
      dividas_no_fim: r.debts.map((d) => ({ nome: d.name, resta: reais(d.left), quitada_em: d.clearedIn ?? undefined })), juros_acumulados: reais(r.interest),
    })),
  };
  const start = { balance: base.balance, debt: base.debts.reduce((s, d) => s + d.balance, 0) };
  const view = start.debt > 0 ? pick(i, "grafico", ["saldo", "divida"] as const) ?? "saldo" : "saldo";
  return { result, card: { kind: "cenarios", results, warn, start, view } };
}

// ---------- propostas ----------
type BillP = { nome: string; direcao: "receber" | "pagar"; cents: number; repete: "uma_vez" | "todo_mes"; data?: string; dia?: number; primeiro_mes?: string; categoria?: string };
type DebtP = {
  id?: number; atual?: string; nome?: string; tipo?: string; saldo?: number; juros?: number; atrasada?: string; situacao?: string; parcelas?: number; parcela?: number; obs?: string;
};
type PlanP = { texto: string };
type Payload = { conta: BillP; divida: DebtP; plano: PlanP };

async function parseBill(i: Input): Promise<BillP> {
  const repete = need(pick(i, "repete", ["uma_vez", "todo_mes"] as const), "repete");
  const p: BillP = {
    nome: need(str(i, "nome", 80), "nome"), direcao: need(pick(i, "direcao", ["receber", "pagar"] as const), "direcao"),
    cents: toCents(need(num(i, "valor", 0.01, 1e7), "valor")), repete,
  };
  if (repete === "uma_vez") p.data = need(date(i, "data"), "data");
  else {
    p.dia = need(int(i, "dia", 1, 31), "dia");
    p.primeiro_mes = month(i, "primeiro_mes");
  }
  const cat = str(i, "categoria", 60);
  if (cat) {
    const c = await one<{ name: string }>("select name from categories where lower(name) = lower($1) and kind = $2", [cat, p.direcao === "receber" ? "in" : "out"]);
    if (!c) {
      const all = await q<{ name: string }>("select name from categories where kind = $1 order by sort", [p.direcao === "receber" ? "in" : "out"]);
      throw new ToolError(`Categoria não existe. Opções: ${all.map((x) => x.name).join(", ")}.`);
    }
    p.categoria = c.name;
  }
  return p;
}

async function parseDebt(i: Input): Promise<DebtP> {
  const id = int(i, "divida_id", 1, 1e9);
  const money = (k: string) => { const v = num(i, k, 0, 1e7); return v == null ? undefined : toCents(v); };
  const p: DebtP = {
    id, nome: str(i, "nome", 80), tipo: pick(i, "tipo", ["cartao", "emprestimo", "condominio", "outro"] as const), saldo: money("saldo"),
    juros: num(i, "juros_mes", 0, 100), atrasada: date(i, "atrasada_desde"), situacao: pick(i, "situacao", ["ativa", "negociando", "quitada"] as const),
    parcelas: int(i, "parcelas_total", 1, 600), parcela: money("valor_parcela"), obs: str(i, "observacao", 200),
  };
  if (id) {
    const d = await one<{ name: string }>("select name from debts where id = $1", [id]);
    if (!d) throw new ToolError(`Não existe dívida com id ${id}.`);
    p.atual = d.name;
  } else {
    need(p.nome, "nome");
    need(p.saldo, "saldo");
  }
  return p;
}

const KIND_NAMES: Record<string, string> = { cartao: "Cartão", emprestimo: "Empréstimo", condominio: "Condomínio", outro: "Outra" };
export function describeProposal<K extends keyof Payload>(kind: K, payload: Payload[K]): { title: string; lines: string[] } {
  if (kind === "conta") {
    const p = payload as BillP;
    const from = p.primeiro_mes ? `, a partir de ${monthLong(p.primeiro_mes)} de ${p.primeiro_mes.slice(0, 4)}` : "";
    const when = p.repete === "uma_vez" ? `${dayMonth(p.data!)}/${p.data!.slice(0, 4)}` : p.dia === 31 ? `Todo mês, no último dia${from}` : `Todo mês, dia ${p.dia}${from}`;
    return { title: `${p.direcao === "receber" ? "Receber" : "Pagar"}: ${p.nome}`, lines: [fmt(p.cents), when, ...(p.categoria ? [p.categoria] : [])] };
  }
  if (kind === "divida") {
    const p = payload as DebtP;
    return {
      title: p.id ? `Atualizar dívida: ${p.atual}` : `Nova dívida: ${p.nome}`,
      lines: [
        p.id && p.nome && p.nome !== p.atual ? `Novo nome: ${p.nome}` : null, p.saldo != null ? `Deve ${fmt(p.saldo)}` : null, p.tipo ? KIND_NAMES[p.tipo] : null,
        p.juros != null ? `Juros de ${String(p.juros).replace(".", ",")}% ao mês` : null, p.atrasada ? `Atrasada desde ${dayMonth(p.atrasada)}/${p.atrasada.slice(0, 4)}` : null,
        p.parcelas || p.parcela ? [p.parcelas ? `${p.parcelas} parcelas` : "Parcela", p.parcela ? `de ${fmt(p.parcela)}` : ""].join(" ").trim() : null,
        p.situacao ? `Situação: ${p.situacao}` : null, p.obs ?? null,
      ].filter((x): x is string => !!x),
    };
  }
  return { title: "Plano combinado", lines: (payload as PlanP).texto.split("\n").filter((l) => l.trim()) };
}

async function propose<K extends keyof Payload>(conversationId: number, kind: K, payload: Payload[K]): Promise<Out> {
  const r = await one<{ id: number }>("insert into advisor_proposals(conversation_id, kind, payload) values ($1,$2,$3) returning id", [conversationId, kind, JSON.stringify(payload)]);
  return {
    result: { proposta_id: r!.id, situacao: "Mostrada à pessoa com botão Confirmar. Ainda NÃO foi gravada." },
    card: { kind: "proposta", id: r!.id, status: "pendente", ...describeProposal(kind, payload) },
  };
}

type Row = { id: number; kind: keyof Payload; payload: string; status: string };
export async function proposalCards(conversationId: number) {
  const rows = await q<Row>("select id, kind, payload, status from advisor_proposals where conversation_id = $1", [conversationId]);
  return new Map(rows.map((r): [number, ProposalCard] => [r.id, { kind: "proposta", id: r.id, status: r.status, ...describeProposal(r.kind, JSON.parse(r.payload)) }]));
}

// Só aqui algo que o consultor sugeriu vira dado de verdade, e só por um toque seu.
export async function decideProposal(id: number, accept: boolean) {
  // Muda o status antes de gravar: dois toques seguidos não lançam duas vezes.
  const r = await one<Row>(
    "update advisor_proposals set status = $2, decided_at = now() where id = $1 and status = 'pendente' returning id, kind, payload, status",
    [id, accept ? "ok" : "recusada"],
  );
  if (!r || !accept) return;
  try {
    await apply(r.kind, JSON.parse(r.payload));
  } catch (e) {
    await q("update advisor_proposals set status = 'pendente', decided_at = null where id = $1", [id]);
    throw e;
  }
}

async function apply(kind: keyof Payload, payload: Payload[keyof Payload]) {
  if (kind === "plano") return setSetting("plano", (payload as PlanP).texto);
  if (kind === "conta") {
    const p = payload as BillP;
    const cat = p.categoria ? await one<{ id: number }>("select id from categories where name = $1", [p.categoria]) : null;
    return createBill({
      name: p.nome, direction: p.direcao === "receber" ? "receive" : "pay", cents: p.cents, categoryId: cat?.id ?? null,
      ...(p.repete === "uma_vez" ? { date: p.data } : { day: p.dia, startMonth: p.primeiro_mes }),
    });
  }
  const p = payload as DebtP;
  if (p.id) {
    await q(
      `update debts set name = coalesce($2, name), kind = coalesce($3, kind), balance_cents = coalesce($4, balance_cents), rate_pct = coalesce($5::numeric, rate_pct),
         late_since = coalesce($6::date, late_since), status = coalesce($7, case when $4 = 0 then 'quitada' else status end),
         installments_total = coalesce($8, installments_total), installment_cents = coalesce($9, installment_cents), note = coalesce($10, note) where id = $1`,
      [p.id, p.nome ?? null, p.tipo ?? null, p.situacao === "quitada" ? 0 : p.saldo ?? null, p.juros ?? null, p.atrasada ?? null, p.situacao ?? null, p.parcelas ?? null, p.parcela ?? null, p.obs ?? null],
    );
  } else {
    await q(
      `insert into debts(name, kind, balance_cents, original_cents, rate_pct, late_since, status, installments_total, installments_paid, installment_cents, note)
       values ($1,$2,$3,$3,$4,$5,$6,$7,0,$8,$9)`,
      [p.nome, p.tipo ?? null, p.saldo, p.juros ?? null, p.atrasada ?? null, p.situacao ?? "ativa", p.parcelas ?? null, p.parcela ?? null, p.obs ?? null],
    );
  }
}
