"use client";
import { useSyncExternalStore } from "react";

// O iPad se apresenta como Mac: só o navegador sabe que a tela é de toque.
const isTablet = () => /Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
const never = () => () => {};

// No computador, a pessoa escolhe. No celular, quem protege é o PIN.
export function DeviceField({ phone }: { phone: boolean }) {
  const tablet = useSyncExternalStore(never, isTablet, () => false);
  if (phone || tablet) return <input type="hidden" name="celular" value="1" />;
  return (
    <label className="keep">
      <input type="checkbox" name="manter" />
      <span>Manter conectado neste computador<small>Continua conectado enquanto você usar o app. Sem marcar, a senha é pedida de novo quando você fecha o navegador, ou em até 12 horas.</small></span>
    </label>
  );
}
