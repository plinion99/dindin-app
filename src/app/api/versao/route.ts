import { VERSION } from "@/lib/version";

export const dynamic = "force-dynamic";
// A tela de atualização pergunta aqui até a versão nova responder.
export const GET = () => Response.json({ versao: VERSION }, { headers: { "cache-control": "no-store" } });
