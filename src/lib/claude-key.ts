import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { getSetting, setSetting } from "./settings";

// Chave que o Claude da pessoa usa para entrar. No banco fica só a impressão dela: a chave aparece uma vez, ao criar.
const hash = (key: string) => createHash("sha256").update(key).digest("hex");

export async function newClaudeKey() {
  const key = `dindin_${randomBytes(32).toString("base64url")}`;
  await setSetting("claude_chave", hash(key));
  await setSetting("claude_uso", null);
  return key;
}

export const removeClaudeKey = () => Promise.all([setSetting("claude_chave", null), setSetting("claude_uso", null)]);

export async function claudeKeyOk(headers: Headers) {
  const sent = headers.get("authorization")?.replace(/^Bearer\s+/i, "") || headers.get("x-api-key");
  if (!sent?.startsWith("dindin_")) return false;
  const stored = await getSetting("claude_chave");
  return !!stored && timingSafeEqual(Buffer.from(hash(sent.trim())), Buffer.from(stored));
}

export async function claudeStatus(): Promise<"nada" | "criada" | "em uso"> {
  const [key, used] = await Promise.all([getSetting("claude_chave"), getSetting("claude_uso")]);
  return !key ? "nada" : used ? "em uso" : "criada";
}
