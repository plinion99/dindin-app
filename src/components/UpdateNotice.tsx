import { dismissUpdate } from "@/app/actions";
import { getSetting } from "@/lib/settings";
import { checkUpdate, VERSION, type Update } from "@/lib/version";

const Body = ({ u }: { u: Update }) => (
  <>
    <ul className="news">{u.items.map((i) => <li key={i}>{i}</li>)}</ul>
    {u.url ? (
      <p className="lbl" style={{ fontSize: 14 }}>No GitHub, toque em <b>Sync fork</b> e depois em <b>Update branch</b>. Em alguns minutos a versão nova entra no ar, com os seus dados no lugar.</p>
    ) : (
      <p className="lbl" style={{ fontSize: 14 }}>Para atualizar, abra a sua cópia do Din Din no GitHub, toque em <b>Sync fork</b> e depois em <b>Update branch</b>.</p>
    )}
  </>
);

// Aviso no Início. Some quando a pessoa dispensa e volta só na versão seguinte.
export async function UpdateNotice() {
  const [u, dismissed] = await Promise.all([checkUpdate(), getSetting("versao_dispensada")]);
  if (!u || dismissed === u.version) return null;
  return (
    <div className="card update" role="status">
      <h3>Tem novidade no Din Din</h3>
      <Body u={u} />
      <div className="inline">
        {u.url && <a className="btn lime" href={u.url} target="_blank" rel="noreferrer">Atualizar</a>}
        <form action={dismissUpdate}><input type="hidden" name="versao" value={u.version} /><button className="btn ghost">Agora não</button></form>
      </div>
    </div>
  );
}

export async function VersionCard() {
  const u = await checkUpdate();
  return (
    <div className="card sec">
      <h3>Versão {VERSION}</h3>
      {u ? (
        <>
          <p className="lbl" style={{ fontSize: 14, marginTop: 6 }}>A versão {u.version} já saiu:</p>
          <Body u={u} />
          {u.url && <a className="btn lime sm" href={u.url} target="_blank" rel="noreferrer">Atualizar</a>}
        </>
      ) : <p className="lbl" style={{ fontSize: 14, marginTop: 6 }}>Nenhuma versão nova encontrada.</p>}
    </div>
  );
}
