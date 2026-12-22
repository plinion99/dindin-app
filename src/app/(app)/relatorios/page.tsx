import Link from "next/link";
import { getAccounts } from "@/lib/data";
import { baseMonths, biggest, byHolder, byWeekday, categoryByMonth, compareCategories, cumulative, firstDate, fixedShare, monthFlow, repeating, spendByCategory, topMerchants } from "@/lib/reports";
import { addMonths, dayMonth, fmt0, monthLong, monthOf, monthShort, today } from "@/lib/money";
import { FlowColumns, PaceChart } from "@/components/ReportCharts";
import { DiffBars, MonthTable } from "@/components/MonthTable";

const DOW = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const VIEWS = [["resumo", "Resumo"], ["categorias", "Categorias"], ["comparar", "Comparar"], ["gastos", "Gastos"]] as const;
type View = (typeof VIEWS)[number][0];
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

export default async function Relatorios({ searchParams }: { searchParams: Promise<{ m?: string; vs?: string; v?: string }> }) {
  const now = monthOf(today());
  const { m: asked, vs: askedVs, v: askedView } = await searchParams;
  const view: View = VIEWS.find(([k]) => k === askedView)?.[0] ?? "resumo";
  const ym = asked && /^\d{4}-\d{2}$/.test(asked) && asked <= now ? asked : now;
  const isNow = ym === now;
  const dayNow = isNow ? Number(today().slice(8, 10)) : 31;

  const [flow, cats, pace, merchants, big, dow, rep, holders, fixed, accounts, base] = await Promise.all([
    monthFlow(addMonths(now, -11), 12),
    spendByCategory(ym),
    cumulative(ym),
    topMerchants(ym),
    biggest(ym),
    byWeekday(),
    repeating(),
    byHolder(ym),
    fixedShare(ym),
    getAccounts(),
    baseMonths(ym),
  ]);

  // Comparativos. Mês em andamento: compara só até o dia de hoje, dos dois lados.
  const first = await firstDate();
  const firstYm = first ? monthOf(first) : now;
  const partial = first && !first.endsWith("-01") ? firstYm : null; // o primeiro mês do histórico veio pela metade
  const tableMonths = Array.from({ length: 6 }, (_, i) => addMonths(now, i - 5)).filter((x) => x >= firstYm);
  const fullMonths = tableMonths.filter((x) => x !== now && x !== partial);
  const vsMonths = tableMonths.filter((x) => x !== ym && x !== now && x !== partial).reverse();
  const prevYm = addMonths(ym, -1);
  const vs = askedVs && (askedVs === "media" ? base.length > 1 : vsMonths.includes(askedVs)) ? askedVs : vsMonths.includes(prevYm) ? prevYm : (vsMonths[0] ?? null);
  const refs = vs === "media" ? base : vs ? [vs] : [];
  const [table, diffs] = await Promise.all([categoryByMonth(tableMonths), compareCategories(ym, refs, dayNow)]);
  const curSum = diffs.reduce((s, d) => s + d.cur, 0);
  const refSum = diffs.reduce((s, d) => s + d.ref, 0);
  const changed = diffs.filter((d) => Math.abs(d.cur - d.ref) >= 1000);
  const vsName = vs === "media" ? `média de ${base.map(monthShort).join(", ")}` : vs ? monthLong(vs) : "";
  const link = (o: { m?: string; v?: View; vs?: string }) => {
    const m = o.m ?? ym, v = o.v ?? view;
    const u = new URLSearchParams({ ...(m !== now && { m }), ...(v !== "resumo" && { v }), ...(o.vs && { vs: o.vs }) });
    return u.size ? `/relatorios?${u}` : "/relatorios";
  };

  const month = flow.find((f) => f.ym === ym) ?? { ym, inc: 0, out: 0 };
  const past = flow.filter((f) => base.includes(f.ym));
  const avg = past.length ? past.reduce((s, f) => s + f.out, 0) / past.length : 0;
  // Gráfico de 12 meses começa no primeiro mês com dados (mínimo de 6 colunas).
  const firstData = flow.findIndex((f) => f.inc || f.out);
  const shownFlow = flow.slice(Math.max(0, Math.min(firstData < 0 ? 6 : firstData, flow.length - 6)));
  const total = cats.reduce((s, c) => s + c.total, 0);
  const guess = cats.reduce((s, c) => s + c.guess, 0);
  const uncategorized = cats.find((c) => c.id == null)?.total ?? 0;
  const cmax = Math.max(1, ...cats.map((c) => Math.max(c.total, c.avg3)));
  const today_ = Math.min(dayNow, pace.cur.length);
  const sameDayPrev = pace.prev[Math.min(today_, pace.prev.length) - 1] ?? 0;
  const paceNow = pace.cur[today_ - 1] ?? 0;
  const paceDiff = sameDayPrev ? Math.round(((paceNow - sameDayPrev) / sameDayPrev) * 100) : null;
  const dmax = Math.max(1, ...dow.map((d) => d.avg));
  const topDow = [...dow].sort((a, b) => b.avg - a.avg)[0];
  const reserve = accounts.filter((a) => a.kind === "reserva").reduce((s, a) => s + a.balance_cents, 0);
  const saved = month.inc - month.out;
  const rising = cats
    .filter((c) => c.id != null && c.avg3 >= 5000 && c.total > c.avg3 * 1.2 && c.total - c.avg3 > 10000)
    .sort((a, b) => b.total - b.avg3 - (a.total - a.avg3))
    .slice(0, 3);
  const monthsPicker = Array.from({ length: 6 }, (_, i) => addMonths(now, -i));

  const headline = !month.out
    ? `Sem gastos em ${monthLong(ym)} ainda`
    : avg && isNow && paceDiff != null
      ? paceDiff > 0
        ? `Você está gastando ${paceDiff}% mais rápido que no mês passado`
        : `Você está gastando ${-paceDiff}% mais devagar que no mês passado`
      : avg
        ? `${monthLong(ym)}: ${fmt0(month.out)} de gasto, ${month.out > avg ? `${pct(month.out - avg, avg)}% acima` : `${pct(avg - month.out, avg)}% abaixo`} da média`
        : `${monthLong(ym)}: ${fmt0(month.out)} de gasto`;

  return (
    <section className="reports">
      <h1>{headline}</h1>
      <p className="sub">Sem contar transferências entre suas contas.{guess > 0 && <> {pct(guess, total)}% do gasto do mês está com <b>categoria provisória</b> (palpite), que vale aqui até você <Link href="/transacoes">revisar</Link>.</>}</p>

      <nav className="pills" aria-label="Mês">
        {monthsPicker.map((m) => (
          <Link key={m} href={link({ m })} scroll={false} aria-current={m === ym ? "page" : undefined}>{monthShort(m)}</Link>
        ))}
      </nav>

      <nav className="tabs" aria-label="Partes do relatório">
        {VIEWS.map(([k, label]) => <Link key={k} href={link({ v: k })} scroll={false} aria-current={k === view ? "page" : undefined}>{label}</Link>)}
      </nav>

      {view === "resumo" && (<>
      <div className="grid k4">
        <div className="card kpi"><p className="lbl">Entrou</p><p className="v">{fmt0(month.inc)}</p></div>
        <div className="card kpi"><p className="lbl">Saiu</p><p className="v">{fmt0(month.out)}</p>{avg > 0 && <span className="chip">média {fmt0(avg)}</span>}</div>
        <div className="card kpi"><p className="lbl">{saved >= 0 ? "Sobrou" : "Faltou"}</p><p className={`v ${saved >= 0 ? "pos" : "neg"}`}>{fmt0(Math.abs(saved))}</p>{month.inc > 0 && <span className="chip">{pct(saved, month.inc)}% do que entrou</span>}</div>
        <div className="card kpi"><p className="lbl">Contas fixas</p><p className="v">{pct(fixed.fixed, fixed.total)}%</p><span className="chip">{fmt0(fixed.fixed)} do gasto</span></div>
      </div>

      <div className="grid g2 sec">
        <div className="card">
          <div className="ttl"><h3>Ritmo do mês</h3>{paceDiff != null && isNow && <span className={`chip ${paceDiff > 0 ? "neg" : "pos"}`}>{paceDiff > 0 ? "+" : ""}{paceDiff}% vs mesmo dia</span>}</div>
          <PaceChart cur={pace.cur} prev={pace.prev} today={today_} labels={[monthLong(ym), monthLong(addMonths(ym, -1))]} />
        </div>
        <div className="card">
          <div className="ttl"><h3>Entrou e saiu por mês</h3></div>
          <FlowColumns months={shownFlow.map((f) => ({ label: monthShort(f.ym), inc: f.inc, out: f.out, current: f.ym === now }))} />
        </div>
      </div>

      {(rising.length > 0 || uncategorized > 0 || topDow?.avg > 0) && (
        <div className="card sec">
          <h3>O que chama atenção</h3>
          <ul className="insights">
            {rising.map((c) => (
              <li key={c.name}><b>{c.name}</b> está {fmt0(c.total - c.avg3)} acima da média dos últimos 3 meses ({fmt0(c.total)} contra {fmt0(c.avg3)}).</li>
            ))}
            {topDow?.avg > 0 && <li>Nos últimos 90 dias, <b>{["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"][topDow.dow]}</b> é o dia em que você mais gasta: {fmt0(topDow.avg)} em média.</li>}
            {rep.length > 0 && <li><b>{rep.length} {rep.length === 1 ? "cobrança se repete" : "cobranças se repetem"}</b> todo mês, somando {fmt0(rep.reduce((s, r) => s + r.avg, 0))}. Veja se alguma é assinatura esquecida.</li>}
            {uncategorized > 0 && <li><b>{fmt0(uncategorized)}</b> ainda estão sem categoria nenhuma, a maior parte Pix para pessoas. <Link href="/transacoes">Revisar</Link>.</li>}
            {reserve > 0 && avg > 0 && <li>Sua reserva cobre <b>{(reserve / avg).toFixed(1).replace(".", ",")} meses</b> do seu gasto médio.</li>}
          </ul>
        </div>
      )}
      </>)}

      {view === "categorias" && (<>
      <div className="card sec">
        <div className="ttl"><h3>Para onde foi o dinheiro em {monthLong(ym)}</h3><span className="chip">{fmt0(total)}</span></div>
        {!cats.length && <p className="empty">Sem gastos neste mês.</p>}
        <div className="catlist">
          {cats.map((c) => {
            const d = c.avg3 >= 5000 ? Math.round(((c.total - c.avg3) / c.avg3) * 100) : null;
            return (
              <div className="cat" key={c.name}>
                <div className="cat-h">
                  <span className="nm">{c.name}{c.id == null && <small> · Pix para pessoas e o que não deu para adivinhar</small>}</span>
                  <span className="val">{fmt0(c.total)} <small>{pct(c.total, total)}%</small></span>
                </div>
                <div className={`ctrack${c.id == null ? " none" : ""}`} title={`${c.name}: ${fmt0(c.total)}, média de 3 meses ${fmt0(c.avg3)}`}>
                  <i className="ok" style={{ width: `${((c.total - c.guess) / cmax) * 100}%` }} />
                  <i className="gs" style={{ width: `${(c.guess / cmax) * 100}%` }} />
                  {c.avg3 > 0 && <em style={{ left: `${(c.avg3 / cmax) * 100}%` }} />}
                </div>
                <small className="cat-f">
                  {c.count} {c.count === 1 ? "lançamento" : "lançamentos"}
                  {c.guess > 0 && ` · ${fmt0(c.guess)} em palpite`}
                  {d != null && <> · <span className={d > 15 ? "neg" : d < -15 ? "pos" : ""}>{d > 0 ? "+" : ""}{d}% vs média</span></>}
                  {d == null && c.id != null && base.length > 0 && " · sem média para comparar"}
                </small>
              </div>
            );
          })}
        </div>
        {cats.length > 0 && (
          <div className="legend" style={{ marginTop: 14 }}>
            <span><span className="sw ok" />confirmado</span><span><span className="sw gs" />palpite (falta revisar)</span><span><span className="sw tick" />média dos 3 meses anteriores</span>
          </div>
        )}
      </div>
      </>)}

      {view === "comparar" && (<>
      {vs && (
        <div className="card sec" id="comparar">
          <div className="ttl"><h3>O que mudou em {monthLong(ym)}</h3>{refSum > 0 && pct(Math.abs(curSum - refSum), refSum) > 0 && <span className={`chip ${curSum > refSum ? "neg" : "pos"}`}>{curSum > refSum ? "+" : "−"}{pct(Math.abs(curSum - refSum), refSum)}% no total</span>}</div>
          <nav className="pills sm" aria-label="Comparar com">
            {vsMonths.map((v) => <Link key={v} scroll={false} href={link({ vs: v })} aria-current={v === vs ? "page" : undefined}>vs {monthShort(v)}</Link>)}
            {base.length > 1 && <Link scroll={false} href={link({ vs: "media" })} aria-current={vs === "media" ? "page" : undefined}>vs média</Link>}
          </nav>
          <p className="cmp">Você gastou <b>{fmt0(curSum)}</b>{isNow && <> até o dia {dayNow}</>}, contra <b>{fmt0(refSum)}</b> {vs === "media" ? "na" : "em"} {vsName}{isNow && <> no mesmo período</>}: <b className={curSum > refSum ? "neg" : "pos"}>{fmt0(Math.abs(curSum - refSum))} a {curSum > refSum ? "mais" : "menos"}</b>.</p>
          {changed.length ? <DiffBars diffs={changed.slice(0, 10)} /> : <p className="empty">Nenhuma categoria mudou de forma relevante.</p>}
        </div>
      )}

      {tableMonths.length > 1 && (
        <div className="card sec">
          <div className="ttl"><h3>Mês a mês por categoria</h3><Link href="/perguntar">Fazer uma pergunta</Link></div>
          <MonthTable months={tableMonths} flow={tableMonths.map((x) => flow.find((f) => f.ym === x)!)} cats={table} full={fullMonths} current={now} />
          <p className="hint">* em andamento. A média usa só meses completos{fullMonths.length > 0 && ` (${fullMonths.map(monthShort).join(", ")})`}{partial && tableMonths.includes(partial) && `; ${monthLong(partial)} fica fora porque o histórico começa no dia ${Number(first!.slice(8))}`}. Toque num valor para ver as transações.</p>
        </div>
      )}
      </>)}

      {view === "gastos" && (<>
      <div className="grid g2 sec">
        <div className="card">
          <h3>Onde mais gastou</h3>
          {!merchants.length && <p className="empty">Sem gastos neste mês.</p>}
          <div className="list">
            {merchants.map((m) => (
              <div className="it" key={m.who}>
                <div className="what">{m.who}<small>{m.count} {m.count === 1 ? "vez" : "vezes"}</small></div>
                <span className="amt">{fmt0(m.total)}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="card">
          <h3>Maiores gastos do mês</h3>
          {!big.length && <p className="empty">Sem gastos neste mês.</p>}
          <div className="list">
            {big.map((b) => (
              <div className="it" key={b.id}>
                <div className="what">{b.who}<small>{dayMonth(b.date)} · {b.category ?? "sem categoria"}{b.status === "review" && b.category ? " (palpite)" : ""}</small></div>
                <span className="amt">{fmt0(b.total)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="grid g2 sec">
        <div className="card">
          <h3>Cobranças que se repetem</h3>
          <p className="sub" style={{ marginTop: 4 }}>Mesmo destino em pelo menos 3 dos últimos 4 meses, com valor parecido.</p>
          {!rep.length && <p className="empty">Nada se repetindo ainda. Com mais meses de histórico isso aparece.</p>}
          <div className="list">
            {rep.map((r) => (
              <div className="it" key={r.who}>
                <div className="what">{r.who}<small>{r.months} meses · último em {dayMonth(r.last)}</small></div>
                <span className="amt">{fmt0(r.avg)}<small>por mês</small></span>
              </div>
            ))}
          </div>
        </div>
        <div className="card">
          <h3>Gasto médio por dia da semana</h3>
          <p className="sub" style={{ marginTop: 4 }}>Últimos 90 dias.</p>
          <div className="dows">
            {[1, 2, 3, 4, 5, 6, 0].map((k) => {
              const d = dow.find((x) => x.dow === k) ?? { dow: k, avg: 0 };
              return (
                <div className="dow" key={k} title={`${DOW[k]}: ${fmt0(d.avg)}`}>
                  <em>{d.avg ? fmt0(d.avg).replace("R$", "").trim() : "–"}</em>
                  <div className="st"><b className={d.dow === topDow?.dow ? "cur" : ""} style={{ height: `${(d.avg / dmax) * 100}%` }} /></div>
                  <span>{DOW[k]}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {holders.length > 1 && (
        <div className="card sec">
          <h3>PJ e PF em {monthLong(ym)}</h3>
          <div className="grid k3h">
            {holders.map((hd) => (
              <div key={hd.holder} className="holder">
                <p className="lbl">Contas {hd.holder}</p>
                <p>Entrou <b className="pos">{fmt0(hd.inc)}</b></p>
                <p>Gastou <b>{fmt0(hd.out)}</b></p>
                {hd.moved_out > 0 && <p>Mandou para outra conta sua <b>{fmt0(hd.moved_out)}</b></p>}
              </div>
            ))}
          </div>
        </div>
      )}
      </>)}
    </section>
  );
}
