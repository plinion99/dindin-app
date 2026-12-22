const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const brl0 = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });

export const fmt = (cents: number) => brl.format(cents / 100);
export const fmt0 = (cents: number) => brl0.format(Math.round(cents / 100));

// Aceita "1.234,56", "1234.56", "-87,40", "R$ 1.000"
export function parseCents(input: string): number {
  let s = input.replace(/[^\d,.\-]/g, "");
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  // Sem vírgula: "6.000" e "1.250.000" são milhar; "1234.56" é decimal.
  else if (/\.\d{3}$/.test(s) || (s.match(/\./g) ?? []).length > 1) s = s.replace(/\./g, "");
  const n = Number(s);
  if (!Number.isFinite(n)) throw new Error(`Valor inválido: ${input}`);
  return Math.round(n * 100);
}

// Datas sempre como texto AAAA-MM-DD, no fuso de São Paulo (o servidor roda em UTC).
const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" });
export function today() {
  return dayFmt.format(new Date());
}
// A Pluggy manda a hora em UTC: um Pix às 21:16 de 30/11 chega como 00:16 de 01/12.
// Meia-noite exata em UTC é só uma data sem hora, então fica como está.
export function bankDay(stamp: string) {
  if (!/T\d/.test(stamp) || /T00:00(:00(\.0+)?)?(Z|[+-]00:?00)?$/.test(stamp)) return stamp.slice(0, 10);
  const d = new Date(/(Z|[+-]\d\d:?\d\d)$/.test(stamp) ? stamp : stamp + "Z");
  return Number.isNaN(d.getTime()) ? stamp.slice(0, 10) : dayFmt.format(d);
}
export const monthOf = (iso: string) => iso.slice(0, 7);
export function daysInMonth(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  return new Date(y, m, 0).getDate();
}
const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const MONTHS_FULL = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
export const monthShort = (ym: string) => MONTHS[Number(ym.slice(5, 7)) - 1];
export const monthLong = (ym: string) => MONTHS_FULL[Number(ym.slice(5, 7)) - 1];
export const dayMonth = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
export function addMonths(ym: string, n: number) {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
