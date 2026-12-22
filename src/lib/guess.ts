import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { q } from "./db";
import { normalize, suggestPattern } from "./categorize";
import { getProfile } from "./profile";
import { aiConfigured, getSecret } from "./secrets";
import { aiBudget, autoGuessOn, logUsage } from "./settings";

// Categoria provisória para o que ainda não foi revisado.
// Ordem: categoria que o banco informa → palavras conhecidas no nome → IA com pesquisa na web (só empresas).
// O palpite fica em category_id com status 'review': entra nos relatórios e vem pré-selecionado na revisão.

type Cat = { id: number; name: string; key: string | null; kind: string };

// Categorias da Pluggy (em inglês ou português) → categorias do app.
const BANK_MAP: [RegExp, string][] = [
  [/same person|mesma titularidade|own account/i, "Transferência própria"],
  [/delivery/i, "Delivery"],
  [/grocer|supermarket|supermercado|mercado/i, "Mercado"],
  [/stream|digital service|subscription|assinatura|software/i, "Assinaturas"],
  [/tax|imposto|tributo/i, "Impostos e PJ"],
  [/loan|interest|juros|bank fee|tarifa|credit card payment|financ|empr[eé]stimo/i, "Dívidas"],
  [/educa|school|escola|course|curso|university|book/i, "Educação"],
  [/health|sa[uú]de|pharma|farm[aá]c|drug|hospital|clinic|dentist|gym|fitness|academia/i, "Saúde"],
  [/taxi|ride|uber|gas station|fuel|combust|parking|estacion|toll|ped[aá]gio|transport|vehicle|ve[ií]culo|airline|a[eé]re/i, "Transporte"],
  [/rent|aluguel|housing|moradia|utilit|electric|energia|water|[aá]gua|internet|telecom|mobile|telefon|condom/i, "Moradia"],
  [/eating out|restaurant|\bbar|food and drink|aliment|bakery|padaria|caf[eé]/i, "Comer fora"],
  [/leisure|lazer|entertain|travel|viage|accommodation|hosped|ticket|ingresso|game/i, "Lazer"],
  [/shopping|compras|cloth|vestu|electronic|eletr[oô]n|online|department|store|loja/i, "Compras"],
];

// Nomes que aparecem nos extratos e cuja categoria é óbvia.
const NAME_MAP: [RegExp, string][] = [
  [/\b(IFOOD|KEETA|RAPPI|ZE DELIVERY|AIQFOME|DELIVERY)\b/, "Delivery"],
  [/\b(UBER|99 ?POP|99APP|CABIFY|POSTO|SHELL|IPIRANGA|PETROBRAS|COMBUSTIV|ESTACIONAMENTO|SEM PARAR|CONECTCAR|VELOE|PEDAGIO|METRO|TRENSURB|LATAM|GOL LINHAS|AZUL LINHAS)\b/, "Transporte"],
  [/\b(SUPERMERCADO|MERCADO|MERCADOS|ATACAD|ATACADAO|ASSAI|ZAFFARI|CARREFOUR|BIG|NACIONAL|OXXO|CONVENIENCIA|HORTIFRUTI|ACOUGUE)\b/, "Mercado"],
  [/\b(FARMACIA|DROGARIA|DROGA|PANVEL|RAIA|PAGUE MENOS|HOSPITAL|CLINICA|LABORATORIO|ODONTO|UNIMED|ACADEMIA|SMART FIT|GYMPASS|WELLHUB)\b/, "Saúde"],
  [/\b(NETFLIX|SPOTIFY|GLOBO|GLOBOPLAY|DISNEY|HBO|MAX|PRIME ?VIDEO|PRIMEVIDEO|PRIME CANAIS|APPLE|GOOGLE|YOUTUBE|DEEZER|CANVA|ADOBE|NOTION|OPENAI|ANTHROPIC|CLAUDE|ICLOUD|MICROSOFT)\b/, "Assinaturas"],
  [/\b(ENERGIA|ELETRICA|CEEE|EQUATORIAL|CEMIG|ENEL|COPEL|LIGHT|SABESP|CORSAN|DMAE|SANEAMENTO|ALUGUEL|CONDOMINIO|VIVO|CLARO|TIM|OI|NET SERVICOS)\b/, "Moradia"],
  [/\b(DAS|SIMPLES NACIONAL|RECEITA FEDERAL|DARF|PREFEITURA|SECRETARIA DA FAZENDA|SEFAZ|CONTABILIZEI|AGILIZE|IPVA|IPTU|CONTABIL|CONTABILIDADE)\b/, "Impostos e PJ"],
  [/\b(AMAZON|MERCADO LIVRE|MERCADOLIVRE|SHOPEE|SHEIN|ALIEXPRESS|MAGAZINE|MAGALU|RENNER|RIACHUELO|H ?& ?M|HENNES|C ?& ?A|ZARA|CENTAURO|NETSHOES|KABUM|AMERICANAS)\b/, "Compras"],
  [/\b(CHURRASCARIA|CHOPERIA|RESTAURANTE|LANCHONETE|PIZZARIA|HAMBURGUERIA|BURGER|BAR|CAFE|CAFETERIA|CONFEITARIA|SORVETERIA|FOODTRUCK|JUICE|SUCOS|FOOD AND DRINK|SUSHI|RAMEN|ACAI|DONUTS|PADARIA)\b/, "Comer fora"],
  [/\b(CINEMA|CINEMARK|INGRESSO|SYMPLA|EVENTIM|STEAM|PLAYSTATION|XBOX|TEATRO)\b/, "Lazer"],
  [/\b(ESCOLA|CURSO|UDEMY|ALURA|HOTMART|FACULDADE|UNIVERSIDADE|LIVRARIA)\b/, "Educação"],
  [/\b(JUROS|IOF|TARIFA|EMPRESTIMO|FINANCIAMENTO|PARCELA)\b/, "Dívidas"],
];

