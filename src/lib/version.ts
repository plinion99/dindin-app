import "server-only";
import installed from "../../novidades.json";
import { getSecret, setSecret } from "./secrets";

// novidades.json tem todas as versões, da mais nova para a mais antiga. A primeira é a desta cópia.
// O app compara com o mesmo arquivo no repositório público de onde as cópias saem.
export type Release = { versao: string; data: string; itens: string[] };
export const VERSION = installed[0].versao;

const SOURCE = process.env.DINDIN_ORIGEM || "plinion99/dindin-app";
const REPO = /^[\w.-]+\/[\w.-]+$/;
const SEMVER = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;

export function newer(a: string, b: string) {
  const x = a.split(".").map(Number), y = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

// Vem da internet: só aceita o formato esperado, e em tamanho razoável.
export function readReleases(data: unknown): Release[] {
  if (!Array.isArray(data)) return [];
  return data.slice(0, 50).flatMap((r) => {
    if (!r || typeof r.versao !== "string" || !SEMVER.test(r.versao) || !Array.isArray(r.itens)) return [];
    const itens = r.itens.filter((i: unknown): i is string => typeof i === "string").slice(0, 12).map((i: string) => i.slice(0, 200));
    return [{ versao: r.versao, data: typeof r.data === "string" ? r.data.slice(0, 10) : "", itens }];
  });
}

export type Update = { version: string; items: string[]; url: string | null; repo: string | null; hasKey: boolean };

// null: está em dia, ou não deu para conferir agora (nunca atrapalha o uso do app).
export async function checkUpdate(): Promise<Update | null> {
  if (!REPO.test(SOURCE)) return null;
  try {
    const res = await fetch(`https://raw.githubusercontent.com/${SOURCE}/main/novidades.json`, {
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return null;
    const fresh = readReleases(await res.json()).filter((r) => newer(r.versao, VERSION));
    if (!fresh.length) return null;
    const version = fresh.reduce((a, r) => (newer(r.versao, a) ? r.versao : a), VERSION);
    return { version, items: fresh.flatMap((r) => r.itens).slice(0, 12), url: copyUrl(), repo: copyRepo()?.split("/")[1] ?? null, hasKey: !!(await getSecret("github_token")) };
  } catch {
    return null;
  }
}

// Traz a versão nova para a cópia no GitHub (o mesmo que "Sync fork"); a Vercel publica sozinha em seguida.
// A chave só é guardada depois de funcionar.
export async function applyUpdate(typed?: string): Promise<{ ok: boolean; message: string; badKey?: boolean }> {
  const repo = copyRepo();
  const token = typed || (await getSecret("github_token"));
  if (!repo) return { ok: false, message: "Esta cópia não está ligada ao GitHub, então não dá para atualizar por aqui." };
  if (!token) return { ok: false, badKey: true, message: "Cole a chave do GitHub." };
  let status: number;
  try {
    const res = await fetch(`https://api.github.com/repos/${repo}/merge-upstream`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "user-agent": "dindin" },
      body: JSON.stringify({ branch: process.env.VERCEL_GIT_COMMIT_REF || "main" }),
      signal: AbortSignal.timeout(20_000),
      cache: "no-store",
    });
    status = res.status;
  } catch {
    return { ok: false, message: "O GitHub não respondeu. Tente de novo daqui a pouco." };
  }
  if (status === 200) {
    if (typed) await setSecret("github_token", typed);
    return { ok: true, message: "Atualização pedida." };
  }
  if (status === 401) return { ok: false, badKey: true, message: "O GitHub não aceitou essa chave. Confira se copiou inteira, ou crie outra." };
  if (status === 403 || status === 404) return { ok: false, badKey: true, message: `A chave não alcança a sua cópia. Ao criar, escolha o repositório ${repo.split("/")[1]} e deixe Contents em “Read and write”.` };
  if (status === 409 || status === 422) return { ok: false, message: "O GitHub não conseguiu juntar a versão nova, porque o código da sua cópia foi alterado. Abra a cópia no GitHub e clique em Sync fork." };
  return { ok: false, message: `O GitHub respondeu com erro (${status}). Tente de novo daqui a pouco.` };
}

// A Vercel informa de qual repositório esta cópia saiu.
const copyUrl = () => { const repo = copyRepo(); return repo && `https://github.com/${repo}`; };
function copyRepo() {
  const repo = `${process.env.VERCEL_GIT_REPO_OWNER ?? ""}/${process.env.VERCEL_GIT_REPO_SLUG ?? ""}`;
  return process.env.VERCEL_GIT_PROVIDER === "github" && REPO.test(repo) ? repo : null;
}
