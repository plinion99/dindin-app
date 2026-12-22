import "server-only";
import { randomInt } from "node:crypto";
import { decrypt, encrypt, getSecret, setSecret } from "./secrets";
import { same, sign } from "./session";
import { bump, getSetting, setSetting } from "./settings";

// Recuperação por e-mail. Cada cópia usa a própria conta grátis do Resend, que sem domínio
// só envia para o e-mail do dono da conta: exatamente o que precisamos.
const TRIES = 5, MINUTES = 15, PER_HOUR = 5, PER_DAY = 10;
// Já saiu um código há pouco: a tela continua mostrando o campo para digitar.
export const WAIT = "Espere um minuto para pedir outro código.";
type Purpose = "senha" | "email";

export async function recoveryEmail() {
  const [email, key] = await Promise.all([getSetting("email"), getSecret("resend_api_key")]);
  return email && key ? { email, key } : null;
}

async function send(to: string, key: string, subject: string, text: string): Promise<string | null> {
  let res: Response;
  try {
    res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json", "user-agent": "dindin" },
      body: JSON.stringify({ from: "Din Din <onboarding@resend.dev>", to: [to], subject, text }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    return "Não consegui falar com o Resend agora. Tente de novo.";
  }
  if (res.ok) return null;
  const body = JSON.stringify(await res.json().catch(() => ""));
  console.error("Resend recusou o envio:", res.status);
  if (/own email|testing emails/i.test(body)) return "O Resend só envia para o e-mail da conta que você criou lá. Use o mesmo e-mail aqui.";
  if (res.status === 401 || /api key/i.test(body)) return "Essa chave não foi aceita. Confira se copiou inteira.";
  if (res.status === 429) return "O limite de envios do Resend acabou por agora. Tente mais tarde.";
  return "O Resend não aceitou o envio. Confira o e-mail e a chave.";
}

// Devolve o erro para mostrar, ou null se o código foi enviado.
export async function sendCode(purpose: Purpose, to: string, key: string): Promise<string | null> {
  const now = Date.now();
  const sent = ((await getSetting("codigo_envios")) ?? "").split(",").map(Number).filter((t) => t > now - 864e5);
  if (sent.some((t) => t > now - 60_000)) return WAIT;
  if (sent.length >= PER_DAY || sent.filter((t) => t > now - 36e5).length >= PER_HOUR) return "Foram muitos códigos seguidos. Tente mais tarde.";
  await setSetting("codigo_envios", [...sent, now].join(","));

  const code = String(randomInt(1e8)).padStart(8, "0");
  const what = purpose === "senha" ? "criar uma senha nova" : "confirmar este e-mail";
  const error = await send(to, key, "Seu código do Din Din",
    `Seu código para ${what} no Din Din:\n\n${code.slice(0, 4)} ${code.slice(4)}\n\nEle vale por ${MINUTES} minutos. Se não foi você que pediu, ignore este e-mail e não passe o código para ninguém.`);
  if (error) {
    // Nada saiu: não conta no limite.
    await setSetting("codigo_envios", sent.join(","));
    return error;
  }
  const exp = now + MINUTES * 60_000;
  await setSetting(`codigo_${purpose}_erros`, null);
  await setSetting(`codigo_${purpose}`, `${exp}.${sign(`codigo|${purpose}|${exp}|${code}`)}`);
  return null;
}

export async function checkCode(purpose: Purpose, typed: string): Promise<string | null> {
  const code = typed.replace(/\D/g, "");
  if (code.length !== 8) return "O código tem 8 números.";
  if ((await bump(`codigo_${purpose}_erros`)) > TRIES) return "Foram muitas tentativas. Peça outro código.";
  const [exp, saved] = ((await getSetting(`codigo_${purpose}`)) ?? "").split(".");
  if (!saved || Number(exp) < Date.now()) return "Esse código venceu. Peça outro.";
  if (!same(saved, sign(`codigo|${purpose}|${exp}|${code}`))) return "Código incorreto.";
  await setSetting(`codigo_${purpose}`, null);
  return null;
}

// Já saiu um código e ele ainda vale. A tela pergunta isto ao abrir, porque quem vai buscar
// o código no e-mail costuma voltar com a página recarregada (ou com o PIN na frente).
export async function codeWaiting(purpose: Purpose) {
  return Number(((await getSetting(`codigo_${purpose}`)) ?? "").split(".")[0]) > Date.now();
}

async function pendingEmail() {
  const stored = await getSetting("email_pendente");
  const plain = stored && decrypt(stored, "email_pendente");
  return plain ? (JSON.parse(plain) as { email: string; key: string }) : null;
}

// O e-mail que está esperando o código, para mostrar onde digitar.
export async function emailWaiting() {
  return (await codeWaiting("email")) ? ((await pendingEmail())?.email ?? null) : null;
}

export async function resendEmail() {
  const p = await pendingEmail();
  return p ? sendCode("email", p.email, p.key) : "Comece de novo: escreva o e-mail e a chave.";
}

// O e-mail só passa a valer depois que o código chega nele.
export async function startEmail(email: string, key: string) {
  const error = await sendCode("email", email, key);
  if (!error) await setSetting("email_pendente", encrypt(JSON.stringify({ email, key }), "email_pendente"));
  return error;
}

export async function confirmEmail(code: string) {
  const pending = await pendingEmail();
  if (!pending) return "Comece de novo: escreva o e-mail e a chave.";
  const error = await checkCode("email", code);
  if (error) return error;
  const { email, key } = pending;
  await setSecret("resend_api_key", key);
  await setSetting("email", email);
  await setSetting("email_pendente", null);
  return null;
}
