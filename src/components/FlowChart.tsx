"use client";
import { useEffect, useRef, useState } from "react";
import { addMonths, monthShort } from "@/lib/money";

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const R = (c: number) => brl.format(Math.round(c / 100));
const isoAt = (start: string, i: number) => new Date(Date.parse(start) + i * 864e5).toISOString().slice(0, 10);
const indexOf = (start: string, iso: string) => Math.round((Date.parse(iso) - Date.parse(start)) / 864e5);

// start: dia do primeiro valor de series. today: posição de hoje em series.
type Props = { start: string; series: number[]; today: number; incoming: { day: number; cents: number }[]; dailyVar: string };

// Saldo dia a dia: linha cheia até hoje, pontilhada até o fim do mês.
// Os botões esticam a linha para trás; arraste o dedo (ou passe o mouse) para ler cada dia.
export function FlowChart({ start, series, today, incoming, dailyVar }: Props) {
  const ref = useRef<SVGSVGElement>(null);
  const [w, setW] = useState(0);
  const [sel, setSel] = useState<number | null>(null);
  const [range, setRange] = useState("mes");
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const todayIso = isoAt(start, today);
  const ym = todayIso.slice(0, 7);
  const monthStart = indexOf(start, `${ym}-01`);
  // Só aparecem os períodos que o histórico alcança; "Tudo" vai até o primeiro lançamento.
  const ranges = [{ k: "mes", label: "Mês", from: Math.max(0, monthStart) }];
  for (const n of [3, 6, 12]) {
    const from = indexOf(start, `${addMonths(ym, 1 - n)}-01`);
    if (from > 0) ranges.push({ k: String(n), label: `${n} meses`, from });
  }
  if (monthStart > 0) ranges.push({ k: "tudo", label: "Tudo", from: 0 });
  const { k: active, from: first } = ranges.find((r) => r.k === range) ?? ranges[0];
  const long = active !== "mes";
  const last = series.length - 1;

  const h = 220, pl = 8, pr = 8, pt = 14, pb = 26;
  const view = series.slice(first);
  const mn = Math.min(0, ...view), mx = Math.max(1, ...view);
  const span = mx - mn || 1;
  const top = mx + span * 0.08, bottom = mn - span * 0.04;
  const x = (i: number) => pl + ((i - first) / Math.max(1, last - first)) * (w - pl - pr);
  const y = (v: number) => pt + ((top - v) / (top - bottom)) * (h - pt - pb);
  const line = (a: number, b: number) => series.slice(a, b + 1).map((v, k) => `${x(a + k).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const stroke = long ? 2.5 : 3;

  let lo = today; // menor saldo previsto daqui até o fim do mês
  for (let i = today; i <= last; i++) if (series[i] < series[lo]) lo = i;
  const dips = lo > today && series[lo] < series[today];
  let hiPast = first, loPast = first; // extremos do que já aconteceu
  for (let i = first; i <= today; i++) {
    if (series[i] > series[hiPast]) hiPast = i;
    if (series[i] < series[loPast]) loPast = i;
  }

  const dm = (i: number) => {
    const iso = isoAt(start, i);
    return `${Number(iso.slice(8))} de ${monthShort(iso.slice(0, 7))}${iso.slice(0, 4) === ym.slice(0, 4) ? "" : ` de ${iso.slice(0, 4)}`}`;
  };

  // Eixo: dias no mês; nomes dos meses nos períodos longos, sem deixar um em cima do outro.
  const ticks: { i: number; t: string; a: "start" | "middle" | "end" }[] = [];
  if (!long) {
    const n = last - first;
    for (const d of [0, 9, 19, n]) if (d <= n) ticks.push({ i: first + d, t: String(Number(isoAt(start, first + d).slice(8))), a: d === 0 ? "start" : d === n ? "end" : "middle" });
  } else {
    for (let m = isoAt(start, first).slice(0, 7); m <= ym; m = addMonths(m, 1)) {
      const i = Math.max(first, indexOf(start, `${m}-01`));
      const prev = ticks[ticks.length - 1];
      if (!prev || x(i) - x(prev.i) >= 40) ticks.push({ i, t: monthShort(m), a: "start" });
      else if (ticks.length === 1 && prev.i === first) ticks[0] = { i, t: monthShort(m), a: "start" };
    }
  }

  function pick(clientX: number) {
    const el = ref.current;
    if (!el || !w) return;
    const px = clientX - el.getBoundingClientRect().left;
    const i = first + Math.round(((px - pl) / (w - pl - pr)) * (last - first));
    setSel(Math.min(last, Math.max(first, i)));
  }

  const at = sel != null && sel >= first ? sel : today;
  const val = series[at];
  const kind = at < today ? "realizado" : at === today ? "hoje" : "previsto";
  const inc = incoming.filter((i) => monthStart + i.day - 1 === at && at > today).reduce((s, i) => s + i.cents, 0);
  const moved = at > 0 && at <= today ? val - series[at - 1] : 0;

  return (
    <div className="flow">
      {ranges.length > 1 && (
        <div className="ranges" role="group" aria-label="Período do gráfico">
          {ranges.map((r) => (
            <button type="button" key={r.k} aria-pressed={r.k === active} onClick={() => { setRange(r.k); setSel(null); }}>{r.label}</button>
          ))}
        </div>
      )}
      <p className="readout" aria-live="polite">
        <span>{dm(at)} · {kind}</span>
        <b className={val < 0 ? "neg" : ""}>{R(val)}</b>
        {Math.abs(moved) >= 100 && <span className={moved > 0 ? "pos" : ""}>{moved > 0 ? "+" : "−"}{R(Math.abs(moved))} no dia</span>}
        {inc > 0 && <span className="pos">+{R(inc)} entra</span>}
      </p>
      <svg
        ref={ref}
        className="chart"
        viewBox={`0 0 ${w || 1} ${h}`}
        role="img"
        aria-label={`Saldo dia a dia desde ${dm(first)}: hoje ${R(series[today])}, previsto no fim do mês ${R(series[last])}. Maior ${R(series[hiPast])} em ${dm(hiPast)}, menor ${R(series[loPast])} em ${dm(loPast)}`}
        onPointerDown={(e) => pick(e.clientX)}
        onPointerMove={(e) => (e.pointerType === "mouse" || e.buttons) && pick(e.clientX)}
        onPointerLeave={(e) => e.pointerType === "mouse" && setSel(null)}
      >
        {w > 0 && (
          <>
            {mn < 0 && (
              <>
                <line x1={pl} x2={w - pr} y1={y(0)} y2={y(0)} stroke="var(--neg)" strokeOpacity=".5" strokeDasharray="3 5" />
                <text x={pl} y={y(0) - 6} fill="var(--neg)" fontSize="12" opacity=".8">R$ 0</text>
              </>
            )}
            {long && ticks.filter((t) => t.i > first).map((t) => <line key={t.i} x1={x(t.i)} x2={x(t.i)} y1={pt} y2={h - pb} stroke="var(--line)" />)}
            {today > first && <polygon points={`${line(first, today)} ${x(today)},${h - pb} ${x(first)},${h - pb}`} fill="var(--chart-fill)" />}
            {today > first && <polyline points={line(first, today)} fill="none" stroke="var(--chart)" strokeWidth={stroke} strokeLinejoin="round" strokeLinecap="round" />}
            {last > today && <polyline points={line(today, last)} fill="none" stroke="var(--chart)" strokeWidth={stroke} strokeDasharray={long ? "1 5" : "2 7"} strokeLinecap="round" />}
            {!long && <line x1={x(today)} x2={x(today)} y1={pt} y2={h - pb} stroke="var(--line)" strokeWidth="2" />}
            {dips && <circle cx={x(lo)} cy={y(series[lo])} r={long ? 4 : 5} fill="var(--neg)" />}
            {!long && incoming.filter((i) => monthStart + i.day - 1 > today).map((i) => (
              <circle key={i.day} cx={x(monthStart + i.day - 1)} cy={y(series[monthStart + i.day - 1])} r="5" fill="var(--pos)" />
            ))}
            {sel != null && <line x1={x(at)} x2={x(at)} y1={pt} y2={h - pb} stroke="var(--ink)" strokeOpacity=".35" strokeWidth="1.5" />}
            <circle cx={x(at)} cy={y(val)} r={long ? 6 : 7} fill="var(--chart)" stroke="var(--bg)" strokeWidth="3" />
            {ticks.map((t) => (
              <text key={t.i} x={x(t.i)} y={h - 6} fill="var(--mute)" fontSize="13" textAnchor={t.a}>{t.t}</text>
            ))}
          </>
        )}
      </svg>
      <div className="legend">
        {long && <span>Maior: {R(series[hiPast])} em {dm(hiPast)}</span>}
        {long && <span>Menor: {R(series[loPast])} em {dm(loPast)}</span>}
        <span>━ realizado</span>
        <span>┅ previsto (contas, recebimentos e gasto médio de {dailyVar}/dia)</span>
        {dips && (
          <span className={series[lo] < 0 ? "neg" : ""}>● menor saldo previsto: {R(series[lo])} em {dm(lo)}</span>
        )}
        <span>Arraste o dedo no gráfico para ver cada dia.</span>
      </div>
    </div>
  );
}
