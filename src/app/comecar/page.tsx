import Link from "next/link";
import { redirect } from "next/navigation";
import { addAccount, finishOnboarding, startCategories, startProfile } from "@/app/actions";
import { AiKeyForm, BringAccountsForm, PluggyKeysForm } from "@/components/KeyForms";
import { Wordmark } from "@/components/Logo";
import { PinGuard } from "@/components/PinGuard";
import { RecoveryForm } from "@/components/AccountForms";
import { emailWaiting, recoveryEmail } from "@/lib/recovery";
import { AddItemForm } from "@/components/PluggyForms";
import { ItemSteps, KeySteps } from "@/components/PluggySteps";
import { getAccounts, getPluggy } from "@/lib/data";
import { fmt } from "@/lib/money";
import { chosenCategories, getProfile, needsOnboarding, OUT_CATEGORIES, PJ } from "@/lib/profile";
import { aiConfigured, pluggyConfigured } from "@/lib/secrets";
import { getSetting } from "@/lib/settings";

export const metadata = { title: "Primeiros passos · Din Din" };
const LAST = 7;

const Next = ({ to, label = "Continuar", quiet }: { to: number; label?: string; quiet?: boolean }) => (
  <Link className={`btn ${quiet ? "ghost" : "lime"}`} href={`/comecar?p=${to}`}>{label}</Link>
);

