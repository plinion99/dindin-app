"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Icon } from "./Icons";

const ITEMS = [
  { href: "/", label: "Início", icon: "home" },
  { href: "/transacoes", label: "Transações", icon: "list", badge: true },
  { href: "/contas", label: "A pagar e receber", icon: "cal" },
  { href: "/investimentos", label: "Investimentos", icon: "growth" },
  { href: "/dividas", label: "Dívidas e patrimônio", icon: "scale" },
  { href: "/metas", label: "Metas e tags", icon: "target" },
  { href: "/relatorios", label: "Relatórios", icon: "bars" },
  { href: "/consultor", label: "Consultor", icon: "spark" },
  { href: "/perguntar", label: "Perguntar", icon: "chat" },
  { href: "/importar", label: "Importar extrato", icon: "upload" },
  { href: "/ajustes", label: "Ajustes", icon: "gear" },
];

const active = (path: string, href: string) => (href === "/" ? path === "/" : path.startsWith(href));

export function SideNav({ review }: { review: number }) {
  const path = usePathname();
  return (
    <>
      {ITEMS.map((it) => (
        <Link key={it.href} href={it.href} className="nav" aria-current={active(path, it.href) ? "page" : undefined}>
          <Icon n={it.icon} />
          {it.label}
          {it.badge && review > 0 && <span className="badge">{review}</span>}
        </Link>
      ))}
    </>
  );
}

export function TabBar() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const tab = (href: string, icon: string, label: string, cls = "") => (
    <Link href={href} className={cls} aria-label={label} aria-current={active(path, href) ? "page" : undefined} onClick={() => setOpen(false)}>
      <Icon n={icon} />
    </Link>
  );
  return (
    <>
      <nav className="tabbar" aria-label="Seções">
        {tab("/", "home", "Início")}
        {tab("/transacoes", "list", "Transações")}
        {tab("/importar", "plus", "Importar ou lançar", "mid")}
        {tab("/contas", "cal", "A pagar e receber")}
        <button type="button" aria-label="Mais seções" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon n="grid" />
        </button>
      </nav>
      <div className={`more${open ? " open" : ""}`}>
        {ITEMS.slice(3).map((it) => (
          <Link key={it.href} href={it.href} onClick={() => setOpen(false)}>
            <Icon n={it.icon} />
            {it.label}
          </Link>
        ))}
      </div>
    </>
  );
}
