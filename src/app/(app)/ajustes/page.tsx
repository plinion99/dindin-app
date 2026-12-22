import { Icon } from "@/components/Icons";
import { getAccounts, getCategories, getPluggy, getRules } from "@/lib/data";
import { cookies } from "next/headers";
import { Suspense } from "react";
import { logout, newPin } from "@/app/account-actions";
import { ChangePasswordForm, EmailSteps, LogoutAllForm, RecoveryForm } from "@/components/AccountForms";
import { getSession } from "@/lib/gate";
import { recoveryEmail } from "@/lib/recovery";
import { AiKeyForm, PluggyKeysForm } from "@/components/KeyForms";
import { ItemSteps, KeySteps } from "@/components/PluggySteps";
import { VersionCard } from "@/components/UpdateNotice";
import { getProfile, PJ } from "@/lib/profile";
import { aiConfigured, pluggyConfigured } from "@/lib/secrets";
import { AddItemForm, PendingButton, SyncButton } from "@/components/PluggyForms";
import { aiBudget, autoGuessOn, getSetting } from "@/lib/settings";
import { fmt } from "@/lib/money";
import { addAccount, addCategory, deleteRule, renameCategory, linkPluggyAccount, removePluggyItem, saveAiSettings, saveProfile, updateAccount, updateBudget } from "@/app/actions";

