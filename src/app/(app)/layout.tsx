import { IconSprite, Icon } from "@/components/Icons";
import { AppIcon, Wordmark } from "@/components/Logo";
import { PinGuard } from "@/components/PinGuard";
import { SideNav, TabBar } from "@/components/Nav";
import { ThemeToggle } from "@/components/ThemeToggle";
import { reviewCount } from "@/lib/data";
import { logout } from "@/app/account-actions";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { getProfile, needsOnboarding } from "@/lib/profile";
import { syncIfStale } from "@/lib/sync";
import { inBackground } from "@/lib/db";

// A primeira busca pode trazer um ano de extrato.
export const maxDuration = 300;

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  if (await needsOnboarding()) redirect("/comecar");
  // Ao abrir o app, busca dados novos do banco depois de responder (não atrasa a tela).
  after(() => inBackground(syncIfStale).catch((e) => console.error("Busca ao abrir falhou:", (e as Error).message)));
  const [review, { name }] = await Promise.all([reviewCount(), getProfile()]);
  const date = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Sao_Paulo" }).format(new Date());
  return (
    <><PinGuard /><div className="app">
      <IconSprite />
      <aside className="side" aria-label="Seções">
        <div className="logo"><Wordmark width={132} /></div>
        <SideNav review={review} />
        <form action={logout} className="foot">
          <button className="btn ghost sm"><Icon n="logout" size={18} />Sair</button>
        </form>
      </aside>
      <main>
        <div className="head">
          <span className="mini"><AppIcon size={44} /></span>
          <div className="hi"><b>{name ? `Olá, ${name}` : "Olá"}</b><small>{date.charAt(0).toUpperCase() + date.slice(1)}</small></div>
          <ThemeToggle />
        </div>
        {children}
      </main>
      <TabBar />
    </div></>
  );
}
