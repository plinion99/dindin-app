import "server-only";
import installed from "../../novidades.json";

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

export type Update = { version: string; items: string[]; url: string | null };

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
    return { version, items: fresh.flatMap((r) => r.itens).slice(0, 12), url: copyUrl() };
  } catch {
    return null;
  }
}

// A Vercel informa de qual repositório esta cópia saiu.
function copyUrl() {
  const repo = `${process.env.VERCEL_GIT_REPO_OWNER ?? ""}/${process.env.VERCEL_GIT_REPO_SLUG ?? ""}`;
  return process.env.VERCEL_GIT_PROVIDER === "github" && REPO.test(repo) ? `https://github.com/${repo}` : null;
}
