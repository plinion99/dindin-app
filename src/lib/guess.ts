import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { q } from "./db";
import { normalize, suggestPattern } from "./categorize";
import { getProfile } from "./profile";
import { aiConfigured, getSecret } from "./secrets";
import { aiBudget, autoGuessOn, getSetting, logUsage, setSetting } from "./settings";

// Categoria provisória para o que ainda não foi revisado.
// Ordem: categoria que o banco informa → palavras conhecidas no nome → IA com pesquisa na web (só empresas).
// O palpite fica em category_id com status 'review': entra nos relatórios e vem pré-selecionado na revisão.

type Cat = { id: number; name: string; key: string | null; kind: string };

// Categorias da Pluggy (em inglês ou português) → categorias do app. Vale a primeira que bater:
// as específicas vêm antes ("Taxi" antes de "Tax", "Gas stations" antes de "Gas").
const BANK_MAP: [RegExp, string][] = [
  [/same person|mesma titularidade|own account|investment|fixed income|mutual fund|investimento/i, "Transferência própria"],
  [/delivery/i, "Delivery"],
  [/taxi|ride-hailing|public transport|car rental|bicycle|automotive|gas station|fuel|combust|parking|estacion|\btolls?\b|ped[aá]gio|vehicle|ve[ií]culo|traffic|transporta?t|airport|airline|a[eé]re[ao]/i, "Transporte"],
  [/accommodation|hosped|mileage|bus ticket|travel|viage|leisure|lazer|entertain|\btickets?\b|ingresso|cinema|stadium|museum|gaming|gambling|lottery|online bet/i, "Lazer"],
  [/urban land|\btax(es)?\b|imposto|tributo/i, "Impostos e PJ"],
  [/grocer|supermarket|supermercado/i, "Mercado"],
  [/stream|digital service|subscription|assinatura|software/i, "Assinaturas"],
  [/\bloans?\b|interests?\b|overdraft|juros|\bfees?\b|tarifa|financing|financiamento|empr[eé]stimo/i, "Dívidas"],
  [/educa|school|escola|course|curso|university|kindergarten/i, "Educação"],
  [/health|sa[uú]de|pharma|farm[aá]c|hospital|clinic|dentist|optometry|wellness|\bgyms?\b|fitness|academia/i, "Saúde"],
  [/\brent\b|aluguel|housing|houseware|moradia|utilit|electricity|energia|\bwater\b|[aá]gua|\bgas\b|internet|telecom|\bmobile\b|telefon|\btv\b|condom/i, "Moradia"],
  [/eating out|restaurant|food and drink|aliment|bakery|padaria|caf[eé]\b/i, "Comer fora"],
  [/cloth|vestu|electronics|eletr[oô]n|pet supplies|kids|toys|bookstore|sports goods|office supplies/i, "Compras"],
];
// Rótulo largo demais: o banco chama de "Shopping" até padaria. Só vale se o nome da loja não disser nada.
const BROAD_MAP: [RegExp, string][] = [[/shopping|compras|department|\bstore\b|\bloja/i, "Compras"]];

