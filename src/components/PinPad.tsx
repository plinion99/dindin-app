"use client";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppIcon } from "./Logo";

const OPEN = "dindin-aberto";
const root = () => document.documentElement;
const mark = (open: boolean) => { try { if (open) sessionStorage.setItem(OPEN, "1"); else sessionStorage.removeItem(OPEN); } catch {} };
const post = (body: object) => fetch("/api/pin", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

type Forgot = () => Promise<void>;

function Pad({ create, forgot, onOpen, active }: { create?: boolean; forgot: Forgot; onOpen: () => void; active: () => boolean }) {
  const [pin, setPin] = useState("");
  const [first, setFirst] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const typed = useRef("");
  const sending = useRef(false);

  const show = (v: string) => { typed.current = v; setPin(v); };

  const press = useCallback(async (key: string) => {
    if (sending.current) return;
    if (key === "apagar") return show(typed.current.slice(0, -1));
    if (typed.current.length >= 4) return;
    const next = typed.current + key;
    setError("");
    show(next);
    if (next.length < 4) return;
    if (create && first === null) { setFirst(next); return show(""); }
    if (create && first !== next) { setFirst(null); setError("Os dois não são iguais. Comece de novo."); return show(""); }
    sending.current = true;
    setBusy(true);
    try {
      const res = await post({ acao: create ? "criar" : "entrar", pin: next });
      const data = (await res.json()) as { ok?: boolean; sair?: boolean; erro?: string };
      if (data.sair) return location.replace(create ? "/entrar" : "/entrar?pin=bloqueado");
      if (data.ok) onOpen();
      else { setError(data.erro ?? "Não deu certo. Tente de novo."); setFirst(null); }
    } catch {
      setError("Sem conexão. Tente de novo.");
      setFirst(null);
    }
    sending.current = false;
    setBusy(false);
    show("");
  }, [create, first, onOpen]);

  // Teclado físico também funciona.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!active() || e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === "Backspace") press("apagar");
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [press, active]);

  const title = !create ? "Digite seu PIN" : first === null ? "Crie um PIN de 4 números" : "Digite o PIN de novo";
  return (
    <div className="pin">
      <AppIcon size={64} />
      <h2>{title}</h2>
      {create && first === null && <p className="lbl">Ele será pedido toda vez que você abrir o app neste celular.</p>}
      <div className="dots" role="status" aria-label={`${pin.length} de 4 números digitados`}>
        {[0, 1, 2, 3].map((i) => <i key={i} className={i < pin.length ? "on" : ""} />)}
      </div>
      <p className="pinmsg" role="alert">{error}</p>
      <div className="keys" aria-busy={busy}>
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((n) => <button type="button" key={n} onClick={() => press(n)}>{n}</button>)}
        <span />
        <button type="button" onClick={() => press("0")}>0</button>
        <button type="button" className="del" onClick={() => press("apagar")}>Apagar</button>
      </div>
      {!create && <form action={forgot}><button className="btn ghost sm">Esqueci o PIN</button></form>}
    </div>
  );
}

const always = () => true;

// Tela /pin: aparece quando o servidor ainda não liberou nada.
export function PinEntry({ create, forgot }: { create: boolean; forgot: Forgot }) {
  const open = useCallback(() => { mark(true); location.replace("/"); }, []);
  return <Pad create={create} forgot={forgot} onOpen={open} active={always} />;
}

const locked = () => !!root().dataset.lock;

// Cobertura por cima do app: ao sair dele, tampa a tela e cancela a liberação no servidor.
// O que estava sendo digitado continua lá quando o PIN volta.
export function PinLock({ forgot }: { forgot: Forgot }) {
  const router = useRouter();
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    // Modal de verdade: fica acima até de outra janela que já estivesse aberta no app.
    const cover = () => {
      mark(false);
      root().dataset.lock = "1";
      if (!box.current?.open) box.current?.showModal();
    };
    if (locked()) cover();
    const close = () => {
      cover();
      navigator.sendBeacon("/api/pin", JSON.stringify({ acao: "fechar" }));
    };
    const hide = () => { if (document.visibilityState === "hidden") close(); };
    const keep = async () => {
      if (locked() || document.visibilityState === "hidden") return;
      const res = await post({ acao: "manter" }).catch(() => null);
      if (res?.status === 401) cover();
    };
    keep();
    const timer = setInterval(keep, 60_000);
    document.addEventListener("visibilitychange", hide);
    addEventListener("pagehide", close);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", hide);
      removeEventListener("pagehide", close);
    };
  }, []);
  const open = useCallback(() => { mark(true); delete root().dataset.lock; box.current?.close(); router.refresh(); }, [router]);
  return (
    <dialog ref={box} className="lock over" aria-label="Din Din bloqueado" onCancel={(e) => e.preventDefault()}>
      <Pad forgot={forgot} onOpen={open} active={locked} />
    </dialog>
  );
}
