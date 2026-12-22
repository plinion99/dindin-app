import { addMonths, daysInMonth, monthLong, monthOf, monthShort } from "./money";
import { foldText } from "./txsql";

// Entende perguntas em português por regras, sem IA e sem custo.
// Vai tirando da frase o que reconhece (período, tag, categoria, tipo de pergunta);
// o que sobra vira busca no nome das transações ("uber", "oxxo").

export type Intent =
  | "total" | "media" | "media_dia" | "media_semana" | "media_vez" | "comparar" | "quantas" | "maiores" | "onde" | "qual_mes" | "mes_a_mes"
  | "ultima" | "lista" | "sobrou" | "parcela" | "saldo" | "dividas" | "orcamento" | "a_pagar";
export type Period = { from: string; to: string; label: string };
export type Query = { intent: Intent; dir: "in" | "out"; cats: number[]; tag: number | null; words: string[]; periods: Period[]; vsAvg: boolean };
export type Cat = { id: number; name: string; key: string | null; kind: string };
export type Ctx = { today: string; cats: Cat[]; tags: { id: number; name: string }[] };

const NUM: Record<string, number> = { um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, onze: 11, doze: 12 };
const N = `(\\d{1,3}|${Object.keys(NUM).join("|")})`;
const toN = (s: string) => NUM[s] ?? Number(s);
const M = "(janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro|jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)";
const M3 = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const pad = (n: number) => String(n).padStart(2, "0");

