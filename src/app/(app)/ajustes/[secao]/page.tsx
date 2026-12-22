import Link from "next/link";
import { notFound } from "next/navigation";
import { cookies, headers } from "next/headers";
import { Suspense } from "react";
import { logout, newPin } from "@/app/account-actions";
import { addAccount, addCategory, deleteRule, disconnectClaude, linkPluggyAccount, renameCategory, saveAiSettings, saveProfile, updateAccount, updateBudgets } from "@/app/actions";
import { ChangePasswordForm, LogoutAllForm, RecoveryForm } from "@/components/AccountForms";
import { ClaudeKeyForm } from "@/components/ClaudeForms";
import { Icon } from "@/components/Icons";
import { AiKeyForm, PluggyKeysForm } from "@/components/KeyForms";
import { AddItemForm, PendingButton, SyncButton, DisconnectBank, HistoryForm } from "@/components/PluggyForms";
import { AiSteps, ClaudeSteps, ItemSteps, KeySteps, SecretSteps } from "@/components/Steps";
import { VersionCard } from "@/components/UpdateNotice";
import { claudeStatus } from "@/lib/claude-key";
import { getAccounts, getCategories, getPluggy, getRules } from "@/lib/data";
import { getSession } from "@/lib/gate";
import { fmt } from "@/lib/money";
import { getProfile, PJ } from "@/lib/profile";
import { emailWaiting, recoveryEmail } from "@/lib/recovery";
import { aiConfigured, pluggyConfigured } from "@/lib/secrets";
import { aiBudget, autoGuessOn, getSetting } from "@/lib/settings";
import { keysExpiry, SettingsNav, SECTIONS, usd, type Section } from "../sections";

