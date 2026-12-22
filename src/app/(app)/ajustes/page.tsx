import { Suspense } from "react";
import { getAccounts, getCategories, getPluggy, getRules } from "@/lib/data";
import { getProfile } from "@/lib/profile";
import { claudeStatus } from "@/lib/claude-key";
import { emailWaiting, recoveryEmail } from "@/lib/recovery";
import { aiConfigured, pluggyConfigured } from "@/lib/secrets";
import { aiBudget, getSetting } from "@/lib/settings";
import { checkUpdate, VERSION } from "@/lib/version";
import { keysExpiry, SettingsNav, usd, type Hint } from "./sections";

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

async function UpdateHint() {
  const u = await checkUpdate();
  return u ? <span className="new">{u.version} disponível</span> : <>{VERSION}</>;
}

export default async function Ajustes() {
  const [accounts, cats, rules, pluggy, budget, profile, ai, bank, since, recovery, waiting, claude] = await Promise.all([
    getAccounts(), getCategories(), getRules(), getPluggy(), aiBudget(), getProfile(), aiConfigured(), pluggyConfigured(), getSetting("pluggy_desde"), recoveryEmail(), emailWaiting(), claudeStatus(),
  ]);
  const limits = cats.filter((c) => c.kind === "out" && c.budget_cents != null).length;
  const loose = pluggy.accounts.filter((a) => !a.account_id && !a.ignored).length;

  const banks = (): Hint => {
    if (!bank) return { text: "Falta conectar", warn: true };
    if (keysExpiry(since).expiring) return { text: "As chaves da Pluggy estão vencendo", warn: true };
    if (pluggy.items.some((i) => i.last_error)) return { text: "Um banco precisa de atenção", warn: true };
    if (loose) return { text: `${count(loose, "conta", "contas")} sem ligar`, warn: true };
    return { text: pluggy.items.map((i) => i.label).join(", ") || "Nenhum banco ainda" };
  };
  return (
    <section>
      <h1 style={{ marginBottom: 18 }}>Ajustes</h1>
      <SettingsNav hints={{
        perfil: { text: profile.name || "Seu nome e se recebe como PJ" },
        seguranca: waiting ? { text: "Falta digitar o código do e-mail", warn: true } : recovery ? { text: "Senha, aparelhos e e-mail" } : { text: "Falta o e-mail de recuperação", warn: true },
        bancos: banks(),
        contas: { text: count(accounts.length, "conta", "contas") },
        orcamento: { text: limits ? count(limits, "limite definido", "limites definidos") : "Nenhum limite" },
        categorias: { text: count(cats.length, "categoria", "categorias") },
        regras: { text: rules.length ? count(rules.length, "regra", "regras") : "Nenhuma ainda" },
        ia: ai ? { text: `US$ ${usd(budget.spentUsd)} de US$ ${usd(budget.limitUsd)} este mês` } : { text: "Desligada" },
        claude: { text: { nada: "Organize conversando com o seu Claude", criada: "Chave criada, falta colar no Claude", "em uso": "Conectado" }[claude] },
        versao: { text: <Suspense fallback={VERSION}><UpdateHint /></Suspense> },
      }} />
    </section>
  );
}