// Nomes que aparecem nos extratos e cuja categoria é óbvia.
const NAME_MAP: [RegExp, string][] = [
  [/\b(IFOOD|KEETA|RAPPI|ZE DELIVERY|AIQFOME|DELIVERY)\b/, "Delivery"],
  [/\b(UBER|99 ?POP|99APP|99 ?TECNOLOGIA|INDRIVE|BUSER|LOCALIZA|MOVIDA|AUTO ?POSTO|BILHETE UNICO|SPTRANS|TOP SP|CABIFY|POSTO|SHELL|IPIRANGA|PETROBRAS|COMBUSTIV|ESTACIONAMENTO|SEM PARAR|CONECTCAR|VELOE|PEDAGIO|METRO|TRENSURB|LATAM|GOL LINHAS|AZUL LINHAS)\b/, "Transporte"],
  [/\b(SUPERMERCADO|MERCADO|MERCADOS|ATACAD|ATACADAO|ASSAI|ZAFFARI|PAO DE ACUCAR|EXTRA HIPER|SAMS CLUB|SAM S CLUB|GUANABARA|MUNDIAL|PREZUNIC|HORTIFRUTTI|SACOLAO|MERCEARIA|MINUTO PAO|ST MARCHE|BISTEK|ANGELONI|CONDOR|MUFFATO|CARREFOUR|BIG|NACIONAL|OXXO|CONVENIENCIA|HORTIFRUTI|ACOUGUE)\b/, "Mercado"],
  [/\b(FARMACIA|FARMA|DROGASIL|DROGARIA|DROGA|PANVEL|RAIA|PAGUE MENOS|HOSPITAL|CLINICA|LABORATORIO|ODONTO|UNIMED|ACADEMIA|SMART FIT|GYMPASS|WELLHUB)\b/, "Saúde"],
  [/\b(NETFLIX|SPOTIFY|GLOBO|GLOBOPLAY|DISNEY|HBO|MAX|PRIME ?VIDEO|PRIMEVIDEO|PRIME CANAIS|APPLE|GOOGLE|YOUTUBE|DEEZER|CANVA|ADOBE|NOTION|OPENAI|ANTHROPIC|CLAUDE|ICLOUD|MICROSOFT)\b/, "Assinaturas"],
  [/\b(ENERGIA|ELETRICA|CEEE|EQUATORIAL|CEMIG|ENEL|COPEL|LIGHT|SABESP|CORSAN|DMAE|SANEAMENTO|ALUGUEL|CONDOMINIO|VIVO|CLARO|TIM|OI|NET SERVICOS)\b/, "Moradia"],
  [/\b(DAS|SIMPLES NACIONAL|RECEITA FEDERAL|DARF|PREFEITURA|SECRETARIA DA FAZENDA|SEFAZ|CONTABILIZEI|AGILIZE|IPVA|IPTU|CONTABIL|CONTABILIDADE)\b/, "Impostos e PJ"],
  [/\b(AMAZON|MERCADO LIVRE|MERCADOLIVRE|SHOPEE|SHEIN|ALIEXPRESS|MAGAZINE|MAGALU|RENNER|RIACHUELO|H ?& ?M|HENNES|C ?& ?A|ZARA|DECATHLON|LEROY MERLIN|HAVAIANAS|PETZ|COBASI|PETLOVE|BOTICARIO|NATURA|SEPHORA|TEMU|CASAS BAHIA|FAST SHOP|CENTAURO|NETSHOES|KABUM|AMERICANAS)\b/, "Compras"],
  [/\b(CHURRASCARIA|CHOPERIA|RESTAURANTE|LANCHONETE|LANCHES|MC ?DONALDS|ARCOS DOURADOS|BK BRASIL|SUBWAY|OUTBACK|HABIBS|STARBUCKS|CACAU SHOW|BOTECO|PIZZARIA|PIZZA|HAMBURGUERIA|BURGER|BAR|CAFE|CAFETERIA|CONFEITARIA|SORVETERIA|FOODTRUCK|JUICE|SUCOS|FOOD AND DRINK|SUSHI|RAMEN|ACAI|DONUTS|PADARIA)\b/, "Comer fora"],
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

type Pending = { id: number; description: string; amount_cents: number; bank_category: string | null; merchant: string | null; holder: string; kind: string };

const METHOD = "2";
export async function guessPending({ useAI = true } = {}) {
  // Os palpites melhoraram: refaz uma vez os que ainda esperam revisão. O que já foi confirmado não muda.
  if ((await getSetting("palpites")) !== METHOD) {
    await q("update transactions set category_id = null, guess_source = null where status = 'review' and guess_source is not null");
    await setSetting("palpites", METHOD);
  }
  const cats = await q<Cat>("select id, name, key, kind from categories");
  const pending = await q<Pending>(
    `select t.id, t.description, t.amount_cents, t.bank_category, t.merchant, a.holder, a.kind
     from transactions t join accounts a on a.id = t.account_id where t.status = 'review' and t.category_id is null order by t.date desc limit 10000`,
  );
  if (!pending.length) return { guessed: 0, ai: 0 };
  const owners = (await q<{ owner: string }>("select distinct owner from pluggy_accounts where owner is not null"))
    .map((o) => normalize(o.owner))
    .filter((o) => o.length > 5);
  const cache = new Map(
    (await q<{ key: string; category_id: number | null }>("select key, category_id from merchant_guesses")).map((r) => [r.key, r.category_id]),
  );
  // Os palpites vão para o banco de uma vez só, no fim.
  const found: { id: number; cat: number; src: string }[] = [];
  const set = (id: number, cat: Cat, source: string) => { found.push({ id, cat: cat.id, src: source }); };
  const hasCard = !!(await q("select 1 from pluggy_accounts where type = 'CREDIT' and account_id is not null and not ignored limit 1")).length;

  const hasPj = (await getProfile()).pj !== "nao";
  const own = byName(cats, "Transferência própria");
  const unknown = new Map<string, { name: string; sample: string; amount: number; ids: number[] }>();
  for (const t of pending) {
    const who = t.merchant || counterpart(t.description);
    const n = normalize(who);
    const text = normalize(t.description);
    // Pix para você mesmo em outro banco = transferência própria.
    // Guardar ou resgatar da caixinha/RDB é dinheiro seu mudando de lugar, não gasto nem renda.
    // Pagar a fatura também, quando o cartão está aqui: as compras dele já contam uma a uma.
    const mine = (n.length > 5 && owners.some((o) => n.includes(o) || o.includes(n)))
      || /\b(RDB|CAIXINHA|CDB)\b|APLICACAO|RESGATE/.test(text)
      || (t.kind === "credito" && t.amount_cents > 0 && /\bPAGAMENTO|\bPAGTO|\bPGTO/.test(text) && !/ESTORNO|REEMBOLSO/.test(text))
      || (hasCard && t.kind !== "credito" && t.amount_cents < 0 && (/credit card payment/i.test(t.bank_category ?? "") || /\b(PAGAMENTO|PAGTO|PGTO)\b.*\bFATURA\b/.test(text)));
    if (mine && own) { set(t.id, own, "nome"); continue; }
    if (t.amount_cents > 0) {
      // Empresa pagando na conta PJ costuma ser cliente; o resto (reembolso, Pix de pessoa) fica em outras entradas.
      // Sem PJ, só vira salário o que o banco chama de salário ("Contrato PJ" é a chave da categoria Salário).
      const income = hasPj ? t.holder === "PJ" && isCompany(who) && !/REEMBOLSO|ESTORNO/.test(text)
        : /\b(SALARIO|FOLHA|PROVENTOS|REMUNERACAO)\b/.test(text) || /^(salary|sal[aá]rio)/i.test(t.bank_category ?? "");
      const c = byName(cats, income ? "Contrato PJ" : "Outras entradas");
      if (c) set(t.id, c, "nome");
      continue;
    }
    const pick = (map: [RegExp, string][], s: string) => {
      const hit = s ? map.find(([re]) => re.test(s)) : undefined;
      const c = hit ? byName(cats, hit[1]) : null;
      return fits(c, t.amount_cents) ? c : null;
    };
    const bankCat = pick(BANK_MAP, t.bank_category ?? "");
    if (bankCat) { set(t.id, bankCat, "banco"); continue; }
    // normalize() tira os números; o texto original entra junto para achar nomes como 99.
    const names = `${normalize(`${t.description} ${t.merchant ?? ""}`)} | ${`${t.description} ${t.merchant ?? ""}`.toUpperCase()}`;
    const nameCat = pick(NAME_MAP, names);
    if (nameCat) { set(t.id, nameCat, "nome"); continue; }
    const key = suggestPattern(who) || n.slice(0, 40);
    const known = cats.find((x) => x.id === cache.get(key)) ?? null;
    if (known && fits(known, t.amount_cents)) { set(t.id, known, "ia"); continue; }
    const broad = pick(BROAD_MAP, t.bank_category ?? "");
    if (broad) set(t.id, broad, "banco");
    if (cache.has(key) || !isCompany(who) || !key) continue;
    const u = unknown.get(key) ?? { name: who, sample: t.description, amount: 0, ids: [] };
    u.amount += -t.amount_cents;
    u.ids.push(t.id);
    unknown.set(key, u);
  }
  if (found.length) {
    await q(
      `update transactions t set category_id = x.cat, guess_source = x.src from jsonb_to_recordset($1::text::jsonb) as x(id int, cat int, src text)
       where t.id = x.id and t.status = 'review'`,
      [JSON.stringify(found)],
    );
  }
  const guessed = found.length;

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