const KINDS = [
  ["corrente", "Conta corrente"],
  ["beneficio", "Cartão de benefícios"],
  ["credito", "Cartão de crédito"],
  ["reserva", "Reserva"],
  ["investimento", "Investimento"],
] as const;
const KindOptions = () => <>{KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</>;

const daysUntil = (d: Date) => (d.getTime() - Date.now()) / 864e5;
const cents = (c: number | null) => (c == null ? "" : (c / 100).toFixed(2).replace(".", ","));

export default async function Ajustes() {
  const [accounts, cats, rules, pluggy] = await Promise.all([getAccounts(), getCategories(), getRules(), getPluggy()]);
  const [budget, autoGuess, profile, ai, bank, since] = await Promise.all([
    aiBudget(), autoGuessOn(), getProfile(), aiConfigured(), pluggyConfigured(), getSetting("pluggy_desde"),
  ]);
  const [kind, recovery] = await Promise.all([cookies().then(getSession).then((s) => s?.kind), recoveryEmail()]);
  // O Client Secret da Pluggy vale 180 dias: avisa duas semanas antes.
  const expires = since ? new Date(Date.parse(`${since}T12:00:00Z`) + 180 * 864e5) : null;
  const expiring = !!expires && daysUntil(expires) <= 14;
  const usd = (n: number) => n.toFixed(2).replace(".", ",");
  const when = (s: string | null) => (s ? new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(s)) : "nunca");
  return (
    <section>
      <h1>Ajustes</h1>
      <p className="sub">Contas, orçamento do dia a dia, categorias e as regras que o Din Din aprendeu.</p>
      <div className="card" style={{ marginBottom: 14 }}>
        <h3>Você</h3>
        <form action={saveProfile} className="form" style={{ marginTop: 10 }}>
          <label className="f">Nome<input name="nome" defaultValue={profile.name ?? ""} maxLength={40} autoComplete="given-name" /></label>
          <label className="f">Recebe como PJ?<select name="pj" defaultValue={profile.pj}>{PJ.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          <div><button className="btn">Salvar</button></div>
        </form>
      </div>
      <div className="card" style={{ marginBottom: 14 }}>
        <h3>Inteligência artificial</h3>
        <p className="lbl" style={{ fontSize: 14, margin: "6px 0 12px" }}>
          {ai ? `Este mês: cerca de US$ ${usd(budget.spentUsd)} de US$ ${usd(budget.limitUsd)}.` : "Falta a chave da IA, criada no Console da Claude."} O consultor só gasta quando você manda uma mensagem.
        </p>
        <form action={saveAiSettings} className="form">
          <label className="f">Limite por mês, em dólares<input name="limite" inputMode="decimal" defaultValue={usd(budget.limitUsd)} required /></label>
          <label className="chk"><input type="checkbox" name="categorias" defaultChecked={autoGuess} />Usar IA para categorizar lojas novas (gasta sem você pedir)</label>
          <div><button className="btn">Salvar</button></div>
        </form>
        <details className="add" open={!ai}><summary className="btn sm">{ai ? "Trocar a chave" : "Colar a chave"}</summary><AiKeyForm /></details>
      </div>
      <div className="card" style={{ marginBottom: 14 }}>
        <div className="ttl"><h3>Bancos conectados</h3>{pluggy.items.length > 0 && <SyncButton />}</div>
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
                    <form action={removePluggyItem}><input type="hidden" name="item" value={it.item_id} />
                      <button className="btn ghost sm" aria-label={`Desconectar ${it.label}`}>Desconectar</button></form>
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
            <details className="add" open={expiring}><summary className="btn sm">Trocar as chaves da Pluggy</summary><PluggyKeysForm /></details>
          </>
        )}
      </div>
      <div className="grid g2">
        <div className="card">
          <h3>Contas</h3>
          <p className="lbl" style={{ fontSize: 14, margin: "6px 0 8px" }}>Saldo inicial é quanto havia antes da primeira transação importada. Ajuste até o saldo bater com o do banco. Só conta corrente entra no “Saldo nas contas” e na previsão do mês; benefícios, cartão, reserva e investimento contam no patrimônio.</p>
          <div className="list">
            {accounts.map((a) => (
              <form action={updateAccount} className="it" key={a.id}>
                <input type="hidden" name="id" value={a.id} />
                <label className="f" style={{ flex: "1 1 140px" }}>Nome<input name="nome" defaultValue={a.name} /></label>
                <label className="f" style={{ flex: "1 1 150px" }}>Tipo<select name="tipo" defaultValue={a.kind}><KindOptions /></select></label>
                <label className="f" style={{ flex: "1 1 120px" }}>Saldo inicial<input name="inicial" inputMode="decimal" defaultValue={cents(a.opening_cents)} /></label>
                <span className="amt">{fmt(a.balance_cents)}<small>saldo atual</small></span>
                <button className="btn sm">Salvar</button>
              </form>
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
        </div>
        <div className="card">
          <h3>Regras aprendidas</h3>
          <p className="lbl" style={{ fontSize: 14, margin: "6px 0 8px" }}>Quando a descrição do banco contém o texto, a categoria é aplicada sozinha.</p>
          <div className="list">
            {!rules.length && <p className="empty">Nenhuma ainda. Elas nascem quando você confirma transações com “lembrar”.</p>}
            {rules.map((r) => (
              <div className="it" key={r.id}>
                <div className="what">“{r.pattern}”<small>vira {r.category}</small></div>
                <form action={deleteRule}><input type="hidden" name="id" value={r.id} /><button className="btn ghost sm" aria-label={`Apagar regra ${r.pattern}`}><Icon n="trash" size={16} /></button></form>
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="card sec">
        <h3>Orçamento do dia a dia</h3>
        <p className="lbl" style={{ fontSize: 14, margin: "6px 0 8px" }}>
          Um limite que você se dá para o gasto variável: mercado, delivery, lazer… Contas fixas (aluguel, assinaturas, DAS) ficam fora:
          são compromissos, já estão em A pagar e receber e não contam aqui, mesmo na mesma categoria. Deixe vazio onde não quiser limite.
        </p>
        <div className="list">
          {cats.filter((c) => c.kind === "out").map((c) => (
            <form action={updateBudget} className="it" key={c.id}>
              <input type="hidden" name="id" value={c.id} />
              <div className="what">{c.name}</div>
              <input name="orcamento" inputMode="decimal" defaultValue={cents(c.budget_cents)} placeholder="sem limite" aria-label={`Limite mensal de ${c.name}`} style={{ width: 140 }} />
              <button className="btn sm">Salvar</button>
            </form>
          ))}
        </div>
      </div>
      <div className="card sec">
        <h3>Categorias</h3>
        <p className="lbl" style={{ fontSize: 14, margin: "6px 0 8px" }}>Mude o nome à vontade: os lançamentos, regras e palpites continuam ligados à mesma categoria.</p>
        {(["out", "in", "transfer"] as const).map((k) => (
          <div key={k} className="catnames">
            <p className="lbl">{k === "out" ? "Saídas" : k === "in" ? "Entradas" : "Entre contas"}</p>
            <div className="list">
              {cats.filter((c) => c.kind === k).map((c) => (
                <form action={renameCategory} className="it" key={c.id}>
                  <input type="hidden" name="id" value={c.id} />
                  <input name="nome" required defaultValue={c.name} aria-label={`Nome da categoria ${c.name}`} style={{ flex: "1 1 160px", minWidth: 0 }} />
                  <button className="btn sm">Salvar</button>
                </form>
              ))}
            </div>
          </div>
        ))}
        <form action={addCategory} className="form" style={{ marginTop: 6 }}>
          <label className="f">Nova categoria<input name="nome" required /></label>
          <label className="f">Tipo<select name="tipo"><option value="out">Saída</option><option value="in">Entrada</option></select></label>
          <div><button className="btn pri">Criar</button></div>
        </form>
      </div>
      <div className="card sec" id="seguranca">
        <h3>Segurança</h3>
        <p className="lbl" style={{ fontSize: 14, margin: "6px 0 12px" }}>
          {kind === "celular" ? "Neste celular, o PIN é pedido toda vez que você abre ou volta para o app."
            : kind === "fixo" ? "Este computador continua conectado enquanto você usa o app. Depois de 90 dias parado, pede a senha."
            : "Este computador pede a senha de novo quando você fecha o navegador, ou em até 12 horas."}
        </p>
        <div className="inline">
          {kind === "celular" && <form action={newPin}><button className="btn">Trocar o PIN</button></form>}
          <form action={logout}><button className="btn ghost">{kind === "celular" ? "Sair deste celular" : "Sair deste computador"}</button></form>
        </div>
        <h3 style={{ marginTop: 22 }}>E-mail de recuperação</h3>
        <p className="lbl" style={{ fontSize: 14, margin: "6px 0 0" }}>{recovery ? <>Se você esquecer a senha, o código vai para <b>{recovery.email}</b>.</> : "Se você esquecer a senha, um código chega nesse e-mail. Ainda não há nenhum cadastrado."}</p>
        <details className="add" open={!recovery}><summary className="btn sm">{recovery ? "Trocar o e-mail" : "Cadastrar um e-mail"}</summary><EmailSteps /><RecoveryForm askPassword={!!recovery} /></details>
        <details className="add"><summary className="btn sm">Trocar a senha do app</summary><ChangePasswordForm /></details>
        <details className="add"><summary className="btn sm">Sair de todos os aparelhos</summary><LogoutAllForm /></details>
      </div>
      <Suspense fallback={null}><VersionCard /></Suspense>
    </section>
  );
}
