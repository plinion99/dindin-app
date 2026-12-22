import "server-only";
import { randomBytes, scrypt } from "node:crypto";
import { promisify } from "node:util";
import { endAllSessions } from "./gate";
import { same, sign } from "./session";
import { getSetting, setSetting } from "./settings";

// A primeira senha vem de APP_PASSWORD. Ao trocar dentro do app, a nova fica no banco, embaralhada com scrypt.
// Trocar APP_PASSWORD na Vercel volta a valer por cima: é a saída para quem perdeu a senha e o e-mail.
const KEY = "senha";
const env = () => process.env.APP_PASSWORD ?? "";
const mark = () => sign(`senha|${env()}`);
const hash = async (password: string, salt: string) => ((await promisify(scrypt)(password, salt, 32)) as Buffer).toString("hex");

export const passwordProblem = (p: string) =>
  p.length < 12 ? "Use pelo menos 12 caracteres." : p.length > 200 ? "Essa senha é longa demais." : new Set(p).size < 5 ? "Essa senha é fácil de adivinhar." : null;

export async function passwordOk(input: string) {
  if (!input || input.length > 200) return false;
  const [from, salt, saved] = ((await getSetting(KEY)) ?? "").split(".");
  if (saved && same(from, mark())) return same(await hash(input, salt), saved);
  return !!env() && same(sign(input), sign(env()));
}

// Senha nova derruba todos os aparelhos.
export async function setPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  await setSetting(KEY, `${mark()}.${salt}.${await hash(password, salt)}`);
  await endAllSessions();
}
