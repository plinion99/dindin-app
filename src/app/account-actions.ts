"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { currentEpoch, endAllSessions } from "@/lib/gate";
import { passwordOk, passwordProblem, setPassword } from "@/lib/password";
import { clearPin, resetTries } from "@/lib/pin";
import { needsOnboarding } from "@/lib/profile";
import { checkCode, confirmEmail, recoveryEmail, resendEmail, sendCode, startEmail, WAIT } from "@/lib/recovery";
import { COOKIE, isPhone, newSession, PIN_COOKIE, type Kind } from "@/lib/session";

export type Step = { ok: boolean; message: string; sent?: boolean } | null;
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const no = (message: string, sent = false): Step => ({ ok: false, message, sent });

async function enter(kind: Kind) {
  const s = newSession(kind, await currentEpoch());
  const jar = await cookies();
  jar.set(COOKIE, s.value, s.options);
  jar.delete(PIN_COOKIE);
}

async function deviceKind(f: FormData): Promise<Kind> {
  // No celular a senha só identifica o aparelho: quem abre o app é o PIN.
  if (isPhone((await headers()).get("user-agent")) || str(f, "celular") === "1") return "celular";
  return f.get("manter") ? "fixo" : "aba";
}

async function leave() {
  const jar = await cookies();
  jar.delete(COOKIE);
  jar.delete(PIN_COOKIE);
}

// ---------- entrar e sair ----------
export async function login(_: unknown, f: FormData) {
  if (!(await passwordOk(str(f, "senha")))) return { error: "Senha incorreta." };
  if (str(f, "novo_pin") === "1") await clearPin();
  await resetTries();
  const kind = await deviceKind(f);
  await enter(kind);
  redirect(kind === "celular" ? "/pin" : "/");
}

export async function logout() {
  await leave();
  redirect("/entrar");
}

// Trocar ou recuperar o PIN pede sempre a senha do app.
export async function newPin() {
  await leave();
  redirect("/entrar?pin=novo");
}

// ---------- esqueci a senha (sem estar conectado) ----------
export async function askResetCode(): Promise<Step> {
  const to = await recoveryEmail();
  if (!to) return no("Este Din Din ainda não tem e-mail de recuperação. Troque a senha pela Vercel, como explica o guia de instalação.");
  const error = await sendCode("senha", to.email, to.key);
  return error ? no(error, error === WAIT) : { ok: true, sent: true, message: "Enviamos um código para o seu e-mail de recuperação. Olhe também o spam." };
}

export async function resetPassword(_: unknown, f: FormData): Promise<Step> {
  const password = str(f, "nova");
  const problem = passwordProblem(password) ?? (await checkCode("senha", str(f, "codigo")));
  if (problem) return no(problem, true);
  await setPassword(password);
  await clearPin();
  await resetTries();
  const kind = await deviceKind(f);
  await enter(kind);
  redirect(kind === "celular" ? "/pin" : "/");
}

// ---------- dentro do app ----------
export async function saveRecovery(_: unknown, f: FormData): Promise<Step> {
  await requireUser();
  const now = await recoveryEmail();
  // Trocar o e-mail permite trocar a senha: depois do primeiro, só com a senha atual.
  if (now && !(await needsOnboarding()) && !(await passwordOk(str(f, "senha")))) return no("Senha do app incorreta.");
  const email = str(f, "email").toLowerCase();
  const key = str(f, "chave");
  if (!/^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/.test(email) || email.length > 200) return no("Confira o e-mail.");
  if (!key) return no("Cole a chave do Resend.");
  const error = await startEmail(email, key);
  if (!error) revalidatePath("/", "layout");
  return error ? no(error, error === WAIT) : { ok: true, sent: true, message: `Enviamos um código para ${email}. Olhe também o spam.` };
}

export async function resendRecovery(): Promise<Step> {
  await requireUser();
  const error = await resendEmail();
  return error ? no(error) : { ok: true, message: "Enviamos outro código. Só o mais novo vale." };
}

export async function confirmRecovery(_: unknown, f: FormData): Promise<Step> {
  await requireUser();
  const error = await confirmEmail(str(f, "codigo"));
  if (error) return no(error, true);
  revalidatePath("/", "layout");
  return { ok: true, message: "E-mail confirmado." };
}

export async function changePassword(_: unknown, f: FormData): Promise<Step> {
  const { kind } = await requireUser();
  if (!(await passwordOk(str(f, "atual")))) return no("A senha atual não confere.");
  const password = str(f, "nova");
  const problem = passwordProblem(password);
  if (problem) return no(problem);
  await setPassword(password);
  await enter(kind);
  if (kind === "celular") redirect("/pin");
  return { ok: true, message: "Senha trocada. Os outros aparelhos vão pedir a senha nova." };
}

export async function logoutAll(_: unknown, f: FormData): Promise<Step> {
  await requireUser();
  if (!(await passwordOk(str(f, "senha")))) return no("Senha do app incorreta.");
  await endAllSessions();
  await leave();
  redirect("/entrar");
}
