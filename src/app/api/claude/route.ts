import { revalidatePath } from "next/cache";
import { claudeKeyOk } from "@/lib/claude-key";
import { INSTRUCTIONS, ToolError, TOOLS } from "@/lib/claude-tools";
import { getSetting, setSetting } from "@/lib/settings";
import { VERSION } from "@/lib/version";

// Conector do Claude (protocolo MCP por HTTP, sem sessão): cada pedido traz a chave e recebe uma resposta em JSON.
export const maxDuration = 60;
const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"];
const LIMIT = 1_000_000;

type Rpc = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };
const send = (body: object, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
const fail = (id: Rpc["id"], code: number, message: string, status = 200) => send({ jsonrpc: "2.0", id: id ?? null, error: { code, message } }, status);

export async function POST(req: Request) {
  if (!(await claudeKeyOk(req.headers))) return fail(null, -32001, "Chave do Din Din ausente ou inválida.", 401);
  let msg: Rpc;
  try {
    const raw = await req.text();
    if (raw.length > LIMIT) return fail(null, -32600, "Pedido grande demais.", 413);
    msg = JSON.parse(raw);
  } catch {
    return fail(null, -32700, "JSON inválido.", 400);
  }
  if (!msg || Array.isArray(msg) || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") return fail(null, -32600, "Pedido inválido.", 400);
  // Aviso sem id não espera resposta.
  if (msg.id === undefined) return new Response(null, { status: 202 });
  const ok = (result: object) => send({ jsonrpc: "2.0", id: msg.id, result });

  switch (msg.method) {
    case "initialize": {
      if (!(await getSetting("claude_uso"))) await setSetting("claude_uso", new Date().toISOString());
      const asked = String(msg.params?.protocolVersion ?? "");
      return ok({
        protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
        capabilities: { tools: {} }, serverInfo: { name: "dindin", title: "Din Din", version: VERSION }, instructions: INSTRUCTIONS,
      });
    }
    case "ping": return ok({});
    case "tools/list":
      return ok({ tools: TOOLS.map(({ name, title, description, inputSchema, annotations }) => ({ name, title, description, inputSchema, annotations })) });
    case "tools/call": {
      const tool = TOOLS.find((t) => t.name === msg.params?.name);
      if (!tool) return fail(msg.id, -32602, "Ferramenta desconhecida.");
      const args = msg.params?.arguments;
      try {
        const out = await tool.run(args && typeof args === "object" && !Array.isArray(args) ? (args as Record<string, unknown>) : {});
        if (!(tool.annotations as { readOnlyHint: boolean }).readOnlyHint) revalidatePath("/", "layout");
        return ok({ content: [{ type: "text", text: JSON.stringify(out) }] });
      } catch (e) {
        // Erro nosso vai para o registro, sem detalhes do banco para fora.
        if (!(e instanceof ToolError)) console.error(`Conector do Claude, ${tool.name}:`, (e as Error).message);
        return ok({ isError: true, content: [{ type: "text", text: e instanceof ToolError ? e.message : "Não deu certo agora. Tente de novo." }] });
      }
    }
    default: return fail(msg.id, -32601, "Método desconhecido.");
  }
}

const no = () => new Response(null, { status: 405, headers: { allow: "POST" } });
export { no as GET, no as DELETE };
