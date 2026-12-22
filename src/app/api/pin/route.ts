import { cookies } from "next/headers";
import { canCreate, hasPin, isPin, resetTries, savePin, tryPin, weakPin } from "@/lib/pin";
import { access, COOKIE, newUnlock, PIN_COOKIE, readSession } from "@/lib/session";

// Rota (e não Server Action) porque precisa responder com o app bloqueado e aceitar o aviso de fechamento.
export async function POST(request: Request) {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  const session = readSession(token);
  if (!token || session?.kind !== "celular") return Response.json({ sair: true }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { acao?: string; pin?: unknown } | null;
  const unlock = () => {
    const u = newUnlock(token);
    jar.set(PIN_COOKIE, u.value, u.options);
    return Response.json({ ok: true });
  };

  switch (body?.acao) {
    case "fechar":
      jar.delete(PIN_COOKIE);
      return Response.json({ ok: true });
    case "manter":
      return access(jar) === "ok" ? unlock() : Response.json({ ok: false }, { status: 401 });
    case "criar": {
      // Só logo depois de digitar a senha: um celular esquecido nesta tela não deixa outra pessoa criar o PIN.
      if ((await hasPin()) || !canCreate(session.since)) return Response.json({ sair: true }, { status: 403 });
      if (!isPin(body.pin)) return Response.json({ erro: "Use 4 números." }, { status: 400 });
      if (weakPin(body.pin)) return Response.json({ erro: "Esse é fácil de adivinhar. Escolha outro." }, { status: 400 });
      await savePin(body.pin);
      await resetTries();
      return unlock();
    }
    case "entrar": {
      if (!isPin(body.pin)) return Response.json({ erro: "Use 4 números." }, { status: 400 });
      const { ok, left } = await tryPin(body.pin);
      if (ok) return unlock();
      if (left > 0) return Response.json({ erro: `PIN incorreto. ${left === 1 ? "Resta 1 tentativa" : `Restam ${left} tentativas`}.` }, { status: 400 });
      jar.delete(COOKIE);
      jar.delete(PIN_COOKIE);
      return Response.json({ sair: true }, { status: 401 });
    }
  }
  return Response.json({ erro: "Pedido inválido." }, { status: 400 });
}
