import Link from "next/link";
import { AskChat } from "@/components/AskChat";

export default function Perguntar() {
  return (
    <section>
      <h1>Perguntar</h1>
      <p className="sub">Pergunte sobre gastos, médias, comparações, saldo e dívidas. Depois de uma resposta, dá para continuar: “e em outubro?”. Aqui é sempre grátis; para planos e decisões, use o <Link href="/consultor">Consultor</Link>.</p>
      <AskChat />
    </section>
  );
}
