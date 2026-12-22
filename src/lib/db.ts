import "server-only";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { AsyncLocalStorage } from "node:async_hooks";
import { connection } from "next/server";

// Uma interface só para dois bancos:
// - sem DATABASE_URL: PGlite, um Postgres que roda dentro do Node e grava em .data/
// - com DATABASE_URL: o Postgres do Supabase (ou qualquer outro)
// O SQL é o mesmo nos dois.

type Row = Record<string, unknown>;
type Driver = {
  query: (text: string, params?: unknown[]) => Promise<Row[]>;
  exec: (text: string) => Promise<void>;
};

const g = globalThis as unknown as { __dindin?: Promise<Driver> };

async function connect(): Promise<Driver> {
  const url = process.env.DATABASE_URL;
  let driver: Driver;
  if (url) {
    const postgres = (await import("postgres")).default;
    // Pooler do Supabase no modo transação (porta 6543). O modo sessão (5432) aceita só
    // 15 clientes e cada cópia da função na Vercel segura os seus, mesmo congelada: estourava.
    const target = url.replace(/(pooler\.supabase\.com):5432\//, "$1:6543/");
    const MAX = 3;
    const sql = postgres(target, {
      prepare: false,
      max: MAX,
      connect_timeout: 10,
      idle_timeout: 5,
      max_lifetime: 60 * 5,
      onnotice: () => {},
    });
    // O modo transação trava se mandarmos mais consultas do que conexões (pipelining).
    // Então no máximo MAX consultas ao mesmo tempo; as outras esperam na fila.
    let busy = 0;
    const waiting: (() => void)[] = [];
    const run = async <T,>(fn: () => Promise<T>) => {
      // Quem sai passa a vaga direto para o próximo da fila, sem brecha para furar.
      if (busy >= MAX) await new Promise<void>((r) => waiting.push(r));
      else busy++;
      try {
        return await fn();
      } finally {
        const next = waiting.shift();
        if (next) next();
        else busy--;
      }
    };
    driver = {
      query: (text, params = []) => run(async () => (await sql.unsafe(text, params as never[])) as unknown as Row[]),
      exec: (text) => run(async () => {
        await sql.unsafe(text);
      }),
    };
  } else {
    const { PGlite } = await import("@electric-sql/pglite");
    const dir = process.env.DINDIN_DATA_DIR || path.join(process.cwd(), ".data", "pglite");
    mkdirSync(dir, { recursive: true });
    const db = new PGlite(dir);
    await db.waitReady;
    await db.exec(readFileSync(path.join(process.cwd(), "src/db/schema.sql"), "utf8"));
    driver = {
      query: async (text, params = []) => (await db.query<Row>(text, params)).rows,
      exec: async (text) => {
        await db.exec(text);
      },
    };
  }
  return driver;
}

export function db() {
  if (!g.__dindin) {
    // Se a conexão falhar, não guarda o erro: a próxima chamada tenta de novo.
    g.__dindin = connect().catch((e) => {
      g.__dindin = undefined;
      throw e;
    });
  }
  return g.__dindin;
}

// Trabalho em segundo plano (ex.: busca na Pluggy depois de mostrar a tela, via after()).
// Lá o Next proíbe connection(), então as consultas de dentro pulam essa chamada.
const background = new AsyncLocalStorage<true>();
export const inBackground = <T,>(fn: () => Promise<T>) => background.run(true, fn);

export async function q<T = Row>(text: string, params: unknown[] = []): Promise<T[]> {
  // Dados financeiros mudam a toda hora: nunca gerar a página na compilação.
  if (!background.getStore()) await connection();
  return (await (await db()).query(text, params)) as T[];
}

export async function one<T = Row>(text: string, params: unknown[] = []): Promise<T | undefined> {
  return (await q<T>(text, params))[0];
}