const COMPANY = /\b(LTDA|S\.?A|S\/A|ME|EPP|EIRELI|MEI|COMERCIO|SERVICOS|INSTITUICAO|AGENCIA|TECNOLOGIA|BRASIL|DISTRIBUICAO|PAGAMENTO|PAGAMENTOS|LOJAS|MERCADOS|INDUSTRIA|ADVOCACIA|CONSULTORIA|RESTAURANTE|FARMACIA|COMUNICACAO|PARTICIPACOES)\b|\.COM\b|\d/;

// Parte da descrição que identifica quem recebeu ou pagou (depois de " - " ou "|").
function counterpart(desc: string) {
  const parts = desc.split(/ - |\|/);
  return (parts.length > 1 ? parts.slice(1).join(" ") : parts[0]).split("*")[0].trim();
}

// Só empresas vão para a pesquisa: nome de pessoa física nunca sai do app.
export function isCompany(name: string) {
  return COMPANY.test(normalize(name).replace(/[^A-Z0-9 .\/]/g, " "));
}

function byName(cats: Cat[], name: string) {
  return cats.find((c) => c.key === name) ?? cats.find((c) => c.name === name) ?? null;
}

function fits(cat: Cat | null, amount: number) {
  if (!cat) return false;
  if (cat.kind === "transfer") return true;
  return amount < 0 ? cat.kind === "out" : cat.kind === "in";
}

type Pending = { id: number; description: string; amount_cents: number; bank_category: string | null; merchant: string | null; holder: string };

export async function guessPending({ useAI = true } = {}) {
  const cats = await q<Cat>("select id, name, key, kind from categories");
  const pending = await q<Pending>(
    `select t.id, t.description, t.amount_cents, t.bank_category, t.merchant, a.holder
     from transactions t join accounts a on a.id = t.account_id where t.status = 'review' and t.category_id is null order by t.date desc limit 2000`,
  );
  if (!pending.length) return { guessed: 0, ai: 0 };
  const owners = (await q<{ owner: string }>("select distinct owner from pluggy_accounts where owner is not null"))
    .map((o) => normalize(o.owner))
    .filter((o) => o.length > 5);
  const cache = new Map(
    (await q<{ key: string; category_id: number | null }>("select key, category_id from merchant_guesses")).map((r) => [r.key, r.category_id]),
  );
  const set = async (id: number, cat: Cat | null, source: string) => {
    await q("update transactions set category_id = $1, guess_source = $2 where id = $3 and status = 'review'", [cat!.id, source, id]);
  };

  const hasPj = (await getProfile()).pj !== "nao";
  let guessed = 0;
  const unknown = new Map<string, { name: string; sample: string; amount: number; ids: number[] }>();
  for (const t of pending) {
    const who = t.merchant || counterpart(t.description);
    const n = normalize(who);
    // Pix para você mesmo em outro banco = transferência própria.
    if (n.length > 5 && owners.some((o) => n.includes(o) || o.includes(n))) {
      await set(t.id, byName(cats, "Transferência própria"), "nome");
      guessed++;
      continue;
    }
    // Guardar ou resgatar da caixinha/RDB é dinheiro seu mudando de lugar, não gasto nem renda.
    if (/\b(RDB|CAIXINHA|CDB)\b|APLICACAO|RESGATE/.test(normalize(t.description))) {
      const c = byName(cats, "Transferência própria");
      if (c) { await set(t.id, c, "nome"); guessed++; }
      continue;
    }
    if (t.amount_cents > 0) {
      // Empresa pagando na conta PJ costuma ser cliente; o resto (reembolso, Pix de pessoa) fica em outras entradas.
      // Sem PJ, só vira salário o que o banco chama de salário ("Contrato PJ" é a chave da categoria Salário).
      const text = normalize(t.description);
      const income = hasPj ? t.holder === "PJ" && isCompany(who) && !/REEMBOLSO|ESTORNO/.test(text) : /\b(SALARIO|FOLHA|PROVENTOS|REMUNERACAO)\b/.test(text);
      const c = byName(cats, income ? "Contrato PJ" : "Outras entradas");
      if (c) { await set(t.id, c, "nome"); guessed++; }
      continue;
    }
    const fromBank = t.bank_category ? BANK_MAP.find(([re]) => re.test(t.bank_category!)) : undefined;
    const bankCat = fromBank ? byName(cats, fromBank[1]) : null;
    if (fits(bankCat, t.amount_cents)) { await set(t.id, bankCat, "banco"); guessed++; continue; }
    const fromName = NAME_MAP.find(([re]) => re.test(normalize(`${t.description} ${t.merchant ?? ""}`)));
    const nameCat = fromName ? byName(cats, fromName[1]) : null;
    if (fits(nameCat, t.amount_cents)) { await set(t.id, nameCat, "nome"); guessed++; continue; }
    const key = suggestPattern(who) || n.slice(0, 40);
    if (cache.has(key)) {
      const cid = cache.get(key);
      const c = cats.find((x) => x.id === cid) ?? null;
      if (fits(c, t.amount_cents)) { await set(t.id, c, "ia"); guessed++; }
      continue;
    }
    if (!isCompany(who) || !key) continue;
    const u = unknown.get(key) ?? { name: who, sample: t.description, amount: 0, ids: [] };
    u.amount += -t.amount_cents;
    u.ids.push(t.id);
    unknown.set(key, u);
  }

  let ai = 0;
  if (useAI && unknown.size && (await aiConfigured()) && (await autoGuessOn()) && !(await aiBudget()).over) {
    // As empresas com mais dinheiro primeiro; no máximo 30 por vez.
    const batch = [...unknown.entries()].sort((a, b) => b[1].amount - a[1].amount).slice(0, 30);
    const answers = await askClaude(batch.map(([key, u]) => ({ key, name: u.name, sample: u.sample })), cats.filter((c) => c.kind === "out"));
    for (const [key, u] of batch) {
      const a = answers.get(key);
      const c = a ? byName(cats, a.category) : null;
      await q(
        "insert into merchant_guesses(key, category_id, note) values ($1,$2,$3) on conflict (key) do update set category_id = excluded.category_id, note = excluded.note",
        [key, c?.id ?? null, a?.note ?? null],
      );
      if (c && c.kind === "out") {
        await q("update transactions set category_id = $1, guess_source = 'ia' where id = any($2::int[]) and status = 'review'", [c.id, u.ids]);
        ai += u.ids.length;
      }
    }
  }
  return { guessed: guessed + ai, ai };
}

