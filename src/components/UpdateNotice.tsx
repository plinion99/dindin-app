import { dismissUpdate } from "@/app/actions";
import { UpdateForm } from "./UpdateForm";
import { getSetting } from "@/lib/settings";
import { checkUpdate, VERSION, type Update } from "@/lib/version";

const Body = ({ u }: { u: Update }) => (
  <>
    <ul className="news">{u.items.map((i) => <li key={i}>{i}</li>)}</ul>
    {!u.repo && <p className="lbl" style={{ fontSize: 14 }}>Para atualizar, abra a sua cópia do Din Din no GitHub, toque em <b>Sync fork</b> e depois em <b>Update branch</b>.</p>}
    {u.repo && <UpdateForm hasKey={u.hasKey} repo={u.repo} version={VERSION} />}
    {u.url && <p className="hint">Se preferir, atualize pelo <a href={u.url} target="_blank" rel="noreferrer">GitHub</a>: <b>Sync fork</b> e depois <b>Update branch</b>.</p>}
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
        </>
      ) : <p className="lbl" style={{ fontSize: 14, marginTop: 6 }}>Nenhuma versão nova encontrada.</p>}
    </div>
  );
}