const KINDS = [
  ["corrente", "Conta corrente"],
  ["beneficio", "Cartão de benefícios"],
  ["credito", "Cartão de crédito"],
  ["reserva", "Reserva"],
  ["investimento", "Investimento"],
] as const;
const KindOptions = () => <>{KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</>;

const cents = (c: number | null) => (c == null ? "" : (c / 100).toFixed(2).replace(".", ","));


async function Perfil() {
  const profile = await getProfile();
  return (
      <div className="card">
        <form action={saveProfile} className="form">
          <label className="f">Nome<input name="nome" defaultValue={profile.name ?? ""} maxLength={40} autoComplete="given-name" /></label>
          <label className="f">Recebe como PJ?<select name="pj" defaultValue={profile.pj}>{PJ.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <div><button className="btn">Salvar</button></div>
        </form>
      </div>
  );
}

async function Seguranca() {
  const [kind, recovery, waiting] = await Promise.all([cookies().then(getSession).then((s) => s?.kind), recoveryEmail(), emailWaiting()]);
  return (
    <>
      <div className="card">
        <h3>{kind === "celular" ? "Este celular" : "Este computador"}</h3>
        <p className="lbl" style={{ fontSize: 14, margin: "6px 0 12px" }}>
          {kind === "celular" ? "Neste celular, o PIN é pedido toda vez que você abre ou volta para o app."
            : kind === "fixo" ? "Este computador continua conectado enquanto você usa o app. Depois de 90 dias parado, pede a senha."
            : "Este computador pede a senha de novo quando você fecha o navegador, ou em até 12 horas."}
        </p>
        <div className="inline">
          {kind === "celular" && <form action={newPin}><button className="btn">Trocar o PIN</button></form>}
          <form action={logout}><button className="btn ghost">{kind === "celular" ? "Sair deste celular" : "Sair deste computador"}</button></form>
        </div>
      </div>
      <div className="card sec">
        <h3>E-mail de recuperação</h3>
        <p className="lbl" style={{ fontSize: 14, margin: "6px 0 0" }}>{recovery ? <>Se você esquecer a senha, o código vai para <b>{recovery.email}</b>.</> : "Se você esquecer a senha, um código chega nesse e-mail. Ainda não há nenhum cadastrado."}</p>
        <details className="add" open={!recovery || !!waiting}><summary className="btn sm">{waiting ? "Digitar o código" : recovery ? "Trocar o e-mail" : "Cadastrar um e-mail"}</summary><RecoveryForm askPassword={!!recovery} waiting={waiting} /></details>
      </div>
      <div className="card sec">
        <h3>Senha do app</h3>
        <p className="lbl" style={{ fontSize: 14, margin: "6px 0 0" }}>É a senha que abre o Din Din em qualquer aparelho.</p>
        <details className="add"><summary className="btn sm">Trocar a senha do app</summary><ChangePasswordForm /></details>
        <details className="add"><summary className="btn sm">Sair de todos os aparelhos</summary><LogoutAllForm /></details>
      </div>
    </>
  );
}

async function Bancos() {
  const [accounts, pluggy, bank, since] = await Promise.all([getAccounts(), getPluggy(), pluggyConfigured(), getSetting("pluggy_desde")]);
  const { expires, expiring } = keysExpiry(since);
  const when = (s: string | null) => (s ? new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(s)) : "nunca");
  return (
      <div className="card">
        {pluggy.items.length > 0 && <SyncButton />}
        {!bank ? (
          <><KeySteps /><PluggyKeysForm /></>
        ) : (
          <>
            <p className="lbl" style={{ fontSize: 14, margin: "6px 0 8px" }}>Via Pluggy (Open Finance). A Pluggy lê o banco cerca de 1 vez a cada 24h; o app busca o que ela tem às 7h, às 19h e sempre que você abre (se passou 1 hora).</p>
            <div className="list">
              {pluggy.items.map((it) => (
                <div key={it.item_id}>
                  <div className="it">
                    <div className="what">{it.label}
                      <small>Pluggy leu o banco: {when(it.bank_updated_at)} · App buscou na Pluggy: {when(it.last_sync_at)}{it.consent_expires_at ? ` · autorização até ${when(it.consent_expires_at).slice(0, 10)}` : ""}</small>
                      {it.last_error && <small className="neg">{it.last_error}</small>}
                    </div>
                    <DisconnectBank item={it.item_id} label={it.label ?? "este banco"} />
                  </div>
                  {pluggy.accounts.filter((a) => a.item_id === it.item_id).map((a) => (
                    <form action={linkPluggyAccount} className="it" key={a.id} style={{ paddingLeft: 16 }}>
                      <input type="hidden" name="pluggy" value={a.id} />
                      <div className="what">{a.name} {a.account_id ? <span className="chip pos">ligada ✓</span> : a.ignored ? <span className="chip">ignorada</span> : <span className="chip neg">falta ligar</span>}
                        <small>{[a.type === "CREDIT" ? "cartão" : "conta", a.number, a.owner, fmt(a.balance_cents)].filter(Boolean).join(" · ")}</small></div>
                      <select name="destino" defaultValue={a.ignored ? "ignorar" : (a.account_id ?? "")} aria-label={`Ligar ${a.name} a`} style={{ width: "auto", minWidth: 170 }}>
                        <option value="" disabled>Ligar a…</option>
                        {accounts.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                        <option value="nova">+ Criar conta nova</option>
                        <option value="ignorar">Ignorar esta conta</option>
                      </select>
                      <PendingButton idle={a.account_id ? "Salvar" : "Ligar"} busy="Buscando transações…" />
                    </form>
                  ))}
                </div>
              ))}
            </div>
            <details className="add" open={!pluggy.items.length}>
              <summary className="btn lime sm">Conectar um banco</summary>
              <ItemSteps />
              <AddItemForm />
            </details>
            {expiring && <p className="msg err">As chaves da Pluggy vencem por volta de {new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: "America/Sao_Paulo" }).format(expires!)}. Gere um novo Client Secret na Pluggy e cole aqui.</p>}
            <details className="add" open={expiring}><summary className="btn sm">Trocar as chaves da Pluggy</summary><SecretSteps /><PluggyKeysForm /></details>
          </>
        )}
      </div>
  );
}

