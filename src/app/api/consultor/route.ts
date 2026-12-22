import { after } from "next/server";
import { ask, friendlyError, type StreamEvent } from "@/lib/advisor";
import { requireUser } from "@/lib/auth";
import { inBackground } from "@/lib/db";
import { aiConfigured } from "@/lib/secrets";

export const maxDuration = 300;

// A resposta vai chegando em linhas de JSON (uma por evento).
export async function POST(req: Request) {
  try {
    await requireUser();
  } catch {
    return new Response("Não autorizado", { status: 401 });
  }
  if (!(await aiConfigured())) return new Response("Falta a chave da IA", { status: 503 });
  const body = (await req.json().catch(() => null)) as { conversation?: unknown; text?: unknown } | null;
  const text = typeof body?.text === "string" ? body.text.trim().slice(0, 4000) : "";
  const conversation = Number.isInteger(body?.conversation) ? (body!.conversation as number) : null;
  if (!text) return new Response("Mensagem vazia", { status: 400 });

  const enc = new TextEncoder();
  let ctrl: ReadableStreamDefaultController<Uint8Array> | null = null;
  const stream = new ReadableStream<Uint8Array>({
    start(c) { ctrl = c; },
    cancel() { ctrl = null; },
  });
  // Se você fechar o app no meio, a resposta termina mesmo assim e fica guardada na conversa.
  const emit = (e: StreamEvent) => {
    try {
      ctrl?.enqueue(enc.encode(JSON.stringify(e) + "\n"));
    } catch {
      ctrl = null;
    }
  };
  const job = inBackground(async () => {
    try {
      await ask(conversation, text, emit);
    } catch (e) {
      console.error("Consultor falhou:", (e as Error).message);
      emit({ t: "error", v: friendlyError(e) });
    }
    emit({ t: "done" });
    try { ctrl?.close(); } catch { /* já fechado */ }
  });
  after(() => job);
  return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store, no-transform" } });
}
