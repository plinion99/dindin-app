import "server-only";
import { one, q } from "./db";

export async function getSetting(key: string) {
  return (await one<{ value: string }>("select value from settings where key = $1", [key]))?.value ?? null;
}
export async function setSetting(key: string, value: string | null) {
  if (!value) await q("delete from settings where key = $1", [key]);
  else await q("insert into settings(key, value) values ($1,$2) on conflict (key) do update set value = excluded.value, updated_at = now()", [key, value]);
}

// Soma 1 e devolve o total, de uma vez só: tentativas simultâneas não furam o limite.
export async function bump(key: string) {
  return Number((await one<{ value: string }>(
    `insert into settings(key, value) values ($1, '1')
     on conflict (key) do update set value = (settings.value::int + 1)::text, updated_at = now() returning value`, [key],
  ))!.value);
}

// ---------- gasto com IA ----------
// Nenhuma chamada paga acontece sozinha: o consultor só roda quando você manda mensagem,
// e a categorização de lojas novas só roda se estiver ligada em Ajustes.
export const autoGuessOn = async () => (await getSetting("ia_categorias")) === "sim";

const DEFAULT_LIMIT_USD = 5;
export async function aiBudget() {
  const [limit, spent] = await Promise.all([
    getSetting("ia_limite_usd"),
    one<{ v: number }>(
      `select coalesce(sum(cost_micros), 0)::float8 v from advisor_usage
       where date_trunc('month', created_at at time zone 'America/Sao_Paulo') = date_trunc('month', now() at time zone 'America/Sao_Paulo')`,
    ),
  ]);
  const limitUsd = limit == null ? DEFAULT_LIMIT_USD : Number(limit);
  const spentUsd = (spent?.v ?? 0) / 1e6;
  return { limitUsd, spentUsd, over: spentUsd >= limitUsd };
}

type Usage = {
  input_tokens: number; output_tokens: number;
  cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null;
  server_tool_use?: { web_search_requests?: number | null } | null;
};
// Preço do Claude Opus 5.5, em dólares por milhão de tokens (= milionésimos por token).
const PRICE = { in: 4, out: 20, read: 0.2, write: 5, search: 10_000 };
export async function logUsage(kind: "consultor" | "categorias", u: Usage) {
  const read = u.cache_read_input_tokens ?? 0;
  const write = u.cache_creation_input_tokens ?? 0;
  const cost = u.input_tokens * PRICE.in + u.output_tokens * PRICE.out + read * PRICE.read + write * PRICE.write
    + (u.server_tool_use?.web_search_requests ?? 0) * PRICE.search;
  await q("insert into advisor_usage(kind, cost_micros, tokens_in, tokens_out) values ($1,$2,$3,$4)", [
    kind, Math.ceil(cost), u.input_tokens + read + write, u.output_tokens,
  ]);
}
