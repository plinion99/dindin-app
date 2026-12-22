import "server-only";
import { q } from "./db";
import { budgetUsage, getAccounts, getDebts, getDues } from "./data";
import { firstDate } from "./reports";
import { addMonths, dayMonth, daysInMonth, fmt, fmt0, monthLong, monthOf, today } from "./money";
import { NOT_TRANSFER, WHO, searchWhere } from "./txsql";
import { monthPeriod, monthsOf, parse, rangeLabel, type Cat, type Period, type Query } from "./ask-parse";

export type Row = { label: string; value: string; sub?: string };
export type Answer = { text: string; used?: string[]; rows?: Row[]; note?: string; href?: string; query?: Query };

const JOINS = `from transactions t join accounts a on a.id = t.account_id
  left join categories c on c.id = t.category_id left join tags g on g.id = t.tag_id`;
const pct = (a: number, b: number) => Math.round((a / b) * 100);
const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);
const times = (n: number) => `${n} ${n === 1 ? "lançamento" : "lançamentos"}`;

type Scope = Pick<Query, "dir" | "cats" | "tag" | "words"> & { kinds: string[] };

function where(s: Scope, p: Period | null, params: unknown[]) {
  const w = [s.dir === "in" ? "t.amount_cents > 0" : "t.amount_cents < 0"];
  // Transferência entre contas suas não é gasto, a não ser que você pergunte por ela.
  if (!s.kinds.includes("transfer")) w.push(NOT_TRANSFER);
  if (s.cats.length) {
    params.push(s.cats);
    w.push(`t.category_id = any($${params.length}::int[])`);
  }
  if (s.tag != null) {
    params.push(s.tag);
    w.push(`t.tag_id = $${params.length}::int`);
  }
  if (s.words.length) w.push(...searchWhere(s.words.join(" "), params));
  if (p) {
    params.push(p.from, p.to);
    w.push(`t.date between $${params.length - 1}::date and $${params.length}::date`);
  }
  return w.join(" and ");
}

async function sum(s: Scope, p: Period | null) {
  const params: unknown[] = [];
  const [r] = await q<{ v: number; n: number }>(`select coalesce(sum(abs(t.amount_cents)), 0)::int v, count(*)::int n ${JOINS} where ${where(s, p, params)}`, params);
  return r;
}

async function groupBy(s: Scope, p: Period | null, expr: string, limit = 100) {
  const params: unknown[] = [];
  const w = where(s, p, params);
  return q<{ k: string; v: number; n: number }>(
    `select ${expr} k, sum(abs(t.amount_cents))::int v, count(*)::int n ${JOINS} where ${w} group by 1 order by 2 desc limit ${limit}`,
    params,
  );
}
const CAT = "coalesce(c.name, 'Sem categoria')";
const MONTH = "to_char(t.date, 'YYYY-MM')";

async function list(s: Scope, p: Period | null, order: string, limit: number) {
  const params: unknown[] = [];
  const w = where(s, p, params);
  return q<{ date: string; who: string; v: number; cat: string }>(
    `select t.date::text, ${WHO} who, abs(t.amount_cents) v, ${CAT} cat ${JOINS} where ${w} order by ${order} limit ${limit}`,
    params,
  );
}
const txRows = (l: { date: string; who: string; v: number; cat: string }[]): Row[] =>
  l.map((t) => ({ label: t.who, value: fmt(t.v), sub: `${dayMonth(t.date)} · ${t.cat}` }));

const HELP = "Não entendi essa. Eu respondo sobre valores, médias, comparações, quantidades, maiores gastos, saldo, dívidas e orçamento. Tente com o assunto e o período, por exemplo: “média de transporte nos últimos 3 meses”.";