export function addDays(iso: string, n: number) {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const monthPeriod = (ym: string, label = monthLong(ym)): Period => ({ from: `${ym}-01`, to: `${ym}-${daysInMonth(ym)}`, label });
export const rangeLabel = (a: string, b: string) => (a === b ? monthLong(a) : `${monthShort(a)} a ${monthShort(b)}`);
const monthsPeriod = (a: string, b: string, label = rangeLabel(a, b)): Period => ({ from: `${a}-01`, to: `${b}-${daysInMonth(b)}`, label });

// Meses inteiros cobertos pelo período; null quando ele não é feito de meses inteiros.
export function monthsOf(p: Period): string[] | null {
  const a = monthOf(p.from), b = monthOf(p.to);
  if (p.from.slice(8) !== "01" || Number(p.to.slice(8)) !== daysInMonth(b)) return null;
  const out: string[] = [];
  for (let m = a; m <= b && out.length < 120; m = addMonths(m, 1)) out.push(m);
  return out;
}

// Palavras comuns que apontam para uma categoria, pelo nome original dela.
const SYNONYMS: [RegExp, string[]][] = [
  [/\b(comida|alimentacao|comer)\b(?! fora)/, ["Mercado", "Delivery", "Comer fora"]],
  [/\b(comendo fora|restaurantes?)\b/, ["Comer fora"]],
  [/\b(supermercados?|compras de mercado|compras do mercado)\b/, ["Mercado"]],
  [/\b(locomocao|deslocamento)\b/, ["Transporte"]],
  [/\b(impostos?)\b/, ["Impostos e PJ"]],
  [/\b(assinatura)\b/, ["Assinaturas"]],
  [/\b(salarios?|contrato)\b/, ["Contrato PJ"]],
  [/\b(freelas?|freelances?)\b/, ["Freela pontual", "Freela recorrente"]],
];

// Palavras que não ajudam a achar uma transação.
const STOP = new Set(
  ("a o as os um uma uns umas de do da dos das no na nos nas em com por pra pro pras pros para pelo pela ao aos e ou que se eu me mim meu minha meus minhas voce ja so foi foram " +
    "fui era eram ser sao esta estao estou ta tem tenho tive teve ter la ai isso esse essa esses essas este esta nesse nessa neste nesta desse dessa deste desta aquele aquela nele nela dele dela " +
    "quanto quanta quantos quantas qual quais quando onde como quem porque quero queria gostaria posso pode poderia consegue saber ver entender diga diz fala me mostra mostre mostrar lista liste listar " +
    "gasto gastos gastei gasta gastar gastou gastando gastado gastamos despesa despesas paguei pago pagar pagando pagamento pagamentos comprei compra compras comprar saiu saida saidas sai " +
    "recebi recebo receber recebido recebimento recebimentos ganhei ganho ganhar ganhos entrou entra entrada entradas renda caiu conta contas dinheiro valor valores total totais soma somando tudo todo toda todos todas " +
    "media medio media mensal mensais mensalmente geral aproximadamente mais menos maior maiores menor menores vez vezes mes meses ano anos dia dias semana semanas ultimo ultima ultimos ultimas passado passada " +
    "tipo assim enfim entao agora mas tambem ainda cada foi sobre entre ate desde costumo costuma geralmente normalmente atual coisa coisas categoria categorias tag tags transacao transacoes lancamento lancamentos " +
    "comparar comparado comparando comparacao comparativo compare versus vs relacao diferenca aumentou diminuiu subiu desceu reais real oi ola bom boa por favor obrigado quantidade houve feito fiz fazer periodo historico " +
    "usei uso usar usando usado pedi peguei houve teve andei lugar lugares loja lojas porcentagem percentual parte quantia numero muito muita pouco bem mesmo mesma hoje ontem salario").split(" "),
);

export function parse(question: string, ctx: Ctx, prev?: Query | null): Query | null {
  let s = ` ${foldText(question).replace(/r\$/g, " ").replace(/[^a-z0-9#&/%+\s-]/g, " ").replace(/\s+/g, " ").trim()} `;
  const full = s;
  const now = monthOf(ctx.today);
  const year = Number(now.slice(0, 4));
  const has = (re: RegExp) => re.test(full);
  const take = (re: RegExp) => {
    const m = s.match(re);
    if (m) s = s.replace(re, " ");
    return m;
  };

  // ---------- período ----------
  const periods: { at: number; p: Period }[] = [];
  const add = (p: Period, word: string) => periods.push({ at: Math.max(0, full.indexOf(word.trim())), p });
  const monthFrom = (name: string, y?: string) => {
    const i = M3.indexOf(name.slice(0, 3)) + 1;
    if (y) return `${y.length === 2 ? "20" + y : y}-${pad(i)}`;
    const ym = `${year}-${pad(i)}`;
    return ym > now ? `${year - 1}-${pad(i)}` : ym; // sem ano: o mais recente que já chegou
  };
  const YEAR = "(?: (?:de )?(20\\d\\d))?";
  let m: RegExpMatchArray | null;

  if ((m = take(new RegExp(`\\b(?:de|entre|desde) ${M}${YEAR} (?:a|ate|e) ${M}${YEAR}\\b`)))) {
    const b = monthFrom(m[3], m[4]);
    let a = monthFrom(m[1], m[2]);
    if (a > b) a = addMonths(a, -12);
    add(monthsPeriod(a, b), m[0]);
  }
  if ((m = take(new RegExp(`\\b(?:desde|a partir de) ${M}${YEAR}\\b`)))) add({ from: `${monthFrom(m[1], m[2])}-01`, to: ctx.today, label: `${monthLong(monthFrom(m[1], m[2]))} até hoje` }, m[0]);
  // Últimos N meses = meses completos; o mês em andamento distorceria a conta.
  if ((m = take(new RegExp(`\\b(?:n?os |d?os |nesses |nestes )?(?:ultimos ${N}|${N} ultimos) mes(?:es)?\\b`)))) {
    const n = Math.min(60, Math.max(1, toN(m[1] ?? m[2])));
    add(monthsPeriod(addMonths(now, -n), addMonths(now, -1)), m[0]);
  }
  if ((m = take(new RegExp(`\\b(?:n?os )?ultimos ${N} dias\\b`)))) add({ from: addDays(ctx.today, 1 - Math.max(1, toN(m[1]))), to: ctx.today, label: `últimos ${toN(m[1])} dias` }, m[0]);
  if ((m = take(new RegExp(`\\b(?:n?as )?ultimas ${N} semanas\\b`)))) add({ from: addDays(ctx.today, 1 - 7 * Math.max(1, toN(m[1]))), to: ctx.today, label: `últimas ${toN(m[1])} semanas` }, m[0]);
  const dow = (new Date(ctx.today + "T12:00:00Z").getUTCDay() + 6) % 7; // segunda = 0
  const monday = addDays(ctx.today, -dow);
  if ((m = take(/\b(?:semana passada|ultima semana|semana anterior)\b/))) add({ from: addDays(monday, -7), to: addDays(monday, -1), label: "semana passada" }, m[0]);
  if ((m = take(/\b(?:n?d?(?:essa|esta)) semana\b/))) add({ from: monday, to: ctx.today, label: "esta semana" }, m[0]);
  if ((m = take(/\b(?:mes passado|ultimo mes|mes anterior)\b/))) add(monthPeriod(addMonths(now, -1)), m[0]);
  if ((m = take(/\b(?:n?d?(?:esse|este) mes|mes atual)\b/))) add(monthPeriod(now), m[0]);
  if ((m = take(/\bano passado\b/))) add(monthsPeriod(`${year - 1}-01`, `${year - 1}-12`, String(year - 1)), m[0]);
  if ((m = take(/\b(?:n?d?(?:esse|este) ano|ano atual)\b/))) add({ from: `${year}-01-01`, to: ctx.today, label: String(year) }, m[0]);
  if ((m = take(/\bhoje\b/))) add({ from: ctx.today, to: ctx.today, label: "hoje" }, m[0]);
  if ((m = take(/\bontem\b/))) add({ from: addDays(ctx.today, -1), to: addDays(ctx.today, -1), label: "ontem" }, m[0]);
  if ((m = take(new RegExp(`\\b(?:dia )?(\\d{1,2})(?:/(\\d{1,2})(?:/(20\\d\\d|\\d\\d))?| de ${M})\\b`))) || (m = take(/\bdia (\d{1,2})\b/))) {
    const day = Number(m[1]);
    const mon = m[2] ? Number(m[2]) : m[4] ? M3.indexOf(m[4].slice(0, 3)) + 1 : Number(now.slice(5));
    const y = m[3] ? Number(m[3].length === 2 ? "20" + m[3] : m[3]) : year;
    const ym = `${y}-${pad(mon)}`;
    if (mon >= 1 && mon <= 12 && day >= 1 && day <= daysInMonth(ym)) {
      let iso = `${ym}-${pad(day)}`;
      if (!m[3] && iso > ctx.today) iso = m[2] || m[4] ? `${y - 1}${iso.slice(4)}` : `${addMonths(now, -1)}-${pad(Math.min(day, daysInMonth(addMonths(now, -1))))}`;
      add({ from: iso, to: iso, label: `${iso.slice(8)}/${iso.slice(5, 7)}` }, m[0]);
    }
  }
  while (periods.length < 6 && (m = take(new RegExp(`\\b${M}${YEAR}\\b`)))) {
    const ym = monthFrom(m[1], m[2]);
    add(monthPeriod(ym, ym.slice(0, 4) === String(year) ? monthLong(ym) : `${monthLong(ym)} de ${ym.slice(0, 4)}`), m[0]);
  }
  if ((m = take(/\b(?:em |de )(20\d\d)\b/))) add(monthsPeriod(`${m[1]}-01`, `${m[1]}-12`, m[1]), m[0]);

  // ---------- tipo de pergunta ----------
  const incoming = has(/\b(recebi|recebo|recebemos|recebimentos?|recebido|ganhei|ganho|ganhos|entrou|entradas?|renda|salarios?|freelas?|caiu na conta)\b/);
  const spending = has(/\b(gast\w*|paguei|comprei|compras?|despesas?|saiu|saidas?)\b/);
  const vsAvg = has(/\b(com|que|da|a|na) (a |minha )?media\b/) && has(/\b(compar\w*|acima|abaixo|mais|menos|relacao|vs|versus)\b/);
  let intent: Intent | null = null;
  if (has(/\b(compar\w*|vs|versus|diferenca|em relacao|aumentou|aumentei|diminuiu|diminui|subiu|desceu)\b/) || has(/\b(mais|menos) (do )?que\b/) || vsAvg
    || (periods.length > 1 && has(/\b(mais|menos)\b/)) || has(/\b(mais|menos)\b.* ou /)) intent = "comparar";
  else if (has(/\b(saldo|quanto (dinheiro )?(eu )?(ainda )?tenho)\b/) && !spending) intent = "saldo";
  else if (has(/\b(devo|devendo|minhas dividas|total (de|das) dividas|quitar)\b/) && !spending) intent = "dividas";
  else if (has(/\b(orcamentos?|limites?|posso gastar)\b/)) intent = "orcamento";
  else if (has(/\b(falta pagar|faltam pagar|contas a pagar|tenho (que|de|pra|para) pagar|vence\w*|a vencer)\b/)) intent = "a_pagar";
  else if (has(/\b(sobrou|sobra|sobrando|economizei|economizo|faltou|guardei|no vermelho|no azul)\b/)) intent = "sobrou";
  else if (has(/\b(porcentagem|percentual|quantos por cento|que parte|proporcao)\b|%/)) intent = "parcela";
  else if (has(/\b(qual|quais) (foi |foram )?(o |os )?mes(es)?\b|\bque mes(es)?\b/)) intent = "qual_mes";
  else if (has(/\b(mes a mes|cada mes|evolucao|evoluiu|todos os meses)\b/)) intent = "mes_a_mes";
  else if (has(/\b(ultima vez|quando)\b/) || has(/\bultim[oa] (gasto|compra|pagamento|transacao|salario|recebimento|entrada)\b/)) intent = "ultima";
  else if (has(/\bmaior(es)?\b/)) intent = "maiores";
  else if (has(/\b(onde|com o que|em que|no que|com que|quais categorias|que categorias?|qual categoria|quais lugares|quais lojas|para onde)\b/)) intent = "onde";
  else if (has(/\b(quantas|quantos|numero de|quantidade)\b/)) intent = "quantas";
  else if (has(/\bpor (compra|pedido|vez|corrida|viagem|transacao)\b|\bticket\b/)) intent = "media_vez";
  else if (has(/\b(por semana|semanal|semanalmente)\b/)) intent = "media_semana";
  else if (has(/\b(por dia|diari[ao]|ao dia)\b/)) intent = "media_dia";
  else if (has(/\b(medi[ao]|por mes|mensa(l|is|lmente)|costumo)\b/)) intent = "media";
  else if (has(/\b(lista\w*|liste|mostr[ae]\w*|quais)\b/)) intent = "lista";
  else if (has(/\bquant[oa]\b|\btotal\b|\bsoma\b/) || spending || incoming) intent = "total";

  // ---------- tag, categoria e palavras ----------
  let tag: number | null = null;
  if ((m = s.match(/(?:#|\btags? |\bprojeto )([a-z0-9 &/-]+)/))) {
    const rest = m[1];
    const hit = ctx.tags.map((t) => ({ id: t.id, n: foldText(t.name) })).filter((t) => rest.startsWith(t.n)).sort((a, b) => b.n.length - a.n.length)[0];
    if (hit) {
      tag = hit.id;
      s = s.replace(hit.n, " ");
    }
  }
  const cats: number[] = [];
  const names = ctx.cats.flatMap((c) => [...new Set([foldText(c.name), foldText(c.key ?? c.name)])].map((n) => ({ id: c.id, n }))).sort((a, b) => b.n.length - a.n.length);
  const takeSynonyms = () => {
    for (const [re, keys] of SYNONYMS) {
      if (!take(re)) continue;
      for (const c of ctx.cats) if (keys.includes(c.key ?? c.name) && !cats.includes(c.id)) cats.push(c.id);
    }
  };
  // "compras de mercado" é Mercado, não Compras: os sinônimos vêm antes dos nomes.
  takeSynonyms();
  for (const { id, n } of names) {
    // "quais compras eu fiz" fala de compras em geral; só "com compras" ou "em compras" é a categoria.
    const re = n === "compras" ? /\b(?:com|em|de|categoria) compras\b/ : new RegExp(`\\b${n.replace(/[^a-z0-9 ]/g, ".")}\\b`);
    if (take(re) && !cats.includes(id)) cats.push(id);
  }
  const left = s.replace(/[#%+/-]/g, " ").split(" ").filter((w) => w.length > 1 && !STOP.has(w) && !/^\d+$/.test(w) && NUM[w] == null && !/^(compar|gast|medi|mostr|list)/.test(w));
  const words = [...new Set(left)].filter((w) => !/^(orcamentos?|limites?|saldo|devo|devendo|quitar|falta\w*|vence\w*|vencer|sobr\w+|economiz\w+|guardei|vermelho|azul|proporcao|cento|evolu\w+|aument\w+|diminui\w*|acima|abaixo|partir|pedidos?|corridas?|viagem|ticket|diari[ao]|semana(l|lmente)|restante)$/.test(w)).slice(0, 4);

  let dir: "in" | "out" = incoming && !spending ? "in" : "out";
  if (!spending && cats.length && cats.every((id) => ctx.cats.find((c) => c.id === id)?.kind === "in")) dir = "in";

  const ps = periods.sort((a, b) => a.at - b.at).map((x) => x.p);
  const something = ps.length || cats.length || tag != null || words.length;

  // ---------- continuação: "e em outubro?", "e delivery?" ----------
  const follow = prev && something && (/^ (e|mas|agora|so) /.test(full) || !intent);
  if (follow) {
    const subject = cats.length || tag != null || words.length;
    return {
      intent: intent && intent !== "total" ? intent : prev.intent,
      dir: incoming || spending ? dir : cats.length ? dir : prev.dir,
      cats: subject ? cats : prev.cats,
      tag: subject ? tag : prev.tag,
      words: subject ? words : prev.words,
      periods: ps.length ? ps : prev.periods,
      vsAvg: intent ? vsAvg : prev.vsAvg && !ps.length,
    };
  }
  if (!intent) {
    // Só "delivery" ou "uber em novembro": entende como quanto foi.
    if (!something || full.trim().split(" ").length > 5) return null;
    intent = "total";
  }
  return { intent, dir, cats, tag, words, periods: ps, vsAvg };
}
