import Link from "next/link";
import { AdvisorChat } from "@/components/AdvisorChat";
import { Icon } from "@/components/Icons";
import { listConversations, transcript } from "@/lib/advisor";
import { dayMonth } from "@/lib/money";
import { aiConfigured } from "@/lib/secrets";
import { aiBudget, getSetting } from "@/lib/settings";
import { deleteConversation, savePlan } from "@/app/actions";

export default async function Consultor({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const { c } = await searchParams;
  const [list, plan, budget, ready] = await Promise.all([listConversations(), getSetting("plano"), aiBudget(), aiConfigured()]);
  const id = /^\d{1,9}$/.test(c ?? "") && list.some((x) => x.id === Number(c)) ? Number(c) : null;
  const items = id ? await transcript(id) : [];
  const usd = (n: number) => n.toFixed(2).replace(".", ",");
  return (
    <section>
      <div className="ttl" style={{ alignItems: "end" }}>
        <h1>Consultor</h1>
        {/* Link comum: começa do zero mesmo se a conversa atual nasceu nesta tela. */}
        {list.length > 0 && <a className="btn sm" href="/consultor"><Icon n="plus" size={18} />Nova conversa</a>}
      </div>
      <p className="sub">Conte o que mudou e compare caminhos com os seus números. Ele prepara os lançamentos, e nada é salvo sem você confirmar.</p>

      {(plan || list.length > 0) && (
        <div className="adv-top">
          {plan && (
            <details className="card">
              <summary>Plano combinado</summary>
              <form action={savePlan} key={plan}>
                <textarea name="plano" defaultValue={plan} rows={8} maxLength={1500} aria-label="Plano combinado" />
                <button className="btn sm">Salvar mudanças</button>
              </form>
            </details>
          )}
          {list.length > 0 && (
            <details className="card">
              <summary>Conversas anteriores</summary>
              <div className="list">
                {list.map((x) => (
                  <div className="it" key={x.id}>
                    <Link className="what" href={`/consultor?c=${x.id}`} aria-current={x.id === id ? "page" : undefined}>{x.title}<small>{dayMonth(x.d)}</small></Link>
                    <form action={deleteConversation}><input type="hidden" name="id" value={x.id} />
                      <button className="btn ghost sm" aria-label={`Apagar a conversa ${x.title}`}><Icon n="trash" size={16} /></button></form>
                  </div>
                ))}
              </div>
            </details>
          )}
        </div>
      )}

      {ready ? <AdvisorChat key={c ?? "nova"} conversation={id} initial={items} /> : (
        <div className="card"><h3>Falta ligar a IA</h3><p className="lbl">O consultor usa uma chave sua, paga por uso. Cole a chave em <Link href="/ajustes/ia">Ajustes</Link>.</p></div>
      )}
      <p className="hint adv-cost">IA neste mês: cerca de US$ {usd(budget.spentUsd)} de US$ {usd(budget.limitUsd)}. Só conta quando você manda mensagem. É uma ferramenta de apoio e pode errar: confira antes de decidir.</p>
    </section>
  );
}
