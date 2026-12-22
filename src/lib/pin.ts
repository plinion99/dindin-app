import "server-only";
import { randomBytes } from "node:crypto";
import { one } from "./db";
import { same, sign } from "./session";
import { getSetting, setSetting } from "./settings";

// PIN de 4 números, pedido no celular toda vez que o app abre.
// Fica no banco só como assinatura feita com o SESSION_SECRET: quem ler o banco não descobre o número.
// Depois de 5 erros, só a senha do app libera novas tentativas.
export const TRIES = 5;
const hash = (salt: string, pin: string) => sign(`pin-guardado|${salt}|${pin}`);

export const isPin = (v: unknown): v is string => typeof v === "string" && /^\d{4}$/.test(v);
export const weakPin = (pin: string) => /^(\d)\1{3}$/.test(pin) || "01234567890".includes(pin) || "09876543210".includes(pin);

export const canCreate = (since: number) => Date.now() - since < 10 * 60_000;
export const hasPin = async () => !!(await getSetting("pin"));

export async function savePin(pin: string) {
  const salt = randomBytes(16).toString("hex");
  await setSetting("pin", `${salt}.${hash(salt, pin)}`);
}

export const clearPin = () => setSetting("pin", null);
export const resetTries = () => setSetting("pin_erros", null);

// Conta a tentativa antes de conferir: várias ao mesmo tempo não furam o limite.
export async function tryPin(pin: string): Promise<{ ok: boolean; left: number }> {
  const used = Number((await one<{ value: string }>(
    `insert into settings(key, value) values ('pin_erros', '1')
     on conflict (key) do update set value = (settings.value::int + 1)::text, updated_at = now() returning value`,
  ))!.value);
  if (used > TRIES) return { ok: false, left: 0 };
  const [salt, saved] = ((await getSetting("pin")) ?? "").split(".");
  if (!saved || !same(saved, hash(salt, pin))) return { ok: false, left: TRIES - used };
  await resetTries();
  return { ok: true, left: TRIES };
}
