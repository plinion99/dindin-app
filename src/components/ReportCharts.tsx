"use client";
import { useEffect, useRef, useState } from "react";

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const R = (c: number) => brl.format(Math.round(c / 100));
const short = (c: number) => (c >= 100000 ? `${(c / 100000).toFixed(1).replace(".", ",")} mil` : R(c));

function useWidth<T extends Element>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

// Pega o índice mais próximo do dedo/mouse ao longo do eixo x.
function usePick(n: number, x0: number, x1: number) {
  const [sel, setSel] = useState<number | null>(null);
  const pick = (el: Element, clientX: number) => {
    const px = clientX - el.getBoundingClientRect().left;
    const i = Math.round(((px - x0) / Math.max(1, x1 - x0)) * (n - 1));
    setSel(Math.min(n - 1, Math.max(0, i)));
  };
  return [sel, setSel, pick] as const;
}

// Ritmo do mês: gasto acumulado deste mês contra o do mês passado.
export function PaceChart({ cur, prev, today, labels }: { cur: number[]; prev: number[]; today: number; labels: [string, string] }) {
  const [ref, w] = useWidth<SVGSVGElement>();
  const h = 200, pl = 6, pr = 6, pt = 12, pb = 24;
  const n = Math.max(cur.length, prev.length);
  const shown = cur.slice(0, today);
  const max = Math.max(1, ...shown, ...prev);
  const x = (i: number) => pl + (i / Math.max(1, n - 1)) * (w - pl - pr);
  const y = (v: number) => pt + (1 - v / max) * (h - pt - pb);
  const line = (a: number[]) => a.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const [sel, setSel, pick] = usePick(n, pl, w - pr);
  const i = sel ?? today - 1;
  const a = i < shown.length ? shown[i] : null;
  const b = prev[Math.min(i, prev.length - 1)];
  const diff = a != null && b ? Math.round(((a - b) / b) * 100) : null;
  return (
    <div className="rc">
      <p className="readout" aria-live="polite">
        <span>até o dia {i + 1}</span>
        <span className="sw s1" />{a != null ? <b>{R(a)}</b> : <b className="mute">–</b>}
        <span className="sw s2" /><span>{R(b)}</span>
        {diff != null && <span className={diff > 0 ? "neg" : "pos"}>{diff > 0 ? `${diff}% a mais` : `${-diff}% a menos`}</span>}
      </p>
      <svg ref={ref} className="chart" viewBox={`0 0 ${w || 1} ${h}`} role="img"
        aria-label={`Gasto acumulado: ${labels[0]} ${R(shown[shown.length - 1] ?? 0)} até hoje; ${labels[1]} ${R(prev[Math.min(today, prev.length) - 1] ?? 0)} no mesmo dia`}
        onPointerDown={(e) => pick(e.currentTarget, e.clientX)}
        onPointerMove={(e) => (e.pointerType === "mouse" || e.buttons) && pick(e.currentTarget, e.clientX)}
        onPointerLeave={(e) => e.pointerType === "mouse" && setSel(null)}>
        {w > 0 && (
          <>
            <line x1={pl} x2={w - pr} y1={h - pb} y2={h - pb} stroke="var(--line)" />
            <polyline points={line(prev)} fill="none" stroke="var(--s-b)" strokeWidth="2" strokeDasharray="4 5" strokeLinecap="round" />
            <polyline points={line(shown)} fill="none" stroke="var(--s-a)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
            <line x1={x(i)} x2={x(i)} y1={pt} y2={h - pb} stroke="var(--ink)" strokeOpacity=".25" />
            {a != null && <circle cx={x(i)} cy={y(a)} r="5" fill="var(--s-a)" stroke="var(--s1-solid)" strokeWidth="2" />}
            <circle cx={x(Math.min(i, prev.length - 1))} cy={y(b)} r="4" fill="var(--s-b)" stroke="var(--s1-solid)" strokeWidth="2" />
            {[0, 9, 19, n - 1].map((d) => (
              <text key={d} x={x(d)} y={h - 6} fill="var(--mute)" fontSize="12" textAnchor={d === 0 ? "start" : d === n - 1 ? "end" : "middle"}>{d + 1}</text>
            ))}
          </>
        )}
      </svg>
      <div className="legend"><span><span className="sw s1" />{labels[0]}</span><span><span className="sw s2 dash" />{labels[1]}</span></div>
    </div>
  );
}

// Entrou e saiu por mês: duas colunas lado a lado, toque para ler.
export function FlowColumns({ months }: { months: { label: string; inc: number; out: number; current: boolean }[] }) {
  const [ref, w] = useWidth<SVGSVGElement>();
  const h = 210, pt = 10, pb = 24;
  const n = months.length;
  const max = Math.max(1, ...months.flatMap((m) => [m.inc, m.out]));
  const slot = w / Math.max(1, n);
  const bw = Math.max(4, Math.min(18, slot / 3 - 2));
  const y = (v: number) => pt + (1 - v / max) * (h - pt - pb);
  const [sel, setSel, pick] = usePick(n, slot / 2, w - slot / 2);
  const i = sel ?? n - 1;
  const m = months[i];
  return (
    <div className="rc">
      <p className="readout" aria-live="polite">
        <span>{m.label}{m.current ? " (em andamento)" : ""}</span>
        <span className="sw s1" /><span>entrou <b>{R(m.inc)}</b></span>
        <span className="sw s2" /><span>saiu <b>{R(m.out)}</b></span>
        <span className={m.inc - m.out >= 0 ? "pos" : "neg"}>{m.inc - m.out >= 0 ? "sobrou" : "faltou"} {R(Math.abs(m.inc - m.out))}</span>
      </p>
      <svg ref={ref} className="chart" viewBox={`0 0 ${w || 1} ${h}`} role="img"
        aria-label={months.map((x) => `${x.label}: entrou ${R(x.inc)}, saiu ${R(x.out)}`).join("; ")}
        onPointerDown={(e) => pick(e.currentTarget, e.clientX)}
        onPointerMove={(e) => (e.pointerType === "mouse" || e.buttons) && pick(e.currentTarget, e.clientX)}
        onPointerLeave={(e) => e.pointerType === "mouse" && setSel(null)}>
        {w > 0 && months.map((mo, k) => {
          const cx = slot * k + slot / 2;
          return (
            <g key={mo.label} opacity={sel == null || sel === k ? 1 : 0.45}>
              {k === i && <rect x={cx - slot / 2 + 2} y={pt} width={slot - 4} height={h - pt - pb} rx="10" fill="var(--s3)" opacity=".6" />}
              <rect x={cx - bw - 1} y={y(mo.inc)} width={bw} height={Math.max(0, h - pb - y(mo.inc))} rx="4" fill="var(--s-a)" />
              <rect x={cx + 1} y={y(mo.out)} width={bw} height={Math.max(0, h - pb - y(mo.out))} rx="4" fill="var(--s-b)" />
              <text x={cx} y={h - 6} fill="var(--mute)" fontSize="12" textAnchor="middle">{mo.label}</text>
            </g>
          );
        })}
        {w > 0 && <line x1={0} x2={w} y1={h - pb} y2={h - pb} stroke="var(--line)" />}
      </svg>
      <div className="legend"><span><span className="sw s1" />Entrou</span><span><span className="sw s2" />Saiu</span><span>Maior mês: {short(max)}</span></div>
    </div>
  );
}