export async function answer(question: string, prev?: Query | null): Promise<Answer> {
  const now = today();
  const ym = monthOf(now);
  const [cats, tags, first] = await Promise.all([
    q<Cat>("select id, name, key, kind from categories"),
    q<{ id: number; name: string }>("select id, name from tags"),
    firstDate(),
  ]);
  const parsed = parse(question, { today: now, cats, tags }, prev);
  if (!parsed) return { text: HELP };
  if (!first) return { text: "Ainda não há transações aqui. Importe um extrato ou ligue o banco em Ajustes." };

  // Palavra que não aparece em nenhuma transação é ignorada, e isso é dito na resposta.
  const ignored: string[] = [];
  const words: string[] = [];
  for (const w of parsed.words) {
    const params: unknown[] = [];
    const [r] = await q<{ n: number }>(`select count(*)::int n ${JOINS} where ${searchWhere(w, params).join(" and ")}`, params);
    (r.n ? words : ignored).push(w);
  }
  const query: Query = { ...parsed, words };
  if (ignored.length && !words.length && !query.cats.length && query.tag == null)
    return { text: `Não achei nenhuma transação com “${ignored.join(" ")}” no nome, na categoria ou na tag.`, note: "Se for uma loja, tente o nome que aparece no extrato." };

  const kinds = query.cats.map((id) => cats.find((c) => c.id === id)?.kind ?? "out");
  const s: Scope = { dir: query.dir, cats: query.cats, tag: query.tag, words: query.words, kinds };
  const inc = s.dir === "in";
  const catNames = query.cats.map((id) => cats.find((c) => c.id === id)!.name);
  const tagName = tags.find((t) => t.id === query.tag)?.name;
  const subject = [catNames.join(" + "), tagName ? `#${tagName}` : "", words.length ? `“${words.join(" ")}”` : ""].filter(Boolean).join(", ");
  const narrow = !!subject;
  const of = subject ? `${inc ? " de" : " com"} ${subject}` : "";
  const verb = inc ? "recebeu" : "gastou";
  const notes: string[] = ignored.length ? [`Não usei “${ignored.join(" ")}”: não aparece em nenhuma transação.`] : [];

  const done = (text: string, p: Period | null, extra: Partial<Answer> = {}): Answer => {
    const usp = new URLSearchParams({ f: inc ? "in" : "out" });
    const text_ = [...words, ...(tagName ? [tagName] : [])].join(" ");
    if (text_) usp.set("q", text_);
    if (s.cats.length) usp.set("cat", s.cats.join(","));
    if (p) {
      usp.set("de", p.from);
      usp.set("ate", p.to);
    }
    if (!kinds.includes("transfer")) usp.set("st", "1");
    if (p && p.from < first && !notes.some((n) => / dia /.test(n))) notes.push(`O histórico aqui começa em ${dayMonth(first)}.`);
    return {
      text: cap(text), query, href: `/transacoes?${usp}`, ...extra,
      used: [inc ? "entradas" : "gastos", subject || (inc ? "todas as entradas" : "todas as categorias"), p?.label ?? "todo o histórico"],
      note: notes.map(cap).join(" ") || undefined,
    };
  };

  const all: Period = { from: first, to: now, label: "todo o histórico" };
  const thisMonth = monthPeriod(ym);
  const given = query.periods[0] ?? null;
  const p = given ?? thisMonth;
  const inWhen = (x: Period) =>
    x.label === "todo o histórico" ? "em todo o histórico" : /^(hoje|ontem|esta semana)$/.test(x.label) ? x.label : x.label === "semana passada" ? "na semana passada"
      : x.label.startsWith("últimos") ? `nos ${x.label}` : x.label.startsWith("últimas") ? `nas ${x.label}` : x.from === x.to ? `em ${x.label}` : / a | até /.test(x.label) ? `de ${x.label}` : `em ${x.label}`;

  // Meses completos dentro do período: sem o mês em andamento e sem o primeiro do histórico, se veio pela metade.
  const fullMonths = (x: Period | null) => {
    const src = x ? monthsOf(x) ?? [] : monthsOf({ from: `${monthOf(first)}-01`, to: thisMonth.to, label: "" })!;
    const ok = src.filter((m) => m < ym && (m > monthOf(first) || (m === monthOf(first) && first.endsWith("-01"))));
    return ok;
  };
  const byMonth = async (months: string[]) => {
    const rows = await groupBy(s, { from: `${months[0]}-01`, to: `${months[months.length - 1]}-${daysInMonth(months[months.length - 1])}`, label: "" }, MONTH);
    return months.map((m) => ({ ym: m, v: rows.find((r) => r.k === m)?.v ?? 0, n: rows.find((r) => r.k === m)?.n ?? 0 }));
  };

  switch (query.intent) {
    case "saldo": {
      const acc = await getAccounts();
      const cash = acc.filter((x) => x.kind === "corrente").reduce((t, x) => t + x.balance_cents, 0);
      return { text: `Você tem ${fmt(cash)} nas contas correntes.`, used: ["saldo de agora"], rows: acc.filter((x) => x.balance_cents).map((x) => ({ label: x.name, value: fmt(x.balance_cents), sub: x.kind })) };
    }
    case "dividas": {
      const open = (await getDebts()).filter((d) => d.status !== "quitada");
      const total = open.reduce((t, d) => t + d.balance_cents, 0);
      return { text: open.length ? `Você deve ${fmt(total)} em ${open.length} ${open.length === 1 ? "dívida" : "dívidas"}.` : "Nenhuma dívida em aberto cadastrada.", used: ["dívidas cadastradas"], href: "/dividas", rows: open.map((d) => ({ label: d.name, value: fmt(d.balance_cents), sub: d.status })) };
    }
    case "a_pagar": {
      const due = (await getDues(ym)).filter((d) => !d.done_at && !d.skipped && d.direction === "pay");
      return { text: due.length ? `Falta pagar ${fmt(due.reduce((t, d) => t + d.amount_cents, 0))} neste mês.` : "Nada cadastrado em aberto para pagar neste mês.", used: ["contas a pagar", monthLong(ym)], href: "/contas", rows: due.map((d) => ({ label: d.name, value: fmt(d.amount_cents), sub: `vence ${dayMonth(d.due_date)}` })) };
    }
    case "orcamento": {
      const b = (await budgetUsage(ym)).filter((x) => x.budget_cents && (!s.cats.length || s.cats.includes(x.id)));
      if (!b.length) return { text: s.cats.length ? `${catNames.join(" e ")} não tem limite definido. Dá para pôr um em Ajustes.` : "Nenhuma categoria tem limite definido. Dá para pôr em Ajustes.", used: ["orçamento"], href: "/ajustes", query };
      const left = b.reduce((t, x) => t + Math.max(0, x.budget_cents! - x.spent_cents), 0);
      return {
        text: `Ainda cabem ${fmt0(left)} no orçamento de ${monthLong(ym)}${s.cats.length ? ` de ${catNames.join(" e ")}` : ""}.`, used: ["orçamento do dia a dia", monthLong(ym)], query,
        rows: b.map((x) => ({ label: x.name, value: x.spent_cents > x.budget_cents! ? `passou ${fmt0(x.spent_cents - x.budget_cents!)}` : `restam ${fmt0(x.budget_cents! - x.spent_cents)}`, sub: `${fmt0(x.spent_cents)} de ${fmt0(x.budget_cents!)}` })),
      };
    }
    case "sobrou": {
      const list_ = query.periods.length ? query.periods : [thisMonth];
      const rows: Row[] = [];
      let net = 0;
      for (const x of list_) {
        const base = { cats: [], tag: null, words: [], kinds: [] };
        const [i, o] = await Promise.all([sum({ ...base, dir: "in" }, x), sum({ ...base, dir: "out" }, x)]);
        net += i.v - o.v;
        rows.push({ label: x.label, value: `${i.v >= o.v ? "sobrou" : "faltou"} ${fmt0(Math.abs(i.v - o.v))}`, sub: `entrou ${fmt0(i.v)} · saiu ${fmt0(o.v)}` });
      }
      return { text: `${net >= 0 ? "Sobraram" : "Faltaram"} ${fmt0(Math.abs(net))} ${list_.map(inWhen).join(" e ")}.`, rows, used: ["entrou menos saiu", ...list_.map((x) => x.label)], href: "/relatorios", query, note: list_.some((x) => x.to >= now) ? "O mês ainda está em andamento." : undefined };
    }
    case "media": {
      const months = fullMonths(given);
      if (!months.length) {
        const r = await sum(s, given ?? all);
        notes.push("Não há um mês completo nesse período para tirar média mensal.");
        return done(`Você ${verb} ${fmt0(r.v)}${of} ${inWhen(given ?? all)}, em ${times(r.n)}.`, given ?? all);
      }
      const data = await byMonth(months);
      const avg = data.reduce((t, d) => t + d.v, 0) / months.length;
      const range = { from: `${months[0]}-01`, to: monthPeriod(months[months.length - 1]).to, label: rangeLabel(months[0], months[months.length - 1]) };
      const asked = given ? monthsOf(given) : null;
      if (months[0] > monthOf(first) && !first.endsWith("-01") && (!asked || asked[0] <= monthOf(first))) notes.push(`${monthLong(monthOf(first))} ficou fora da média porque o histórico começa no dia ${Number(first.slice(8))}.`);
      if (!asked || asked.includes(ym)) notes.push(`${monthLong(ym)} não entra na média: ainda está em andamento.`);
      if (months.length === 1) return done(`${asked?.length === 1 ? "Em" : "Só dá para usar um mês completo: em"} ${monthLong(months[0])} você ${verb} ${fmt0(avg)}${of}.`, range);
      const cur = await sum(s, thisMonth);
      return done(`Em média, você ${verb} ${fmt0(avg)} por mês${of}.`, range, {
        rows: [...data.map((d) => ({ label: monthLong(d.ym), value: fmt0(d.v), sub: times(d.n) })), { label: `${monthLong(ym)} até hoje`, value: fmt0(cur.v), sub: times(cur.n) }],
      });
    }
    case "media_semana":
    case "media_dia": {
      const x = given ?? all;
      const from = x.from < first ? first : x.from, to = x.to > now ? now : x.to;
      const days = Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1);
      const r = await sum(s, x);
      return done(`Em média, você ${verb} ${fmt(Math.round((r.v / days) * (query.intent === "media_semana" ? 7 : 1)))} por ${query.intent === "media_semana" ? "semana" : "dia"}${of} ${inWhen(x)}.`, x, { rows: [{ label: "Total", value: fmt0(r.v), sub: `${days} dias` }] });
    }
    case "media_vez": {
      const x = given ?? all;
      const r = await sum(s, x);
      return done(r.n ? `Em média, ${fmt(Math.round(r.v / r.n))} por vez${of} ${inWhen(x)}.` : `Nada${of} ${inWhen(x)}.`, x, r.n ? { rows: [{ label: "Total", value: fmt0(r.v), sub: times(r.n) }] } : {});
    }
    case "quantas": {
      const r = await sum(s, p);
      return done(r.n ? `Foram ${times(r.n)}${of} ${inWhen(p)}, somando ${fmt0(r.v)} (${fmt0(r.v / r.n)} em média).` : `Nenhum lançamento${of} ${inWhen(p)}.`, p);
    }
    case "maiores": {
      const l = await list(s, p, "abs(t.amount_cents) desc, t.date desc", 5);
      return done(l.length ? `${inc ? "A maior entrada" : "O maior gasto"}${of} ${inWhen(p)} foi ${l[0].who}: ${fmt(l[0].v)}, em ${dayMonth(l[0].date)}.` : `Nada${of} ${inWhen(p)}.`, p, { rows: txRows(l) });
    }
    case "ultima": {
      const l = await list(s, given, "t.date desc, t.id desc", 4);
      return done(l.length ? `A última vez${of} foi em ${dayMonth(l[0].date)}: ${fmt(l[0].v)}, ${l[0].who}.` : `Não achei nada${of}.`, given, { rows: txRows(l) });
    }
    case "lista": {
      const [l, r] = await Promise.all([list(s, p, "t.date desc, t.id desc", 10), sum(s, p)]);
      return done(r.n ? `${times(r.n)}${of} ${inWhen(p)}, somando ${fmt0(r.v)}.${r.n > 10 ? " Os 10 mais recentes:" : ""}` : `Nada${of} ${inWhen(p)}.`, p, { rows: txRows(l) });
    }
    case "onde": {
      const [l, r] = await Promise.all([groupBy(s, p, narrow ? WHO : CAT, 8), sum(s, p)]);
      return done(l.length ? `${inc ? "A maior parte veio de" : "O que mais pesou foi"} ${l[0].k}: ${fmt0(l[0].v)}, ${pct(l[0].v, r.v)}% do que você ${verb}${of} ${inWhen(p)}.` : `Nada${of} ${inWhen(p)}.`, p, {
        rows: l.map((x) => ({ label: x.k, value: fmt0(x.v), sub: `${pct(x.v, r.v)}% · ${times(x.n)}` })),
      });
    }
    case "parcela": {
      const base = { cats: [], tag: null, words: [], kinds: [] };
      const [r, out, inn] = await Promise.all([sum(s, p), sum({ ...base, dir: "out" }, p), sum({ ...base, dir: "in" }, p)]);
      if (inc || !narrow) return done(inn.v ? `Você gastou ${pct(out.v, inn.v)}% do que entrou ${inWhen(p)}: ${fmt0(out.v)} de ${fmt0(inn.v)}.` : `Nada entrou ${inWhen(p)}, então não dá para calcular a porcentagem.`, p);
      return done(out.v ? `${subject} foi ${pct(r.v, out.v)}% do seu gasto ${inWhen(p)}: ${fmt0(r.v)} de ${fmt0(out.v)}.${inn.v ? ` É ${pct(r.v, inn.v)}% do que entrou.` : ""}` : `Sem gastos ${inWhen(p)}.`, p);
    }
    case "qual_mes":
    case "mes_a_mes": {
      const src = given && (monthsOf(given)?.length ?? 0) > 1 ? monthsOf(given)! : monthsOf({ from: `${monthOf(first)}-01`, to: thisMonth.to, label: "" })!.slice(-12);
      const data = (await byMonth(src)).filter((d) => d.ym >= monthOf(first));
      if (!data.length) return done("Não há dados nesse período.", given);
      const range = { from: `${data[0].ym}-01`, to: monthPeriod(data[data.length - 1].ym).to, label: rangeLabel(data[0].ym, data[data.length - 1].ym) };
      const least = /\b(menos|menor)\b/i.test(question);
      // "Em que mês gastei menos" só faz sentido entre meses completos.
      const full = data.filter((d) => fullMonths(null).includes(d.ym));
      const sorted = [...(least && full.length ? full : data)].sort((a, b) => (least ? a.v - b.v : b.v - a.v));
      if (data.some((d) => d.ym === ym)) notes.push(`${monthLong(ym)} ainda está em andamento.`);
      if (data.some((d) => d.ym === monthOf(first)) && !first.endsWith("-01")) notes.push(`${monthLong(monthOf(first))} só tem dados a partir do dia ${Number(first.slice(8))}.`);
      return done(`O mês em que você ${least ? "menos" : "mais"} ${verb}${of} foi ${monthLong(sorted[0].ym)}: ${fmt0(sorted[0].v)}.`, range, {
        rows: (query.intent === "qual_mes" ? sorted : data).map((d) => ({ label: monthLong(d.ym), value: fmt0(d.v), sub: times(d.n) })),
      });
    }
    case "comparar": {
      // Duas categorias no mesmo período.
      if (query.cats.length > 1 && query.periods.length < 2 && !query.vsAvg) {
        const rows = await Promise.all(query.cats.map(async (id, i) => ({ name: catNames[i], ...(await sum({ ...s, cats: [id] }, p)) })));
        rows.sort((a, b) => b.v - a.v);
        return done(`${inWhen(p)}, ${rows[0].name} ficou na frente: ${fmt0(rows[0].v)}, contra ${fmt0(rows[1].v)} de ${rows[1].name}.`, p, { rows: rows.map((r) => ({ label: r.name, value: fmt0(r.v), sub: times(r.n) })) });
      }
      const ps = [...query.periods].sort((a, b) => (a.from < b.from ? 1 : -1));
      let cur = ps[0] ?? thisMonth;
      let ref: Period | null = ps[1] ?? null;
      const curMonth = monthsOf(cur);
      if (query.vsAvg) {
        const months = fullMonths(null).filter((m) => m !== monthOf(cur.from)).slice(-3);
        if (curMonth?.length !== 1 || !months.length) return done("Ainda não há meses completos suficientes para comparar com a média.", cur);
        const day = cur.to >= now ? Number(now.slice(8)) : 31;
        const vals = await Promise.all(months.map((m) => sum(s, { from: `${m}-01`, to: `${m}-${String(Math.min(day, daysInMonth(m))).padStart(2, "0")}`, label: m })));
        const avg = vals.reduce((t, v) => t + v.v, 0) / months.length;
        const r = await sum(s, cur);
        if (day < 31) notes.push(`Comparei só até o dia ${day} de cada mês, para ser justo com o mês em andamento.`);
        return done(avg ? `${inWhen(cur)} você ${verb} ${fmt0(r.v)}${of}, ${pct(Math.abs(r.v - avg), avg)}% ${r.v >= avg ? "acima" : "abaixo"} da sua média (${fmt0(avg)}).` : `Você não ${verb} nada${of} nos meses anteriores, então não há média.`, cur, {
          rows: [{ label: cur.label, value: fmt0(r.v), sub: times(r.n) }, ...vals.map((v, i) => ({ label: monthLong(months[i]), value: fmt0(v.v), sub: times(v.n) }))],
        });
      }
      if (!ref) {
        if (curMonth && curMonth.length > 1) return answerAs("mes_a_mes");
        if (cur.from < thisMonth.from && curMonth) [cur, ref] = [thisMonth, cur];
        else if (curMonth) ref = monthPeriod(addMonths(monthOf(cur.from), -1));
        else {
          const len = Math.round((Date.parse(cur.to) - Date.parse(cur.from)) / 864e5) + 1;
          const back = (iso: string) => new Date(Date.parse(iso) - len * 864e5).toISOString().slice(0, 10);
          ref = { from: back(cur.from), to: back(cur.to), label: "período anterior" };
        }
      }
      // Mês em andamento contra mês fechado: corta os dois no mesmo dia. Entradas não, porque o salário cai no fim do mês.
      if (!inc && monthOf(cur.from) === ym && monthsOf(cur)?.length === 1 && monthsOf(ref)?.length === 1) {
        const m = monthOf(ref.from);
        const day = Math.min(Number(now.slice(8)), daysInMonth(m));
        ref = { ...ref, to: `${m}-${String(day).padStart(2, "0")}` };
        notes.push(`Comparei do dia 1 ao dia ${day} nos dois meses, porque ${monthLong(ym)} ainda não acabou.`);
      }
      const [a, b] = await Promise.all([sum(s, cur), sum(s, ref)]);
      let rows: Row[] = [{ label: cur.label, value: fmt0(a.v), sub: times(a.n) }, { label: ref.label, value: fmt0(b.v), sub: times(b.n) }];
      const [ga, gb] = await Promise.all([groupBy(s, cur, narrow ? WHO : CAT), groupBy(s, ref, narrow ? WHO : CAT)]);
      const diffs = [...new Set([...ga, ...gb].map((x) => x.k))]
        .map((k) => ({ k, a: ga.find((x) => x.k === k)?.v ?? 0, b: gb.find((x) => x.k === k)?.v ?? 0 }))
        .filter((d) => d.a !== d.b).sort((x, y) => Math.abs(y.a - y.b) - Math.abs(x.a - x.b)).slice(0, 5);
      if (diffs.length > 1) rows = [...rows, ...diffs.map((d) => ({ label: d.k, value: `${d.a > d.b ? "+" : "−"} ${fmt0(Math.abs(d.a - d.b))}`, sub: `${fmt0(d.b)} → ${fmt0(d.a)}` }))];
      const d = a.v - b.v;
      return done(
        `${inWhen(cur)} você ${verb} ${fmt0(a.v)}${of}, ${d === 0 ? "o mesmo que" : `${fmt0(Math.abs(d))} a ${d > 0 ? "mais" : "menos"} que`} ${ref.label === "período anterior" ? "no" : "em"} ${ref.label} (${fmt0(b.v)}${b.v && d ? `, ${d > 0 ? "+" : "−"}${pct(Math.abs(d), b.v)}%` : ""}).`,
        cur, { rows },
      );
    }
    default: {
      if (query.periods.length > 1) {
        const rows = await Promise.all(query.periods.map(async (x) => ({ x, ...(await sum(s, x)) })));
        const range = { from: query.periods.map((x) => x.from).sort()[0], to: query.periods.map((x) => x.to).sort().reverse()[0], label: query.periods.map((x) => x.label).join(" e ") };
        return { ...done(`Você ${verb} ${fmt0(rows.reduce((t, r) => t + r.v, 0))}${of} somando ${range.label}.`, range, { rows: rows.map((r) => ({ label: r.x.label, value: fmt0(r.v), sub: times(r.n) })) }), href: undefined };
      }
      const r = await sum(s, p);
      const rows: Row[] = [];
      if (s.cats.length > 1) for (const g of await groupBy(s, p, CAT)) rows.push({ label: g.k, value: fmt0(g.v), sub: times(g.n) });
      if (!given && narrow) {
        const t = await sum(s, all);
        rows.push({ label: `Desde ${dayMonth(first)}`, value: fmt0(t.v), sub: times(t.n) });
        notes.push("Sem período na pergunta, usei o mês atual.");
      }
      return done(r.n ? `Você ${verb} ${fmt0(r.v)}${of} ${inWhen(p)}, em ${times(r.n)}.` : `Você não ${verb} nada${of} ${inWhen(p)}.`, p, rows.length ? { rows } : {});
    }
  }

  // Uma comparação de vários meses é, na prática, a lista mês a mês.
  async function answerAs(intent: Query["intent"]): Promise<Answer> {
    const src = monthsOf(query.periods[0])!.filter((m) => m >= monthOf(first!));
    if (!src.length) return done("Não há dados nesse período.", query.periods[0]);
    const data = await byMonth(src);
    query.intent = intent;
    if (src[0] === monthOf(first!) && !first!.endsWith("-01")) notes.push(`${monthLong(src[0])} só tem dados a partir do dia ${Number(first!.slice(8))}.`);
    const a = data[0], b = data[data.length - 1];
    return done(`De ${monthLong(a.ym)} a ${monthLong(b.ym)}, o que você ${verb}${of} foi de ${fmt0(a.v)} para ${fmt0(b.v)}.`, { from: `${src[0]}-01`, to: monthPeriod(b.ym).to, label: rangeLabel(a.ym, b.ym) }, {
      rows: data.map((d) => ({ label: monthLong(d.ym), value: fmt0(d.v), sub: times(d.n) })),
    });
  }
}
