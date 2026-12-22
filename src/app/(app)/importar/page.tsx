import { ImportForm } from "@/components/ImportForm";
import { getAccounts, getCategories, getTags } from "@/lib/data";
import { today } from "@/lib/money";
import { addTransaction } from "@/app/actions";

export default async function Importar() {
  const [accounts, cats, tags] = await Promise.all([getAccounts(), getCategories(), getTags()]);
  return (
    <section>
      <h1>Lançar e importar</h1>
      <p className="sub">Para meses antes da conexão com o banco, ou contas sem conexão. O que já está no app (mesmo dia e valor) é pulado, e o saldo de hoje não muda.</p>
      <div className="grid g2">
        <div className="card">
          <h3>Importar extrato</h3>
          <p className="lbl" style={{ margin: "6px 0 14px", fontSize: 14 }}>No app do banco, procure Extrato › Exportar, em OFX ou CSV. No Nubank: Conta › ícone de extrato › Exportar extrato.</p>
          <ImportForm accounts={accounts} />
        </div>
        <div className="card">
          <h3>Lançamento manual</h3>
          <form action={addTransaction} className="form" style={{ marginTop: 14 }}>
            <label className="f">Tipo<select name="tipo" defaultValue="saida"><option value="saida">Saída</option><option value="entrada">Entrada</option></select></label>
            <label className="f">Valor<input name="valor" inputMode="decimal" required placeholder="87,40" /></label>
            <label className="f">Data<input type="date" name="data" defaultValue={today()} required /></label>
            <label className="f">Conta<select name="conta" defaultValue={accounts[0]?.id}>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
            <label className="f wide">Descrição<input name="descricao" required placeholder="Mercado, iFood, Pix para…" /></label>
            <label className="f">Categoria
              <select name="categoria"><option value="">Revisar depois</option>
                {(["out", "in", "transfer"] as const).map((k) => (
                  <optgroup key={k} label={k === "out" ? "Saídas" : k === "in" ? "Entradas" : "Entre contas"}>
                    {cats.filter((c) => c.kind === k).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </optgroup>
                ))}
              </select>
            </label>
            <label className="f">Tag<select name="tag"><option value="">Sem tag</option>{tags.map((t) => <option key={t.id} value={t.id}>#{t.name}</option>)}</select></label>
            <div><button className="btn pri">Lançar</button></div>
          </form>
        </div>
      </div>
    </section>
  );
}
