import "server-only";
import { getSecret } from "./secrets";

// Cliente mínimo da API da Pluggy (https://docs.pluggy.ai).
// Credenciais: coladas no app (ver secrets.ts) ou PLUGGY_CLIENT_ID e PLUGGY_CLIENT_SECRET no servidor.
const BASE = "https://api.pluggy.ai";

const g = globalThis as unknown as { __pluggyKey?: { key: string; exp: number; id: string; secret: string } };

async function apiKey() {
  const [id, secret] = await Promise.all([getSecret("pluggy_client_id"), getSecret("pluggy_client_secret")]);
  if (!id || !secret) throw new Error("Faltam as chaves da Pluggy. Cole em Ajustes.");
  // A chave vale 2 horas; renovamos com folga (ou antes, se você trocar as credenciais).
  const k = g.__pluggyKey;
  if (k && k.exp > Date.now() && k.id === id && k.secret === secret) return k.key;
  const key = await login(id, secret);
  g.__pluggyKey = { key, exp: Date.now() + 100 * 60 * 1000, id, secret };
  return key;
}

// Também serve para conferir as credenciais antes de guardar.
export async function login(clientId: string, clientSecret: string) {
  const res = await fetch(`${BASE}/auth`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ clientId, clientSecret }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    if (body?.codeDescription === "CLIENT_SECRET_EXPIRED") throw new Error("A chave secreta da Pluggy venceu (dura 180 dias). Gere outra no painel da Pluggy.");
    throw new Error(`A Pluggy não aceitou os códigos (${res.status}). Copie de novo o Client ID e o Client Secret, inteiros.`);
  }
  const { apiKey: key } = (await res.json()) as { apiKey: string };
  return key;
}

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { "X-API-KEY": await apiKey() },
    cache: "no-store",
    signal: AbortSignal.timeout(20000),
  });
  if (res.status === 404) throw new Error("A Pluggy não encontrou esse banco. Copie o itemId em Acesso via API › Conexões na API. O Client ID e o ID da Carteira não funcionam aqui.");
  if (!res.ok) throw new Error(`Erro da Pluggy (${res.status}) em ${path.split("?")[0]}.`);
  return (await res.json()) as T;
}

export type PItem = {
  id: string;
  status: string; // UPDATED | UPDATING | LOGIN_ERROR | OUTDATED ...
  executionStatus?: string;
  consentExpiresAt?: string | null;
  lastUpdatedAt?: string | null;
  connector?: { name?: string } | null;
  error?: { code?: string; message?: string } | null;
};
export type PAccount = {
  id: string; type: "BANK" | "CREDIT"; subtype?: string; name?: string; marketingName?: string | null;
  number?: string; balance?: number; owner?: string | null; taxNumber?: string | null;
};
type Party = { name?: string | null } | null;
export type PTransaction = {
  id: string; date: string; description?: string | null; descriptionRaw?: string | null; amount: number;
  type?: "DEBIT" | "CREDIT"; status?: string;
  paymentData?: { payer?: Party; receiver?: Party } | null;
  category?: string | null; categoryId?: string | null;
  merchant?: { name?: string | null; businessName?: string | null; category?: string | null; cnae?: string | null } | null;
};

export const getItem = (itemId: string) => get<PItem>(`/items/${encodeURIComponent(itemId)}`);

export async function listAccounts(itemId: string) {
  const r = await get<{ results: PAccount[] }>(`/accounts?itemId=${encodeURIComponent(itemId)}&pageSize=500`);
  return r.results;
}

// Todas as transações de uma conta desde uma data (paginação por cursor).
export async function listTransactions(accountId: string, dateFrom: string) {
  const out: PTransaction[] = [];
  let path: string | null = `/v2/transactions?accountId=${encodeURIComponent(accountId)}&dateFrom=${dateFrom}`;
  for (let page = 0; path && page < 50; page++) {
    const r: { results: PTransaction[]; next: string | null } = await get(path);
    out.push(...r.results);
    path = r.next ? `/v2/transactions${r.next.startsWith("?") ? r.next : `?${r.next}`}` : null;
  }
  return out;
}

export type PInvestment = {
  id: string; name: string; code?: string | null; type?: string | null; subtype?: string | null; issuer?: string | null;
  balance?: number | null; amount?: number | null; amountOriginal?: number | null; amountWithdrawal?: number | null;
  taxes?: number | null; taxes2?: number | null;
  rate?: number | null; rateType?: string | null; fixedAnnualRate?: number | null;
  dueDate?: string | null; status?: string | null;
};

// Investimentos de uma conexão (paginação por página).
export async function listInvestments(itemId: string) {
  const out: PInvestment[] = [];
  for (let page = 1; page <= 20; page++) {
    const r = await get<{ results: PInvestment[]; totalPages?: number }>(`/investments?itemId=${encodeURIComponent(itemId)}&pageSize=500&page=${page}`);
    out.push(...r.results);
    if (!r.totalPages || page >= r.totalPages) break;
  }
  return out;
}
