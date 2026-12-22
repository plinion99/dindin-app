// Pedaços de SQL usados por transações, relatórios e perguntas. Todos esperam:
// t = transactions, c = categories, g = tags, a = accounts.

export const NOT_TRANSFER = "coalesce(c.kind, '') <> 'transfer'";

// Quem recebeu/pagou: o nome que você deu, a loja que o banco informa ou o nome depois de " - " / "|" na descrição.
export const WHO = `coalesce(nullif(t.title, ''), nullif(t.merchant, ''), nullif(trim(regexp_replace(split_part(replace(t.description, '|', ' - '), ' - ', 2), '\\*.*$', '')), ''), t.description)`;

// Sem acento e em minúsculas, para a busca achar "farmacia" em "Farmácia".
const fold = (x: string) => `lower(translate(${x}, 'áàâãéêíóôõúüçÁÀÂÃÉÊÍÓÔÕÚÜÇ', 'aaaaeeiooouucaaaaeeiooouuc'))`;
export const foldText = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const HAYSTACK = fold("concat_ws(' ', t.title, t.description, t.merchant, c.name, g.name, a.name, t.note)");

// Uma condição por palavra (todas precisam bater). Número também procura no valor:
// "87,40" acha o valor exato; "87" acha de 87,00 a 87,99.
export function searchWhere(text: string, params: unknown[]): string[] {
  const words = foldText(text).replace(/r\$/g, " ").split(/\s+/).filter(Boolean).slice(0, 8);
  return words.map((w) => {
    params.push(`%${w.replace(/[\\%_]/g, "\\$&")}%`);
    const like = `${HAYSTACK} like $${params.length}`;
    if (w.length > 12 || !/^(\d+|\d{1,3}(\.\d{3})+)(,\d{1,2})?$/.test(w)) return like;
    const [int, dec] = w.replace(/\./g, "").split(",");
    const from = Number(int) * 100 + (dec ? Number(dec.padEnd(2, "0")) : 0);
    params.push(from, dec ? from : from + 99);
    return `(${like} or abs(t.amount_cents) between $${params.length - 1}::bigint and $${params.length}::bigint)`;
  });
}