async function Contas() {
  const [accounts, pluggy] = await Promise.all([getAccounts(), getPluggy()]);
  const linked = new Set(pluggy.accounts.filter((p) => !p.ignored).map((p) => p.account_id));
  return (
    <div className="card">
      <div className="list">
        {!accounts.length && <p className="empty">Nenhuma conta ainda.</p>}
        {accounts.map((a) => (
          <div className="it" key={a.id}>
            <div className="what" style={{ flexBasis: 90 }}>{a.name}<small>{KINDS.find(([v]) => v === a.kind)?.[1]}</small></div>
            <span className="amt">{fmt(a.balance_cents)}</span>
            <details className="edit">
              <summary className="btn ghost sm" aria-label={`Editar ${a.name}`}>Editar</summary>
              <form action={updateAccount} className="form" key={`${a.name}|${a.kind}|${a.opening_cents}`}>
                <input type="hidden" name="id" value={a.id} />
                <label className="f">Nome<input name="nome" required defaultValue={a.name} /></label>
                <label className="f">Tipo<select name="tipo" defaultValue={a.kind}><KindOptions /></select></label>
                <label className="f">Saldo inicial<input name="inicial" inputMode="decimal" defaultValue={cents(a.opening_cents)} /></label>
                <div><button className="btn">Salvar</button></div>
                <p className="hint wide">Saldo inicial é quanto havia antes da primeira transação importada. Ajuste até o saldo bater com o do banco.</p>
              </form>
            </details>
            {linked.has(a.id) && (
              <details className="edit">
                <summary className="btn ghost sm" aria-label={`Puxar histórico de ${a.name}`}>Puxar histórico</summary>
                <HistoryForm account={a.id} />
              </details>
            )}
          </div>
        ))}
      </div>
      <details className="add">
        <summary className="btn lime sm"><Icon n="plus" size={18} />Nova conta</summary>
        <form action={addAccount} className="form">
          <label className="f">Nome<input name="nome" required placeholder="Caixinha reserva" /></label>
          <label className="f">Titular<select name="titular"><option>PF</option><option>PJ</option></select></label>
          <label className="f">Tipo<select name="tipo"><KindOptions /></select></label>
          <label className="f">Saldo atual<input name="inicial" inputMode="decimal" /></label>
          <div><button className="btn pri">Adicionar</button></div>
        </form>
      </details>
      <p className="hint" style={{ marginTop: 14 }}>Só conta corrente entra no “Saldo nas contas” e na previsão do mês. As outras contam no patrimônio.</p>
    </div>
  );
}

async function Orcamento() {
  const cats = (await getCategories()).filter((c) => c.kind === "out");
  return (
    <div className="card">
      <p className="lbl" style={{ fontSize: 14, marginBottom: 8 }}>Limite por mês para o gasto variável, como mercado e lazer. Contas fixas não entram aqui. Deixe vazio onde não quiser limite.</p>
      <form action={updateBudgets}>
        <div className="list">
          {cats.map((c) => (
            <label className="it budget" key={c.id}>
              <span className="what">{c.name}</span>
              <input name={`orcamento_${c.id}`} inputMode="decimal" defaultValue={cents(c.budget_cents)} placeholder="sem limite" aria-label={`Limite mensal de ${c.name}`} />
            </label>
          ))}
        </div>
        <div className="save"><PendingButton idle="Salvar limites" busy="Salvando…" /></div>
      </form>
    </div>
  );
}

async function Categorias() {
  const cats = await getCategories();
  return (
    <>
      <details className="add top">
        <summary className="btn lime sm"><Icon n="plus" size={18} />Nova categoria</summary>
        <form action={addCategory} className="form card">
          <label className="f">Nome<input name="nome" required /></label>
          <label className="f">Tipo<select name="tipo"><option value="out">Saída</option><option value="in">Entrada</option></select></label>
          <div><button className="btn pri">Criar</button></div>
        </form>
      </details>
      {(["out", "in", "transfer"] as const).map((k) => {
        const list = cats.filter((c) => c.kind === k);
        return (
          <details key={k} className="card fold" open={k === "out"}>
            <summary><h3>{k === "out" ? "Saídas" : k === "in" ? "Entradas" : "Entre contas"}</h3><span className="n">{list.length}</span></summary>
            <div className="list">
              {list.map((c) => (
                <div className="it" key={`${c.id}|${c.name}`}>
                  <div className="what">{c.name}</div>
                  <details className="edit">
                    <summary className="btn ghost sm" aria-label={`Renomear ${c.name}`}>Renomear</summary>
                    <form action={renameCategory} className="inline">
                      <input type="hidden" name="id" value={c.id} />
                      <input name="nome" required defaultValue={c.name} aria-label={`Nome da categoria ${c.name}`} style={{ flex: "1 1 160px", minWidth: 0, width: "auto" }} />
                      <button className="btn sm">Salvar</button>
                    </form>
                  </details>
                </div>
              ))}
            </div>
          </details>
        );
      })}
      <p className="hint">Ao renomear, os lançamentos e as regras continuam na mesma categoria.</p>
    </>
  );
}

