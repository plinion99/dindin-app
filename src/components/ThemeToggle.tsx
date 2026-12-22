"use client";
import { Icon } from "./Icons";

// O ícone certo (sol no escuro, lua no claro) é escolhido no CSS pelo data-theme.
export function ThemeToggle() {
  function toggle() {
    const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem("dindin-theme", next); } catch {}
  }
  return (
    <button type="button" className="round theme" onClick={toggle} aria-label="Alternar modo claro e escuro">
      <span className="to-light"><Icon n="sun" /></span>
      <span className="to-dark"><Icon n="moon" /></span>
    </button>
  );
}

// Roda antes da página pintar: aplica o tema salvo ou o do sistema.
export const themeScript = `try{var t=localStorage.getItem('dindin-theme')||(matchMedia('(prefers-color-scheme: light)').matches?'light':'dark');document.documentElement.dataset.theme=t}catch(e){}`;
