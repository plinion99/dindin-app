import Form from "next/form";
import Link from "next/link";
import { Icon } from "@/components/Icons";
import { getCategories, getReviewGroups, guessCount, reviewCount, getTags, getTransactions, searchTotals, type Category, type Tag, type Tx, type TxFilter, type TxSearch } from "@/lib/data";
import { PendingButton } from "@/components/PluggyForms";
import { suggestPattern } from "@/lib/categorize";
import { isCompany } from "@/lib/guess";
import { dayMonth, fmt } from "@/lib/money";
import { confirmGroup, confirmGuesses, confirmTransaction, deleteTransaction, guessNow, renameTransaction, reopenTransaction } from "@/app/actions";

const SOURCE: Record<string, string> = { banco: "palpite do banco", nome: "palpite pelo nome", ia: "palpite da IA" };

const FILTERS = [
  ["review", "A revisar"],
  ["grupos", "Por destinatário"],
  ["all", "Todas"],
  ["in", "Entradas"],
  ["out", "Saídas"],
] as const;
type F = (typeof FILTERS)[number][0];

function CatOptions({ cats, dir }: { cats: Category[]; dir?: number }) {
  // Saída mostra primeiro as categorias de saída; entrada, as de entrada.
  const order = (dir ?? -1) > 0 ? (["in", "out", "transfer"] as const) : (["out", "in", "transfer"] as const);
  return (
    <>
      {order.map((k) => (
        <optgroup key={k} label={k === "out" ? "Saídas" : k === "in" ? "Entradas" : "Entre contas"}>
          {cats.filter((c) => c.kind === k).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </optgroup>
      ))}
    </>
  );
}

function TxRow({ t, cats, tags }: { t: Tx; cats: Category[]; tags: Tag[] }) {
  return (
    <div className="it">
      <span className="ic"><Icon n={t.amount_cents > 0 ? "in" : "out"} /></span>
      <div className="what">
        <details className="rename">
          <summary>{t.title || t.description}</summary>
          <form action={renameTransaction} className="inline">
            <input type="hidden" name="id" value={t.id} />
            <input name="titulo" defaultValue={t.title ?? ""} placeholder="Nome para este lançamento" aria-label="Nome para este lançamento" />
            <button className="btn sm">Salvar</button>
          </form>
          {t.title && <small>No banco: {t.description}</small>}
        </details>
        <small>{dayMonth(t.date)} · {t.account}{t.tag ? ` · #${t.tag}` : ""}</small>
        {t.status !== "ok" && t.guess_source && t.category && (
          <small className="guess">{SOURCE[t.guess_source] ?? "palpite"}: <b>{t.category}</b>{t.guess_note ? ` · ${t.guess_note}` : ""}</small>
        )}
      </div>
      <span className={`amt ${t.amount_cents > 0 ? "pos" : ""}`}>{t.amount_cents > 0 ? "+" : ""}{fmt(t.amount_cents)}</span>
      {t.status === "ok" && (
        <form action={deleteTransaction} className="del">
          <input type="hidden" name="id" value={t.id} />
          <button className="btn ghost sm" aria-label={`Apagar ${t.title || t.description}`}><Icon n="trash" size={16} /></button>
        </form>
      )}
      {t.status === "ok" ? (
        <form action={reopenTransaction} className="inline">
          <input type="hidden" name="id" value={t.id} />
          <span className="chip">{t.category ?? "Sem categoria"}</span>
          <button className="btn ghost sm" aria-label={`Mudar categoria de ${t.title || t.description}`}>Mudar</button>
        </form>
      ) : (
        <form action={confirmTransaction} className="inline txform">
          <input type="hidden" name="id" value={t.id} />
          <input type="hidden" name="sinal" value={t.amount_cents > 0 ? 1 : -1} />
          <select name="categoria" required defaultValue={t.category_id ?? ""} aria-label="Categoria" className="catsel">
            <option value="">Escolher categoria</option>
            <CatOptions cats={cats} dir={t.amount_cents} />
            <option value="nova">+ Nova categoria…</option>
          </select>
          {/* Primeiro botão do formulário: é ele que o Enter aciona, nunca o de apagar. */}
          <button className="btn pri sm go">Confirmar</button>
          <input name="categoria_nome" placeholder="Nome da nova categoria" aria-label="Nome da nova categoria" className="newcat" />
          <label className="chk lem"><input type="checkbox" name="lembrar" defaultChecked={isCompany(t.description)} />lembrar</label>
          <details className="opts">
            <summary>Mais opções</summary>
            <input name="padrao" defaultValue={suggestPattern(t.description)} aria-label="Quando a descrição tiver" className="pat" />
            <select name="tag" defaultValue={t.tag_id ?? ""} aria-label="Tag de projeto" className="tagsel">
              <option value="">Sem tag</option>
              {tags.map((g) => <option key={g.id} value={g.id}>#{g.name}</option>)}
              <option value="nova">+ Nova tag…</option>
            </select>
            <input name="tag_nome" placeholder="Nome da nova tag" aria-label="Nome da nova tag" className="newtag" />
            <details className="split">
              <summary>Dividir</summary>
              <p className="hint">Parte deste valor é outra coisa? Ex.: aluguel + sua parte de uma dívida no mesmo Pix.</p>
              <div className="inline">
                <input name="parte2" inputMode="decimal" placeholder="Valor da outra parte" aria-label="Valor da outra parte" />
                <select name="categoria2" defaultValue="" aria-label="Categoria da outra parte" className="cat2sel">
                  <option value="">Categoria da outra parte</option>
                  <CatOptions cats={cats} dir={t.amount_cents} />
                  <option value="nova">+ Nova categoria…</option>
                </select>
                <input name="categoria2_nome" placeholder="Nome da nova categoria" aria-label="Nome da nova categoria da outra parte" className="newcat2" />
              </div>
            </details>
            <button className="btn ghost sm neg" formAction={deleteTransaction} formNoValidate><Icon n="trash" size={16} />Apagar lançamento</button>
          </details>
        </form>
      )}
    </div>
  );
}

const PAGE = 25;

type Params = { n?: string; f?: string; q?: string; cat?: string; de?: string; ate?: string; st?: string };
const isDay = (d?: string) => !!d && /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(d) && new Date(d + "T12:00:00Z").toISOString().startsWith(d);
const fullDay = (d: string) => `${dayMonth(d)}/${d.slice(2, 4)}`;

// Buscar um ano de extrato ou refazer todos os palpites pode demorar.
export const maxDuration = 300;

export default async function Transacoes({ searchParams }: { searchParams: Promise<Params> }) {
  const sp = await searchParams;
  const asked = sp.f as F | undefined;
  const filter: F = asked && FILTERS.some(([k]) => k === asked) ? asked : "review";
  const grouped = filter === "grupos";
  const base: TxFilter = filter === "grupos" ? "review" : filter;
  const text = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const catIds = typeof sp.cat === "string" ? sp.cat.split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0 && n < 2 ** 31) : [];
  const search: TxSearch = { text, cats: catIds, from: isDay(sp.de) ? sp.de : undefined, to: isDay(sp.ate) ? sp.ate : undefined, noTransfer: sp.st === "1" };
  const extra = catIds.length > 0 || !!search.from || !!search.to || !!search.noTransfer;
  const searching = !!text || extra;

  const rows = Number(sp.n);
  const limit = Number.isInteger(rows) && rows > PAGE ? Math.min(rows, 500) : PAGE;

  const [txs, cats, tags, allGroups, totals, waiting, guesses] = await Promise.all([
    getTransactions(base, search),
    getCategories(),
    getTags(),
    grouped ? getReviewGroups() : Promise.resolve([]),
    searchTotals(base, search),
    reviewCount(),
    guessCount(),
  ]);
  // Na busca por destinatário, o grupo aparece inteiro se algum lançamento dele bater.
  const hit = new Set(txs.map((t) => t.id));
  const groups = searching ? allGroups.filter((g) => g.ids.some((id) => hit.has(id))) : allGroups;
  const byId = new Map((grouped && searching ? await getTransactions("review") : txs).map((t) => [t.id, t]));

  // Trocar de filtro mantém a busca; limpar a busca mantém o filtro.
  const href = (f: F, keep = true, n = 0) => {
    const u = new URLSearchParams();
    if (f !== "review") u.set("f", f);
    if (keep && text) u.set("q", text);
    if (keep && catIds.length) u.set("cat", catIds.join(","));
    if (keep && search.from) u.set("de", search.from);
    if (keep && search.to) u.set("ate", search.to);
    if (keep && search.noTransfer) u.set("st", "1");
    if (n) u.set("n", String(n));
    return u.size ? `/transacoes?${u}` : "/transacoes";
  };
  const more = (total: number, max: number) => total > limit && (
    <div className="morerows">
      <span>Mostrando {limit} de {total}</span>
      {limit < max && <Link className="btn" scroll={false} replace href={href(filter, true, limit + PAGE)}>Mostrar mais</Link>}
    </div>
  );
  const nothing = (
    <p className="empty">Nada encontrado{text && <> para “{text}”</>} em {FILTERS.find(([k]) => k === filter)![1]}.{filter !== "all" && <> <Link href={href("all")}>Procurar em todas</Link>.</>}</p>
  );
  return (
    <section>
      <h1>Transações</h1>
      <p className="sub">Confirme ou troque o palpite de categoria. Com “lembrar” marcado, da próxima vez eu categorizo sozinho.</p>
      <Form action="/transacoes" className="search" role="search" key={`${filter}|${text}`}>
        {filter !== "review" && <input type="hidden" name="f" value={filter} />}
        {catIds.length > 0 && <input type="hidden" name="cat" value={catIds.join(",")} />}
        {search.from && <input type="hidden" name="de" value={search.from} />}
        {search.to && <input type="hidden" name="ate" value={search.to} />}
        {search.noTransfer && <input type="hidden" name="st" value="1" />}
        <Icon n="search" />
        <input type="search" name="q" defaultValue={text} placeholder="Nome, categoria, tag ou valor" aria-label="Pesquisar transações" autoComplete="off" enterKeyHint="search" />
        <button className="btn pri sm">Pesquisar</button>
      </Form>
      <div className="pills">
        {FILTERS.map(([k, label]) => (
          <Link key={k} href={href(k)} aria-current={filter === k ? "page" : undefined}>{label}</Link>
        ))}
      </div>
      {searching && (
        <div className="found" role="status">
          <b>{totals.n} {totals.n === 1 ? "resultado" : "resultados"}</b>
          {totals.out > 0 && <span>saiu {fmt(totals.out)}</span>}
          {totals.inc > 0 && <span className="pos">entrou {fmt(totals.inc)}</span>}
          {catIds.length > 0 && <span className="chip">{cats.filter((c) => catIds.includes(c.id)).map((c) => c.name).join(" + ")}</span>}
          {(search.from || search.to) && <span className="chip">{search.from ? fullDay(search.from) : "início"} a {search.to ? fullDay(search.to) : "hoje"}</span>}
          {search.noTransfer && <span className="chip">sem transferências próprias</span>}
          <Link href={href(filter, false)}>Limpar</Link>
        </div>
      )}
      {(filter === "review" || grouped) && !searching && guesses > 0 && (
        <div className="card" style={{ marginBottom: 14 }}>
          <h3>{guesses} de {waiting} já têm palpite</h3>
          <p className="lbl" style={{ fontSize: 14, margin: "6px 0 12px" }}>Olhe por destinatário, corrija o que estiver errado e aceite o resto de uma vez. Dá para mudar depois, em Todas.</p>
          <div className="inline">
            <form action={confirmGuesses}><PendingButton className="btn lime" idle={guesses === 1 ? "Aceitar o palpite" : `Aceitar os ${guesses} palpites`} busy="Aceitando…" /></form>
            {!grouped && <Link className="btn" href={href("grupos", false)}>Ver por destinatário</Link>}
          </div>
        </div>
      )}
      {(filter === "review" || grouped) && txs.length > 0 && (
        <div className="inline" style={{ marginBottom: 12 }}>
          <form action={guessNow}><PendingButton className="btn ghost sm" idle="Refazer palpites" busy="Refazendo…" /></form>
        </div>
      )}

      {grouped ? (
        <>
          {!groups.length && <div className="card">{searching ? nothing : <p className="empty">Tudo revisado. Nada esperando categoria.</p>}</div>}
          <div className="groups">
            {groups.slice(0, limit).map((g) => {
              const items = g.ids.map((id) => byId.get(id)).filter(Boolean) as Tx[];
              const sample = items[0]?.description ?? g.who;
              // Caixinha/RDB é dinheiro seu mudando de lugar: dá para lembrar sem medo.
              const ownMove = /\b(RDB|CAIXINHA|CDB)\b|APLICA|RESGATE|DEPOSITO TRANSFERIDO/i.test(sample);
              const company = isCompany(sample) || ownMove;
              return (
                <div className="card group" key={`${g.who}|${g.dir}`}>
                  <div className="g-h">
                    <div className="g-n">
                      <b>{g.who}</b>
                      <small>{g.count} {g.count === 1 ? "lançamento" : "lançamentos"} · {g.dir > 0 ? "recebido" : "enviado"} · {g.first === g.last ? dayMonth(g.first) : `${dayMonth(g.first)} a ${dayMonth(g.last)}`}</small>
                    </div>
                    <span className={`amt ${g.total > 0 ? "pos" : ""}`}>{g.total > 0 ? "+" : ""}{fmt(g.total)}</span>
                  </div>
                  {g.count > 1 && (
                    <p className="g-amts">{g.amounts.slice(0, 12).map((a) => fmt(Math.abs(a)).replace(/,00$/, "")).join(" · ")}{g.amounts.length > 12 ? " …" : ""}</p>
                  )}
                  {!company && g.count > 1 && (
                    <p className="hint">Pix para uma pessoa pode ser coisas diferentes (aluguel, divisão de conta, presente). Se for o caso, abra e confirme um a um.</p>
                  )}
                  <form action={confirmGroup} className="inline txform">
                    <input type="hidden" name="ids" value={g.ids.join(",")} />
                    <input type="hidden" name="sinal" value={g.dir} />
                    <select name="categoria" required defaultValue={g.category_id ?? ""} aria-label={`Categoria para ${g.who}`} className="catsel">
                      <option value="">Escolher categoria</option>
                      <CatOptions cats={cats} dir={g.dir} />
                      <option value="nova">+ Nova categoria…</option>
                    </select>
                    <input name="categoria_nome" placeholder="Nome da nova categoria" aria-label="Nome da nova categoria" className="newcat" />
                    <label className="chk lem"><input type="checkbox" name="lembrar" defaultChecked={company} />lembrar</label>
                    <input name="padrao" defaultValue={suggestPattern(sample)} aria-label="Quando a descrição tiver" className="pat" />
                    <button className="btn pri sm go">{g.count === 1 ? "Confirmar" : `Confirmar os ${g.count}`}</button>
                  </form>
                  {g.count > 1 && (
                    <details className="g-items">
                      <summary>Ver e confirmar um a um</summary>
                      <div className="list">{items.map((t) => <TxRow key={t.id} t={t} cats={cats} tags={tags} />)}</div>
                    </details>
                  )}
                </div>
              );
            })}
          </div>
          {more(groups.length, groups.length)}
        </>
      ) : (
        <div className="card">
          {!txs.length && (searching ? nothing :
            <p className="empty">{filter === "review" ? "Tudo revisado. Nada esperando categoria." : <>Nenhuma transação ainda. <Link href="/importar">Importe um extrato</Link>.</>}</p>
          )}
          <div className="list">{txs.slice(0, limit).map((t) => <TxRow key={t.id} t={t} cats={cats} tags={tags} />)}</div>
          {more(totals.n, Math.min(totals.n, 500))}
        </div>
      )}
    </section>
  );
}
