import { createHmac, timingSafeEqual } from "node:crypto";

// Sessão de uma pessoa só: cookie com validade, tipo de aparelho e assinatura HMAC.
//   fixo     computador com "manter conectado": continua enquanto for usado, cai após 90 dias parado
//   aba      computador sem marcar: some ao fechar o navegador e nunca passa de 12 horas
//   celular  como o fixo, mas só abre junto com o PIN (cookie curto abaixo)
// A época entra na assinatura: quando ela muda (senha nova, sair de todos), todas as sessões caem. Ver gate.ts.
export const COOKIE = "dindin_session";
export const PIN_COOKIE = "dindin_pin";
export type Kind = "fixo" | "aba" | "celular";
export type Session = { kind: Kind; born: number; exp: number };
const HOURS: Record<Kind, number> = { fixo: 90 * 24, aba: 12, celular: 90 * 24 };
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

const seal = (s: Session, epoch: string) => sign(`sessao|${s.exp}|${s.kind}|${s.born}|${epoch}`);

export function newSession(kind: Kind, epoch: string, born = Date.now()) {
  const s = { kind, born, exp: Date.now() + HOURS[kind] * 36e5 };
  return { session: s, value: `${s.exp}.${kind}.${born}.${seal(s, epoch)}`, options: cookie(kind === "aba" ? undefined : HOURS[kind] * 3600) };
}

export function readSession(token: string | undefined, epoch: string): Session | null {
  const [exp, kind, born, mac] = (token ?? "").split(".");
  if (!mac || !Object.hasOwn(HOURS, kind) || !(Number(exp) > Date.now())) return null;
  const s = { kind: kind as Kind, born: Number(born), exp: Number(exp) };
  return same(mac, seal(s, epoch)) ? s : null;
}

// Cada dia de uso empurra o prazo para a frente.
export const shouldRenew = (s: Session) => s.kind !== "aba" && s.exp - Date.now() < (HOURS[s.kind] - 24) * 36e5;

// Versões antigas guardavam só validade e assinatura. Quem estava conectado continua, já no formato novo.
export function isLegacy(token: string | undefined) {
  const [exp, mac, extra] = (token ?? "").split(".");
  return !!mac && extra === undefined && Number(exp) > Date.now() && same(mac, sign(exp));
}

// O PIN digitado vale só para a sessão em que foi digitado.
export function newUnlock(s: Session) {
  const exp = Date.now() + PIN_SECONDS * 1000;
  return { value: `${exp}.${sign(`pin|${exp}|${s.born}`)}`, options: cookie(PIN_SECONDS) };
}

export function unlocked(s: Session, value: string | undefined) {
  if (s.kind !== "celular") return true;
  const [exp, mac] = (value ?? "").split(".");
  return !!mac && Number(exp) > Date.now() && same(mac, sign(`pin|${exp}|${s.born}`));
}

export const isPhone = (userAgent: string | null) => /iPhone|iPad|iPod|Android|Mobi/i.test(userAgent ?? "");