type Answer = { key: string; category: string; note: string };

// Uma chamada para todas as empresas do lote; a IA pesquisa as que não conhece.
async function askClaude(items: { key: string; name: string; sample: string }[], cats: Cat[]): Promise<Map<string, Answer>> {
  const client = new Anthropic({ apiKey: await getSecret("anthropic_api_key") });
  const hasPj = (await getProfile()).pj !== "nao";
  const tax = cats.find((c) => c.key === "Impostos e PJ")?.name;
  const names = cats.map((c) => c.name);
  const schema = {
    type: "object",
    properties: {
      items: {
        type: "array",
        items: {
          type: "object",
          properties: {
            key: { type: "string" },
            category: { type: "string", enum: [...names, "Não sei"] },
            note: { type: "string", description: "O que a empresa faz, em até 8 palavras" },
          },
          required: ["key", "category", "note"],
          additionalProperties: false,
        },
      },
    },
    required: ["items"],
    additionalProperties: false,
  };
  const prompt = `Estas são saídas de dinheiro de uma pessoa no Brasil${hasPj ? " (conta PF e conta PJ de um prestador de serviço)" : ""}.
Para cada empresa, diga em qual categoria o gasto provavelmente se encaixa. Se não reconhecer a empresa pelo nome, pesquise rapidamente na web o que ela faz (razão social, CNPJ, ramo).
Use "Não sei" só se mesmo depois de pesquisar não der para saber.${tax ? ` "${tax}" é para impostos, contador, advogado e taxas${hasPj ? " e custos da empresa" : ""}.` : ""}

Categorias: ${names.join(", ")}

Empresas (key | nome | descrição no extrato):
${items.map((i) => `${i.key} | ${i.name} | ${i.sample}`).join("\n")}`;

  const messages: Anthropic.Beta.Messages.BetaMessageParam[] = [{ role: "user", content: prompt }];
  for (let turn = 0; turn < 4; turn++) {
    const res = await client.beta.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low", format: { type: "json_schema", schema } },
      tools: [{ type: "web_search_20260318", name: "web_search", max_uses: 15, user_location: { type: "approximate", country: "BR" } }],
      messages,
    });
    await logUsage("categorias", res.usage);
    if (res.stop_reason === "pause_turn") {
      // A pesquisa ainda não terminou: devolve o que veio e deixa continuar.
      messages.push({ role: "assistant", content: res.content });
      continue;
    }
    if (res.stop_reason === "refusal") return new Map();
    const text = res.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    try {
      const parsed = JSON.parse(text) as { items: Answer[] };
      return new Map(parsed.items.filter((a) => a.category !== "Não sei").map((a) => [a.key, a]));
    } catch {
      return new Map();
    }
  }
  return new Map();
}
