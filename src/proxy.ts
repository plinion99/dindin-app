import { NextResponse, type NextRequest } from "next/server";
import { access, currentEpoch } from "@/lib/gate";
import { COOKIE, isLegacy, isPhone, newSession, shouldRenew } from "@/lib/session";

export async function proxy(request: NextRequest) {
  const { state, session } = await access(request.cookies);
  const read = request.method === "GET";
  const to = (path: string) => NextResponse.redirect(new URL(path, request.url));

  if (!session) {
    if (!read || !isLegacy(request.cookies.get(COOKIE)?.value)) return to("/entrar");
    const s = newSession(isPhone(request.headers.get("user-agent")) ? "celular" : "fixo", await currentEpoch());
    const res = to(s.session.kind === "celular" ? "/pin" : request.nextUrl.pathname + request.nextUrl.search);
    res.cookies.set(COOKIE, s.value, s.options);
    return res;
  }

  // A tela do PIN e a rota dela conferem a sessão por conta própria.
  const open = state === "ok" || ["/pin", "/api/pin"].includes(request.nextUrl.pathname);
  const res = open ? NextResponse.next() : to("/pin");
  // Só em leitura: um "Sair" (POST) nunca pode ser desfeito por uma renovação.
  if (read && shouldRenew(session)) {
    const s = newSession(session.kind, await currentEpoch(), session.born);
    res.cookies.set(COOKIE, s.value, s.options);
  }
  return res;
}

export const config = {
  // Tudo, menos a tela de entrar, arquivos do Next e os ícones públicos. O conector do Claude confere a própria chave.
  matcher: ["/((?!entrar|api/cron/|api/claude$|_next/|favicon|icon|apple-icon|manifest|icon-).*)"],
};
