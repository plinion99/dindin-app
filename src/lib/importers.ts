// Lê extratos OFX (padrão dos bancos) e CSV (formato do Nubank e genéricos).
export type Parsed = { date: string; description: string; amount_cents: number; external_id: string | null };

function tag(block: string, name: string) {
  const m = block.match(new RegExp(`<${name}>([^<\\r\\n]*)`, "i"));
  return m ? m[1].trim() : "";
}

export function parseOFX(text: string): Parsed[] {
  const out: Parsed[] = [];
  const blocks = text.split(/<STMTTRN>/i).slice(1);
  for (const raw of blocks) {
    const b = raw.split(/<\/STMTTRN>/i)[0];
    const dt = tag(b, "DTPOSTED");
    const amt = tag(b, "TRNAMT").replace(",", ".");
    if (!dt || !amt) continue;
    const description = tag(b, "MEMO") || tag(b, "NAME") || "Sem descrição";
    out.push({
      date: `${dt.slice(0, 4)}-${dt.slice(4, 6)}-${dt.slice(6, 8)}`,
      description: decodeEntities(description),
      amount_cents: Math.round(Number(amt) * 100),
      external_id: tag(b, "FITID") || null,
    });
  }
  return out;
}

function decodeEntities(s: string) {
  return s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

function splitCSV(line: string, sep: string) {
  const cells: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') { cur += '"'; i++; } else quoted = !quoted;
    } else if (ch === sep && !quoted) { cells.push(cur); cur = ""; } else cur += ch;
  }
  cells.push(cur);
  return cells.map((c) => c.trim());
}

function toISO(d: string) {
  const br = d.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  const iso = d.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return iso[0];
  throw new Error(`Data não reconhecida: ${d}`);
}

function toCents(v: string) {
  let s = v.replace(/[^\d,.\-]/g, "");
  // "1.234,56" (BR) ou "1234.56" (Nubank exporta com ponto)
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  return Math.round(Number(s) * 100);
}

export function parseCSV(text: string): Parsed[] {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return [];
  const sep = (lines[0].match(/;/g)?.length ?? 0) > (lines[0].match(/,/g)?.length ?? 0) ? ";" : ",";
  const head = splitCSV(lines[0], sep).map((h) => h.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase());
  const col = (...names: string[]) => head.findIndex((h) => names.some((n) => h.includes(n)));
  const iDate = col("data", "date");
  const iVal = col("valor", "amount", "value");
  const iDesc = col("descricao", "description", "historico", "title", "estabelecimento", "movimentacao", "lancamento", "detalhe");
  const iId = col("identificador", "id");
  if (iDate < 0 || iVal < 0) throw new Error("O CSV precisa ter colunas de data e valor.");
  return lines.slice(1).map((l) => {
    const c = splitCSV(l, sep);
    return {
      date: toISO(c[iDate]),
      description: (iDesc >= 0 ? c[iDesc] : "") || "Sem descrição",
      amount_cents: toCents(c[iVal]),
      external_id: iId >= 0 && c[iId] ? c[iId] : null,
    };
  });
}

export function parseStatement(name: string, text: string): Parsed[] {
  if (/\.ofx$/i.test(name) || /<OFX>/i.test(text)) return parseOFX(text);
  return parseCSV(text);
}
