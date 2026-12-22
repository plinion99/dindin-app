import Link from "next/link";
import type { ReactNode } from "react";
import { Icon } from "@/components/Icons";

export const SECTIONS = [
  { id: "perfil", label: "Perfil", icon: "user", group: "Você" },
  { id: "seguranca", label: "Segurança", icon: "lock", group: "Você" },
  { id: "bancos", label: "Bancos conectados", icon: "bank", group: "Dinheiro" },
  { id: "contas", label: "Contas", icon: "wallet", group: "Dinheiro" },
  { id: "orcamento", label: "Orçamento do dia a dia", icon: "target", group: "Dinheiro" },
  { id: "categorias", label: "Categorias", icon: "grid", group: "Dinheiro" },
  { id: "regras", label: "Regras aprendidas", icon: "check", group: "Dinheiro" },
  { id: "ia", label: "Inteligência artificial", icon: "spark", group: "Aplicativo" },
  { id: "claude", label: "Conectar ao Claude", icon: "chat", group: "Aplicativo" },
  { id: "versao", label: "Versão", icon: "upload", group: "Aplicativo" },
] as const;
export type Section = (typeof SECTIONS)[number]["id"];
export type Hint = { text: ReactNode; warn?: boolean };

export const usd = (n: number) => n.toFixed(2).replace(".", ",");

// O Client Secret da Pluggy vale 180 dias: avisa duas semanas antes.
export function keysExpiry(since: string | null) {
  const expires = since ? new Date(Date.parse(`${since}T12:00:00Z`) + 180 * 864e5) : null;
  return { expires, expiring: !!expires && expires.getTime() - Date.now() <= 14 * 864e5 };
}

// A lista de seções. Na página inicial de Ajustes vem com um resumo de cada uma; no computador, ao lado da seção aberta, só os nomes.
export function SettingsNav({ current, hints }: { current?: Section; hints?: Partial<Record<Section, Hint>> }) {
  const groups = [...new Set(SECTIONS.map((s) => s.group))];
  return (
    <nav className={hints ? "setnav full" : "setnav"} aria-label="Seções de Ajustes">
      {groups.map((g) => (
        <div key={g}>
          <h2>{g}</h2>
          <div className="card">
            {SECTIONS.filter((s) => s.group === g).map((s) => {
              const h = hints?.[s.id];
              return (
                <Link key={s.id} href={`/ajustes/${s.id}`} aria-current={current === s.id ? "page" : undefined}>
                  <Icon n={s.icon} />
                  <span className="t">{s.label}{h && <small className={h.warn ? "warn" : undefined}>{h.text}</small>}</span>
                  {hints && <Icon n="next" size={18} />}
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}
