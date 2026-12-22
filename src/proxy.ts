import { NextResponse, type NextRequest } from "next/server";
import { access } from "@/lib/session";

export function proxy(request: NextRequest) {
  const state = access(request.cookies);
  if (state === "ok") return NextResponse.next();
  // A tela do PIN e a rota dela conferem a sessão por conta própria.
  if (state === "pin" && ["/pin", "/api/pin"].includes(request.nextUrl.pathname)) return NextResponse.next();
  return NextResponse.redirect(new URL(state === "pin" ? "/pin" : "/entrar", request.url));
}

export const config = {
  // Tudo, menos a tela de entrar, arquivos do Next e os ícones públicos.
  matcher: ["/((?!entrar|api/cron/|_next/|favicon|icon|apple-icon|manifest|icon-).*)"],
};
