import { createHmac, timingSafeEqual } from "node:crypto";

// Sessão de uma pessoa só: cookie com validade, tipo de aparelho e assinatura HMAC.
//   fixo     computador com "manter conectado": 30 dias
//   aba      computador sem marcar: some ao fechar o navegador e nunca passa de 12 horas
//   celular  30 dias, mas só abre junto com o PIN (cookie curto abaixo)
export const COOKIE = "dindin_session";
export const PIN_COOKIE = "dindin_pin";
export type Kind = "fixo" | "aba" | "celular";
const HOURS: Record<Kind, number> = { fixo: 720, aba: 12, celular: 720 };
// Enquanto o app está aberto na tela, ele renova o PIN a cada minuto.
const PIN_SECONDS = 180;

export function sign(value: string) {
  const secret = process.env.SESSION_SECRET;
  if (!secret) throw new Error("SESSION_SECRET não configurado");
  return createHmac("sha256", secret).update(value).digest("hex");
}

export function same(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

const cookie = (maxAge?: number) => ({
  httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/", ...(maxAge ? { maxAge } : {}),
});

export function newSession(kind: Kind) {
  const exp = Date.now() + HOURS[kind] * 36e5;
  return { value: `${exp}.${kind}.${sign(`sessao|${exp}|${kind}`)}`, options: cookie(kind === "aba" ? undefined : HOURS[kind] * 3600) };
}

export function readSession(token: string | undefined): { kind: Kind; since: number } | null {
  const [exp, kind, mac] = (token ?? "").split(".");
  if (!mac || !Object.hasOwn(HOURS, kind) || !(Number(exp) > Date.now())) return null;
  if (!same(mac, sign(`sessao|${exp}|${kind}`))) return null;
  return { kind: kind as Kind, since: Number(exp) - HOURS[kind as Kind] * 36e5 };
}

// O PIN digitado vale só para a sessão em que foi digitado.
export function newUnlock(session: string) {
  const exp = Date.now() + PIN_SECONDS * 1000;
  return { value: `${exp}.${sign(`pin|${exp}|${session}`)}`, options: cookie(PIN_SECONDS) };
}

type Jar = { get: (name: string) => { value: string } | undefined };

// "senha": precisa entrar · "pin": celular conhecido, falta o PIN · "ok": pode ver os dados
export function access(jar: Jar): "senha" | "pin" | "ok" {
  const token = jar.get(COOKIE)?.value;
  const session = readSession(token);
  if (!session) return "senha";
  if (session.kind !== "celular") return "ok";
  const [exp, mac] = (jar.get(PIN_COOKIE)?.value ?? "").split(".");
  return mac && Number(exp) > Date.now() && same(mac, sign(`pin|${exp}|${token}`)) ? "ok" : "pin";
}

export const isPhone = (userAgent: string | null) => /iPhone|iPad|iPod|Android|Mobi/i.test(userAgent ?? "");

export function passwordOk(input: string) {
  const real = process.env.APP_PASSWORD ?? "";
  return !!real && same(sign(input), sign(real));
}