async function Regras() {
  const rules = await getRules();
  const byCat = Map.groupBy(rules, (r) => r.category);
  return (
    <>
      <p className="lbl" style={{ fontSize: 14, marginBottom: 14 }}>Quando a descrição do banco contém o texto, a categoria é aplicada sozinha.</p>
      {!rules.length && <div className="card"><p className="empty">Nenhuma ainda. Elas nascem quando você confirma transações com “lembrar”.</p></div>}
      {[...byCat].sort(([a], [b]) => String(a).localeCompare(String(b), "pt-BR")).map(([cat, list]) => (
        <details key={cat} className="card fold">
          <summary><h3>{cat}</h3><span className="n">{list.length}</span></summary>
          <div className="list">
            {list.map((r) => (
              <div className="it" key={r.id}>
                <div className="what">“{r.pattern}”</div>
                <form action={deleteRule}><input type="hidden" name="id" value={r.id} /><button className="btn ghost sm" aria-label={`Apagar regra ${r.pattern}`}><Icon n="trash" size={16} /></button></form>
              </div>
            ))}
          </div>
        </details>
      ))}
    </>
  );
}

async function Ia() {
  const [budget, autoGuess, ai] = await Promise.all([aiBudget(), autoGuessOn(), aiConfigured()]);
  return (
      <div className="card">
        <p className="lbl" style={{ fontSize: 14, margin: "0 0 12px" }}>
          {ai ? `Este mês: cerca de US$ ${usd(budget.spentUsd)} de US$ ${usd(budget.limitUsd)}.` : "Falta a chave da IA, criada no Console da Claude."} O consultor só gasta quando você manda uma mensagem.
        </p>
        <form action={saveAiSettings} className="form">
          <label className="f">Limite por mês, em dólares<input name="limite" inputMode="decimal" defaultValue={usd(budget.limitUsd)} required /></label>
          <label className="chk"><input type="checkbox" name="categorias" defaultChecked={autoGuess} />Usar IA para categorizar lojas novas (gasta sem você pedir)</label>
          <div><button className="btn">Salvar</button></div>
        </form>
        <details className="add" open={!ai}><summary className="btn sm">{ai ? "Trocar a chave" : "Colar a chave"}</summary><AiSteps /><AiKeyForm /></details>
      </div>
  );
}

async function Claude() {
  const [status, h] = await Promise.all([claudeStatus(), headers()]);
  const site = process.env.VERCEL_PROJECT_PRODUCTION_URL || h.get("host");
  return (
    <>
      <div className="card">
        <p className="lbl" style={{ fontSize: 14, margin: 0 }}>Conecte o Claude que você já usa e peça, por exemplo: “organize meus lançamentos”. Funciona com a sua assinatura do Claude, sem pagar por uso.</p>
        <p className="lbl" style={{ fontSize: 14, margin: "10px 0 0" }}><b>O que ele pode fazer:</b> ver suas contas e lançamentos, inclusive os nomes nos Pix, mudar categorias e criar regras. Ele não apaga lançamentos, não muda valores e não move dinheiro. O que ele ler passa pela Anthropic, como qualquer conversa sua.</p>
      </div>
      <div className="card sec">
        <h3>{status === "em uso" ? "Conectado" : "Como conectar"}</h3>
        <div style={{ marginTop: 12 }}><ClaudeKeyForm url={`https://${site}/api/claude`} exists={status !== "nada"} /></div>
        <details className="ajuda" open={status !== "em uso"}><summary>Passo a passo no Claude</summary><div><ClaudeSteps /></div></details>
        {status !== "nada" && <form action={disconnectClaude} style={{ marginTop: 12 }}><PendingButton className="btn ghost sm neg" idle="Desconectar o Claude" busy="Desconectando…" /></form>}
      </div>
    </>
  );
}

const BODY: Record<Section, () => React.ReactNode> = {
  perfil: () => <Perfil />,
  seguranca: () => <Seguranca />,
  bancos: () => <Bancos />,
  contas: () => <Contas />,
  orcamento: () => <Orcamento />,
  categorias: () => <Categorias />,
  regras: () => <Regras />,
  ia: () => <Ia />,
  claude: () => <Claude />,
  versao: () => <Suspense fallback={<p className="lbl">Procurando versão nova…</p>}><VersionCard /></Suspense>,
};

// Buscar um ano de extrato ou refazer todos os palpites pode demorar.
export const maxDuration = 300;

export default async function Secao({ params }: { params: Promise<{ secao: string }> }) {
  const { secao } = await params;
  const s = SECTIONS.find((x) => x.id === secao);
  if (!s) notFound();
  return (
    <section className="settings">
      <aside><SettingsNav current={s.id} /></aside>
      <div className="body">
        <Link href="/ajustes" className="back"><Icon n="back" size={18} />Ajustes</Link>
        <h1>{s.label}</h1>
        {BODY[s.id]()}
      </div>
    </section>
  );
}