export default async function Comecar({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  if (!(await needsOnboarding())) redirect("/");
  const asked = Number((await searchParams).p);
  // Os outros passos dependem do primeiro.
  const started = !!(await getSetting("onboarding"));
  const p = started && Number.isInteger(asked) && asked >= 1 && asked <= LAST ? asked : started && (await emailWaiting()) ? 6 : 1;
  return (
    <><PinGuard /><main className="start">
      <div className="ttl"><Wordmark width={120} /><span className="lbl">Passo {p} de {LAST}</span></div>
      <div className="prog" role="progressbar" aria-label="Progresso" aria-valuemin={1} aria-valuemax={LAST} aria-valuenow={p}><i style={{ width: `${(p / LAST) * 100}%` }} /></div>
      {p === 1 ? <You /> : p === 2 ? <Categories /> : p === 3 ? <Bank /> : p === 4 ? <Accounts /> : p === 5 ? <Ai /> : p === 6 ? <Recovery /> : <Ready />}
      {p > 1 && <p className="back"><Link href={`/comecar?p=${p - 1}`}>Voltar</Link></p>}
    </main></>
  );
}

async function You() {
  const { name, pj } = await getProfile();
  return (
    <section>
      <h1>Vamos começar</h1>
      <p className="sub">Este Din Din é só seu. Os dados ficam no seu banco de dados, e ninguém mais entra sem a sua senha.</p>
      <form action={startProfile} className="card stack">
        <label className="f">Seu nome<input name="nome" defaultValue={name ?? ""} required maxLength={40} autoComplete="given-name" /></label>
        <label className="f">Você recebe por uma empresa sua (PJ)?
          <select name="pj" defaultValue={pj}>{PJ.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        </label>
        <div><button className="btn lime">Continuar</button></div>
      </form>
    </section>
  );
}

async function Categories() {
  const [chosen, { pj }] = await Promise.all([chosenCategories(), getProfile()]);
  return (
    <section>
      <h1>Seus gastos</h1>
      <p className="sub">Desmarque o que não faz sentido para você. Dá para criar e renomear categorias depois, em Ajustes.</p>
      <form action={startCategories} className="card">
        <div className="list">
          {OUT_CATEGORIES.map((c) => (
            <label className="it pick" key={c.key}>
              <input type="checkbox" name="cat" value={c.key} defaultChecked={chosen.has(c.key)} />
              <span className="what">{c.key === "Impostos e PJ" && pj === "nao" ? "Impostos e taxas" : c.key}<small>{c.hint}</small></span>
            </label>
          ))}
        </div>
        <button className="btn lime" style={{ marginTop: 12 }}>Continuar</button>
      </form>
    </section>
  );
}

async function Bank() {
  const [ready, { items, accounts }] = await Promise.all([pluggyConfigured(), getPluggy()]);
  const waiting = accounts.filter((a) => !a.account_id && !a.ignored);
  const linked = accounts.filter((a) => a.account_id);
  const label = (id: string) => items.find((i) => i.item_id === id)?.label ?? "Banco";
  return (
    <section>
      <h1>Seu banco</h1>
      <p className="sub">A Pluggy lê suas contas pelo Open Finance. É grátis para ver os seus próprios dados, e ela só lê: não movimenta dinheiro.</p>
      {!ready ? (
        <div className="card">
          <h3>1. Criar seu acesso na Pluggy</h3>
          <KeySteps />
          <PluggyKeysForm />
        </div>
      ) : waiting.length > 0 ? (
        <div className="card">
          <h3>Contas encontradas</h3>
          <p className="lbl" style={{ margin: "6px 0 8px" }}>Desmarque as que você não quer acompanhar.</p>
          <BringAccountsForm accounts={waiting.map((a) => ({
            id: a.id, name: a.name ?? "Conta", balance: a.balance_cents ?? 0,
            detail: [label(a.item_id), a.type === "CREDIT" ? "cartão" : "conta", a.number].filter(Boolean).join(" · "),
          }))} />
        </div>
      ) : (
        <>
          {linked.length > 0 && (
            <div className="card" style={{ marginBottom: 14 }}>
              <h3>Conectado</h3>
              <div className="list">{linked.map((a) => <div className="it" key={a.id}><span className="what">{label(a.item_id)}<small>{a.name}</small></span><span className="amt">{fmt(a.balance_cents ?? 0)}</span></div>)}</div>
            </div>
          )}
          <details className="card" open={!linked.length}>
            <summary><h3>{linked.length ? "Conectar outro banco" : "2. Conectar o banco"}</h3></summary>
            <ItemSteps />
            <AddItemForm />
          </details>
        </>
      )}
      <div className="inline go">
        {linked.length > 0 && !waiting.length ? <Next to={4} /> : <Next to={4} label="Pular por agora" quiet />}
      </div>
      {!linked.length && <p className="lbl hint">Sem a conexão, dá para importar o extrato do banco ou lançar os gastos à mão. Você pode conectar depois, em Ajustes.</p>}
    </section>
  );
}

async function Accounts() {
  const [accounts, { pj }] = await Promise.all([getAccounts(), getProfile()]);
  return (
    <section>
      <h1>Suas contas</h1>
      <p className="sub">{accounts.length ? "Confira os saldos. Falta alguma conta? Adicione aqui." : "Adicione pelo menos uma conta, com o saldo de hoje."}</p>
      {accounts.length > 0 && (
        <div className="card list" style={{ marginBottom: 14 }}>
          {accounts.map((a) => <div className="it" key={a.id}><span className="what">{a.name}</span><span className="amt">{fmt(a.balance_cents)}</span></div>)}
        </div>
      )}
      <details className="card" open={!accounts.length}>
        <summary><h3>Adicionar conta</h3></summary>
        <form action={addAccount} className="form" style={{ marginTop: 12 }}>
          <label className="f">Nome<input name="nome" required placeholder="Nubank, Itaú, dinheiro…" /></label>
          <label className="f">Tipo
            <select name="tipo"><option value="corrente">Conta corrente</option><option value="credito">Cartão de crédito</option><option value="reserva">Reserva</option><option value="investimento">Investimento</option><option value="beneficio">Cartão de benefícios</option></select>
          </label>
          {pj !== "nao" && <label className="f">Titular<select name="titular"><option>PF</option><option>PJ</option></select></label>}
          <label className="f">Saldo de hoje<input name="inicial" inputMode="decimal" placeholder="0,00" /></label>
          <div><button className="btn pri">Adicionar</button></div>
        </form>
      </details>
      <div className="inline go">{accounts.length > 0 && <Next to={5} />}</div>
    </section>
  );
}

async function Ai() {
  const ready = await aiConfigured();
  return (
    <section>
      <h1>Consultor com IA</h1>
      <p className="sub">Opcional. Ele responde perguntas usando os seus números, como “dá para quitar essa dívida em março?”. O resto do app funciona sem ele.</p>
      <div className="card">
        {ready ? <p className="pos">A chave está guardada. O consultor está pronto.</p> : (
          <>
            <ol className="steps">
              <li>Crie uma conta no <a href="https://platform.claude.com" target="_blank" rel="noreferrer">Console da Claude</a> e coloque créditos. É pago por uso e separado da assinatura do Claude.</li>
              <li>Em API Keys, crie uma chave e cole aqui.</li>
            </ol>
            <AiKeyForm />
            <p className="lbl hint">O app só gasta quando você manda mensagem, e para em US$ 5 por mês. Você muda esse limite em Ajustes. Ao usar o consultor, os números da pergunta vão para a Anthropic.</p>
          </>
        )}
      </div>
      <div className="inline go">{ready ? <Next to={6} /> : <Next to={6} label="Pular por agora" quiet />}</div>
    </section>
  );
}

async function Recovery() {
  const [recovery, waiting] = await Promise.all([recoveryEmail(), emailWaiting()]);
  return (
    <section>
      <h1>Se você esquecer a senha</h1>
      <p className="sub">Com um e-mail de recuperação, o Din Din manda um código para você criar outra senha. É grátis.</p>
      <div className="card">
        {recovery ? <p className="pos">Tudo certo. O código vai para {recovery.email}.</p> : <RecoveryForm waiting={waiting} />}
      </div>
      <div className="inline go">{recovery ? <Next to={7} /> : <Next to={7} label="Pular por agora" quiet />}</div>
      {!recovery && <p className="lbl hint">Sem o e-mail, dá para trocar a senha pela Vercel. Você pode cadastrar depois, em Ajustes.</p>}
    </section>
  );
}

async function Ready() {
  const { name } = await getProfile();
  return (
    <section>
      <h1>Tudo pronto{name ? `, ${name}` : ""}</h1>
      <p className="sub">Falta só deixar o Din Din à mão no celular.</p>
      <div className="grid g2">
        <div className="card"><h3>iPhone</h3><ol className="steps"><li>Abra este endereço no Safari.</li><li>Toque em Compartilhar.</li><li>Escolha Adicionar à Tela de Início.</li></ol></div>
        <div className="card"><h3>Android</h3><ol className="steps"><li>Abra este endereço no Chrome.</li><li>Toque no menu de três pontos.</li><li>Escolha Adicionar à tela inicial.</li></ol></div>
      </div>
      <form action={finishOnboarding} className="go"><button className="btn lime">Abrir o Din Din</button></form>
    </section>
  );
}
