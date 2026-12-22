"use client";
import { useRef, useState } from "react";
import { addBill, deleteBill, skipDue, updateBill } from "@/app/actions";
import { Icon } from "./Icons";

type Cat = { id: number; name: string; kind: string };
type Dir = "pay" | "receive";

function Seg<T extends string>({ name, value, onChange, options }: { name: string; value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return (
    <div className="seg" role="radiogroup">
      {options.map(([v, label]) => (
        <label key={v}>
          <input type="radio" name={name} value={v} checked={value === v} onChange={() => onChange(v)} />
          <span>{label}</span>
        </label>
      ))}
    </div>
  );
}

function CatSelect({ cats, dir, value }: { cats: Cat[]; dir: Dir; value?: number | null }) {
  const list = cats.filter((c) => c.kind === (dir === "pay" ? "out" : "in"));
  return (
    <label className="f">Categoria
      <select name="categoria" defaultValue={value ?? ""} key={dir}>
        <option value="">Sem categoria</option>
        {list.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
    </label>
  );
}

// Botão "Adicionar" + painel (no celular sobe de baixo).
export function AddBill({ cats, today }: { cats: Cat[]; today: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [dir, setDir] = useState<Dir>("pay");
  const [rep, setRep] = useState<"mensal" | "uma">("mensal");
  const [busy, setBusy] = useState(false);
  const [n, setN] = useState(0); // troca a chave do formulário para limpá-lo depois de salvar
  async function submit(fd: FormData) {
    setBusy(true);
    try {
      await addBill(fd);
      ref.current?.close();
      setN(n + 1);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button type="button" className="btn lime" onClick={() => ref.current?.showModal()}>
        <Icon n="plus" size={18} />Adicionar
      </button>
      <dialog ref={ref} className="sheet" aria-label="Adicionar conta ou recebimento">
        <form action={submit} className="sheet-body" key={n}>
          <div className="ttl"><h3>Adicionar</h3>
            <button type="button" className="btn ghost sm" onClick={() => ref.current?.close()}>Fechar</button></div>
          <Seg name="direcao" value={dir} onChange={setDir} options={[["pay", "Vou pagar"], ["receive", "Vou receber"]]} />
          <label className="f">{dir === "pay" ? "O que é" : "De quem ou do quê"}
            <input name="nome" required placeholder={dir === "pay" ? "Aluguel, Netflix, DAS…" : "Salário, freela, reembolso…"} />
          </label>
          <label className="f">Valor
            <input name="valor" inputMode="decimal" required placeholder="0,00" />
          </label>
          <Seg name="repete" value={rep} onChange={setRep} options={[["mensal", "Todo mês"], ["uma", "Só uma vez"]]} />
          {rep === "mensal" ? (
            <label className="f">Dia do mês
              <input name="dia" type="number" inputMode="numeric" min={1} max={31} required placeholder="10" />
            </label>
          ) : (
            <label className="f">Data
              <input name="data" type="date" required defaultValue={today} />
            </label>
          )}
          <CatSelect cats={cats} dir={dir} />
          {dir === "pay" && rep === "mensal" && (
            <label className="chk"><input type="checkbox" name="assinatura" />É uma assinatura</label>
          )}
          <button className="btn pri" disabled={busy} style={{ justifyContent: "center" }}>{busy ? "Salvando…" : "Adicionar"}</button>
        </form>
      </dialog>
    </>
  );
}

export type BillRow = {
  id: number; recurring_id: number | null; name: string; direction: Dir; amount_cents: number; due_date: string;
  category_id: number | null; is_subscription: boolean; skipped: boolean; day: number | null;
};

// Editar dentro da própria linha.
export function EditBill({ bill, cats }: { bill: BillRow; cats: Cat[] }) {
  const fixed = !!bill.recurring_id;
  const value = (bill.amount_cents / 100).toFixed(2).replace(".", ",");
  return (
    <details className="edit">
      <summary className="btn ghost sm" aria-label={`Editar ${bill.name}`}>Editar</summary>
      <form action={updateBill} className="form">
        <input type="hidden" name="id" value={bill.id} />
        <label className="f">Nome<input name="nome" defaultValue={bill.name} required /></label>
        <label className="f">Valor<input name="valor" inputMode="decimal" defaultValue={value} required /></label>
        {fixed ? (
          <label className="f">Dia do mês<input name="dia" type="number" min={1} max={31} defaultValue={bill.day ?? undefined} required /></label>
        ) : (
          <label className="f">Data<input name="data" type="date" defaultValue={bill.due_date} required /></label>
        )}
        <CatSelect cats={cats} dir={bill.direction} value={bill.category_id} />
        {fixed && bill.direction === "pay" && (
          <label className="chk"><input type="checkbox" name="assinatura" defaultChecked={bill.is_subscription} />É uma assinatura</label>
        )}
        <div className="inline wide">
          <button className="btn pri sm">Salvar</button>
          {fixed && (
            <button className="btn sm" formAction={skipDue} formNoValidate>{bill.skipped ? "Voltar a contar este mês" : "Pular só este mês"}</button>
          )}
          <button className="btn ghost sm neg" formAction={deleteBill} formNoValidate
            onClick={(e) => { if (!confirm(fixed ? `Parar de repetir "${bill.name}"? Os meses já pagos continuam no histórico.` : `Apagar "${bill.name}"?`)) e.preventDefault(); }}>
            <Icon n="trash" size={16} />{fixed ? "Parar de repetir" : "Apagar"}
          </button>
        </div>
        {fixed && <p className="lbl wide" style={{ fontSize: 13 }}>Mudanças valem para este mês e os próximos.</p>}
      </form>
    </details>
  );
}
