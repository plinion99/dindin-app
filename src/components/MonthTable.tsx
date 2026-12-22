import Link from "next/link";
import { daysInMonth, fmt0, monthShort } from "@/lib/money";
import type { CatDiff, CatMonths } from "@/lib/reports";

const plain = (c: number) => fmt0(c).replace(/^(-?)R\$\s?/, "$1");

// Categorias nas linhas, meses nas colunas. Quanto mais forte o fundo, maior o gasto naquela linha.
export function MonthTable({ months, flow, cats, full, current }: {
  months: string[]; flow: { ym: string; inc: number; out: number }[]; cats: CatMonths[]; full: string[]; current: string;
}) {
  const avg = (vals: number[]) => {
    const ok = vals.filter((_, i) => full.includes(months[i]));
    return ok.length ? ok.reduce((s, v) => s + v, 0) / ok.length : null;
  };
  const totals = [
    { name: "Entrou", vals: flow.map((f) => f.inc) },
    { name: "Saiu", vals: flow.map((f) => f.out) },
    { name: "Sobrou", vals: flow.map((f) => f.inc - f.out) },
  ];
  const cell = (a: number | null) => (a == null ? "–" : plain(a));
  return (
    <div className="mt-wrap" tabIndex={0} role="region" aria-label="Tabela de gastos por mês">
      <table className="mt">
        <thead>
          <tr><th scope="col">Em R$</th>{months.map((m) => <th scope="col" key={m}>{monthShort(m)}{m === current && "*"}</th>)}<th scope="col">média</th></tr>
        </thead>
        <tbody>
          {totals.map((r) => (
            <tr key={r.name} className="tot">
              <th scope="row">{r.name}</th>
              {r.vals.map((v, i) => <td key={months[i]} className={r.name === "Sobrou" ? (v < 0 ? "neg" : "pos") : ""}>{plain(v)}</td>)}
              <td>{cell(avg(r.vals))}</td>
            </tr>
          ))}
          {cats.map((c) => {
            const max = Math.max(1, ...c.byMonth);
            return (
              <tr key={c.name}>
                <th scope="row">{c.name}</th>
                {c.byMonth.map((v, i) => (
                  <td key={months[i]} style={{ background: v > 0 ? `color-mix(in srgb, var(--s-a) ${Math.round((v / max) * 38)}%, transparent)` : undefined }}>
                    {v > 0 && c.id != null
                      ? <Link href={`/transacoes?f=out&cat=${c.id}&de=${months[i]}-01&ate=${months[i]}-${daysInMonth(months[i])}`}>{plain(v)}</Link>
                      : v > 0 ? plain(v) : "–"}
                  </td>
                ))}
                <td>{cell(avg(c.byMonth))}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// Diferença por categoria: barra para a direita gastou mais, para a esquerda gastou menos.
export function DiffBars({ diffs }: { diffs: CatDiff[] }) {
  const max = Math.max(1, ...diffs.map((d) => Math.abs(d.cur - d.ref)));
  return (
    <div className="diffs">
      {diffs.map((d) => {
        const v = d.cur - d.ref;
        return (
          <div className="diff" key={d.name}>
            <span className="nm">{d.name}<small>{fmt0(d.ref)} → {fmt0(d.cur)}</small></span>
            <span className="ax" aria-hidden="true">
              <i className={v > 0 ? "up" : "down"} style={{ width: `${(Math.abs(v) / max) * 50}%` }} />
            </span>
            <span className={`val ${v > 0 ? "neg" : "pos"}`}>{v > 0 ? "+" : "−"} {fmt0(Math.abs(v))}</span>
          </div>
        );
      })}
    </div>
  );
}
