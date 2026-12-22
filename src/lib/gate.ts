import "server-only";
import { randomBytes } from "node:crypto";
import { inBackground } from "./db";
import { COOKIE, PIN_COOKIE, readSession, sign, unlocked, type Session } from "./session";
import { getSetting, setSetting } from "./settings";

// Quem pode entrar. A época fica no banco e na memória por alguns segundos, para não consultar a cada clique.
const KEEP_MS = 20_000;
const g = globalThis as unknown as { __dindinEpoch?: { value: string; at: number } };

async function epoch(maxAge = KEEP_MS) {
  if (!g.__dindinEpoch || Date.now() - g.__dindinEpoch.at > maxAge) {
    const stored = await inBackground(() => getSetting("sessoes"));
    // Trocar APP_PASSWORD na Vercel também derruba as sessões.
    g.__dindinEpoch = { value: `${stored ?? ""}|${sign(`senha|${process.env.APP_PASSWORD ?? ""}`)}`, at: Date.now() };
  }
  return g.__dindinEpoch.value;
}
export const currentEpoch = () => epoch(0);

export async function endAllSessions() {
  await setSetting("sessoes", randomBytes(16).toString("hex"));
  g.__dindinEpoch = undefined;
}

type Jar = { get: (name: string) => { value: string } | undefined };

export async function getSession(jar: Jar): Promise<Session | null> {
  const token = jar.get(COOKIE)?.value;
  if (!token) return null;
  // Recusado com a época da memória: outra cópia do servidor pode ter acabado de mudar.
  return readSession(token, await epoch()) ?? readSession(token, await epoch(1000));
}

// "senha": precisa entrar · "pin": celular conhecido, falta o PIN · "ok": pode ver os dados
export async function access(jar: Jar): Promise<{ state: "senha" | "pin" | "ok"; session: Session | null }> {
  const session = await getSession(jar);
  if (!session) return { state: "senha", session };
  return { state: unlocked(session, jar.get(PIN_COOKIE)?.value) ? "ok" : "pin", session };
}
