"use client";
import { useEffect, useRef, useState } from "react";
import type { ScenarioCard, SpendCard } from "@/lib/advisor-tools";
import { dayMonth, fmt0, monthLong, monthShort } from "@/lib/money";

// Os números vêm prontos do servidor: a IA só escolhe qual gráfico abrir.
const label = (ym: string) => `${monthShort(ym)}/${ym.slice(2, 4)}`;
const plain = (c: number) => fmt0(c).replace(/R\$\s?/, "");
const axis = (c: number) => (Math.abs(c) >= 100000 ? `${(c / 100000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil` : plain(c));

// Cada cenário tem cor e traço próprios: dá para distinguir sem depender da cor.
const LINES = [
  { color: "var(--s-a)", dash: undefined },
  { color: "var(--s-b)", dash: "8 5" },
  { color: "var(--s-c)", dash: "2 5" },
  { color: "var(--ink)", dash: "10 4 2 4" },
];

// Até 4 divisões em números redondos (1, 2, 2,5 ou 5 × 10ⁿ).
function ticks(min: number, max: number) {
  const raw = (max - min || 1) / 3;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((k) => k >= raw)!;
  const out: number[] = [];
  for (let v = Math.floor(min / step) * step; v < max + step; v += step) out.push(Math.round(v));
  return out;
}

export function Scenarios({ card }: { card: ScenarioCard }) {
  const rs = card.results;
  const hasDebt = card.start.debt > 0;
  const [view, setView] = useState(card.view);
  const [sel, setSel] = useState<number | null>(null);
  const [w, setW] = useState(0);
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const debt = view === "divida";
  const months = rs[0].months;
  const names = ["hoje", ...months.map((m) => label(m.month))];
  const series = rs.map((r) => [debt ? card.start.debt : card.start.balance, ...r.months.map((m) => (debt ? m.debt : m.end))]);
  const n = names.length;
  const all = series.flat();
  const ys = ticks(Math.min(0, ...all), Math.max(1, ...all));
  const lo = ys[0], hi = ys[ys.length - 1];
  const h = 210, pl = 50, pr = 10, pt = 10, pb = 26;
  const x = (i: number) => pl + (i / (n - 1)) * (w - pl - pr);
  const y = (v: number) => pt + ((hi - v) / (hi - lo)) * (h - pt - pb);
  const at = sel ?? n - 1;
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor((w - pl - pr) / 52))));
  const pick = (clientX: number) => {
    const box = ref.current?.getBoundingClientRect();
    if (box && w) setSel(Math.min(n - 1, Math.max(0, Math.round(((clientX - box.left - pl) / (w - pl - pr)) * (n - 1)))));
  };
  const title = debt ? "Quanto falta de dívida" : "Saldo no fim de cada mês";
  const cls = (v: number) => (v < 0 ? "neg" : undefined);

  return (
    <div className="card scen">
      <div className="ttl">
        <h3>{title}</h3>
        {hasDebt && (
          <div className="ranges two" role="group" aria-label="O que ver no gráfico">
            <button type="button" aria-pressed={!debt} onClick={() => setView("saldo")}>Saldo</button>
            <button type="button" aria-pressed={debt} onClick={() => setView("divida")}>Dívida</button>
          </div>
        )}
      </div>
      <p className="lbl" aria-live="polite">{at === 0 ? "Hoje" : `Fim de ${monthLong(months[at - 1].month)} de ${months[at - 1].month.slice(0, 4)}`}</p>
      <ul className="vkey">
        {rs.map((r, i) => (
          <li key={i}>
            <svg width="28" height="8" aria-hidden="true"><line x1="2" x2="26" y1="4" y2="4" stroke={LINES[i].color} strokeWidth="2.5" strokeDasharray={LINES[i].dash} strokeLinecap="round" /></svg>
            <span>{r.name}</span><b className={cls(series[i][at])}>{fmt0(series[i][at])}</b>
          </li>
        ))}
      </ul>
      <svg
        ref={ref} className="chart" viewBox={`0 0 ${w || 1} ${h}`} role="img" tabIndex={0}
        aria-label={`${title}. ${rs.map((r, i) => `${r.name}: de ${fmt0(series[i][0])} hoje para ${fmt0(series[i][n - 1])} em ${names[n - 1]}`).join("; ")}`}
        onPointerDown={(e) => pick(e.clientX)}
        onPointerMove={(e) => (e.pointerType === "mouse" || e.buttons) && pick(e.clientX)}
        onPointerLeave={(e) => e.pointerType === "mouse" && setSel(null)}
        onKeyDown={(e) => {
          const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
          if (d) { e.preventDefault(); setSel(Math.min(n - 1, Math.max(0, at + d))); }
        }}
      >
        {w > 0 && (
          <>
            {ys.map((v) => (
              <g key={v}>
                <line x1={pl} x2={w - pr} y1={y(v)} y2={y(v)} stroke={v === 0 && lo < 0 ? "var(--neg)" : "var(--line)"} strokeOpacity={v === 0 && lo < 0 ? 0.6 : 1} />
                <text x={pl - 8} y={y(v) + 4} fill="var(--mute)" fontSize="12" textAnchor="end">{axis(v)}</text>
              </g>
            ))}
            {names.map((t, i) => ((n - 1 - i) % every === 0 ? <text key={i} x={x(i)} y={h - 6} fill="var(--mute)" fontSize="12" textAnchor={i === n - 1 ? "end" : "middle"}>{i ? t.slice(0, 3) : t}</text> : null))}
            <line x1={x(at)} x2={x(at)} y1={pt} y2={h - pb} stroke="var(--ink)" strokeOpacity=".25" />
            {series.map((s, i) => (
              <polyline key={i} points={s.map((v, k) => `${x(k).toFixed(1)},${y(v).toFixed(1)}`).join(" ")} fill="none" stroke={LINES[i].color} strokeWidth="2.5" strokeDasharray={LINES[i].dash} strokeLinejoin="round" strokeLinecap="round" />
            ))}
            {series.map((s, i) => <circle key={i} cx={x(at)} cy={y(s[at])} r="5" fill={LINES[i].color} stroke="var(--s1-solid)" strokeWidth="2" />)}
          </>
        )}
      </svg>

      {!debt && rs.some((r) => r.lowest.cents < 0) && (
        <p className="neg">{rs.filter((r) => r.lowest.cents < 0).map((r) => `${r.name}: falta dinheiro em ${dayMonth(r.lowest.date)} (saldo de ${fmt0(r.lowest.cents).replace("-", "−").replace(/\s/g, "\u00a0")})`).join(". ")}.</p>
      )}
      <details className="nums">
        <summary>Ver os números</summary>
        <div className="mt-wrap">
          <table className="mt">
            <thead><tr><th scope="col">Em R$</th>{rs.map((r, i) => <th scope="col" key={i}>{r.name}</th>)}</tr></thead>
            <tbody>
              {names.map((t, k) => (
                <tr key={k}><th scope="row">{t}</th>{series.map((s, i) => <td key={i} className={cls(s[k])}>{plain(s[k])}</td>)}</tr>
              ))}
              <tr className="sum"><th scope="row">Dia mais apertado</th>{rs.map((r, i) => <td key={i} className={cls(r.lowest.cents)}>{plain(r.lowest.cents)}<small>{dayMonth(r.lowest.date)}</small></td>)}</tr>
              {hasDebt && !debt && <tr className="sum"><th scope="row">Dívida no fim</th>{rs.map((r, i) => <td key={i}>{plain(r.debtLeft)}</td>)}</tr>}
              {rs.some((r) => r.interest > 0) && <tr className="sum"><th scope="row">Juros no período</th>{rs.map((r, i) => <td key={i}>{plain(r.interest)}</td>)}</tr>}
            </tbody>
          </table>
        </div>
      </details>
      {card.warn.map((t, i) => <p className="hint" key={i}>{t}</p>)}
      <p className="hint">Estimativa com suas contas cadastradas e seu gasto médio.</p>
    </div>
  );
}

