import { syncAll } from "@/lib/sync";

// A primeira busca pode trazer um ano de extrato.
export const maxDuration = 300;

// Chamado pela Vercel uma vez por dia (vercel.json). Só aceita quem tem o CRON_SECRET.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response("Não autorizado", { status: 401 });
  }
  const r = await syncAll();
  return Response.json({ ok: r.every((x) => x.ok), conexoes: r.length, novas: r.reduce((s, x) => s + x.added, 0) });
}
