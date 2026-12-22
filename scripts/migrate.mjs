// Cria ou atualiza as tabelas no banco de produção (Supabase).
//   npm run db:migrate   → do seu computador, com PROD_DATABASE_URL do .env.local
//   --deploy             → dentro da publicação na Vercel, com DATABASE_URL
// Se falhar na publicação, a versão nova não entra no ar e a anterior continua funcionando.
import postgres from "postgres";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const deploy = process.argv.includes("--deploy");
if (deploy && process.env.VERCEL_ENV !== "production") {
  console.log("Publicação de teste: o banco não foi tocado.");
  process.exit(0);
}
const name = deploy ? "DATABASE_URL" : "PROD_DATABASE_URL";
const url = process.env[name];
if (!url) fail(`Falta ${name}. Na Vercel, ela fica em Settings › Environment Variables.`);
if (/@db\.[^/]*\.supabase\.co/.test(url)) fail("Esse endereço do Supabase não funciona na Vercel. Em Connect, copie o de Transaction pooler.");
if (/\[YOUR-[A-Z-]*PASSWORD\]/.test(url)) fail("Troque o trecho entre colchetes pela senha do banco no endereço do Supabase.");

const schema = readFileSync(new URL("../src/db/schema.sql", import.meta.url), "utf8");
const hash = createHash("sha256").update(schema).digest("hex");
const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
const sql = postgres(url, { prepare: false, max: 1, ssl: local ? false : "require", connect_timeout: 15, onnotice: () => {} });

for (let attempt = 1; ; attempt++) {
  try {
    console.log(await run());
    break;
  } catch (e) {
    // Alguém usando o app na hora pode segurar uma tabela: espera um pouco e tenta de novo.
    const busy = ["55P03", "40P01", "57014"].includes(e.code);
    if (!busy || attempt >= 5) {
      await sql.end({ timeout: 2 }).catch(() => {});
      fail(`Não consegui atualizar o banco: ${e.message}`);
    }
    await new Promise((r) => setTimeout(r, attempt * 2000));
  }
}
await sql.end();

async function run() {
  const [{ t }] = await sql`select to_regclass('public.settings') is not null as t`;
  if (t) {
    const [old] = await sql`select value from settings where key = 'schema_hash'`;
    if (old?.value === hash) return "Banco já estava em dia.";
  }
  // Tudo ou nada: se uma linha falhar, o banco volta ao que era.
  await sql.begin(async (tx) => {
    await tx`set local lock_timeout = '5s'`;
    await tx`set local statement_timeout = '60s'`;
    await tx.unsafe(schema);
    await tx`insert into settings(key, value) values ('schema_hash', ${hash}) on conflict (key) do update set value = excluded.value, updated_at = now()`;
  });
  return "Banco atualizado.";
}

function fail(message) {
  console.error(`\n${message}\n`);
  process.exit(1);
}