// Um gráfico pequeno por categoria, cada um na própria escala (senão o aluguel achata o resto). Tocar num mês muda o mês em todos.
export function SpendCharts({ card }: { card: SpendCard }) {
  const last = card.months.length - 1;
  const [sel, setSel] = useState(last);
  const top = (vals: number[]) => Math.max(1, ...vals);
  const m = card.months[sel];
  return (
    <div className="card spend">
      <h3>Gastos por categoria</h3>
      <p className="lbl" aria-live="polite">{monthLong(m).replace(/^./, (c) => c.toUpperCase())}{m === card.current ? ", até hoje" : ""}. Toque num mês para comparar.</p>
      <div className="smalls">
        {card.cats.map((c) => (
          <div key={c.name}>
            <div className="small-h"><span>{c.name}</span><b>{fmt0(c.vals[sel])}</b></div>
            <div className="bars">
              {card.months.map((ym, i) => (
                <button type="button" key={ym} aria-pressed={i === sel} aria-label={`${c.name}, ${monthLong(ym)}: ${fmt0(c.vals[i])}`} onClick={() => setSel(i)} onMouseEnter={() => setSel(i)}>
                  <span className="plot"><i className={ym === card.current ? "part" : undefined} style={{ height: c.vals[i] > 0 ? `${Math.max(2, (c.vals[i] / top(c.vals)) * 100)}%` : 0 }} /></span>
                  {monthShort(ym)}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      <p className="hint" style={{ marginTop: 14 }}>Cada categoria tem a própria escala: compare os meses pela altura e as categorias pelo valor.{card.months.includes(card.current) ? " Barra listrada: mês em andamento." : ""} Sem transferências entre suas contas.</p>
    </div>
  );
}
