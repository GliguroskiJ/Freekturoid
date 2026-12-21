import { backend } from "./lib/backend";
import { changeList, closeUpdateDialog, installUpdate, skipUpdate, useUpdates } from "./lib/updates";
import { Button, Modal } from "./ui";

const BLOCKER: Record<string, string> = {
  noasset: "Pro tento počítač není u této verze soubor k automatické instalaci. Stáhni si ji ze stránky verze.",
  translocated: "Appka běží mimo složku Aplikace. Přesuň ji do Aplikací a spusť znovu, pak se bude aktualizovat sama.",
  readonly: "Do složky, ve které appka je, nejde zapisovat. Stáhni si novou verzi ze stránky verze.",
};

const mb = (n: number) => `${(n / 1048576).toFixed(1).replace(".", ",")} MB`;

export default function UpdateDialog() {
  const u = useUpdates();
  if (!u.dialog) return null;

  if (u.dialog === "uptodate")
    return (
      <Modal title="Máš nejnovější verzi" onClose={closeUpdateDialog} footer={<Button variant="primary" onClick={closeUpdateDialog}>OK</Button>}>
        <div className="muted">Žádná novější verze Freekturoidu zatím nevyšla.</div>
      </Modal>
    );

  if (u.dialog === "error")
    return (
      <Modal title="Aktualizace se nepovedla" onClose={closeUpdateDialog}
        footer={<>
          {u.info?.pageUrl && <Button onClick={() => backend.openUrl(u.info!.pageUrl)}>Otevřít stránku verze</Button>}
          <Button variant="primary" onClick={closeUpdateDialog}>Zavřít</Button>
        </>}>
        <div className="selectable">{u.error.replace(/^Error:\s*/, "")}</div>
        <div className="muted small">Appka zůstala beze změny, můžeš normálně pokračovat.</div>
      </Modal>
    );

  const info = u.info;
  if (!info) return null;
  const changes = changeList(info);
  const blocked = info.blocker ? BLOCKER[info.blocker] : null;
  const downloading = u.phase === "downloading";
  const pct = Math.round(u.progress * 100);

  return (
    <Modal title={`Verze ${info.version} je připravená`} onClose={closeUpdateDialog}
      footer={downloading ? (
        <div className="grow col" style={{ gap: 8 }}>
          <div className="row between small"><span className="muted">{pct >= 100 ? "Instaluji, appka se sama znovu otevře…" : "Stahuji aktualizaci…"}</span><b className="num">{pct} %</b></div>
          <div className="bar"><i className="fill" style={{ width: `${pct}%`, background: "var(--accent)" }} /></div>
        </div>
      ) : (
        <>
          <Button variant="ghost" onClick={skipUpdate}>Přeskočit tuto verzi</Button>
          <span className="grow" />
          <Button onClick={closeUpdateDialog}>Teď ne</Button>
          {blocked
            ? <Button variant="accent" onClick={() => backend.openUrl(info.pageUrl)}>Otevřít stránku verze</Button>
            : <Button variant="accent" icon="download" onClick={installUpdate}>Stáhnout a nainstalovat</Button>}
        </>
      )}>
      <div className="muted">
        Máš verzi {info.currentVersion}.{!blocked && ` Po instalaci se appka sama znovu otevře${info.size ? ` (stahuje se ${mb(info.size)})` : ""}.`}
      </div>
      <div>
        <div className="nav-label" style={{ padding: 0, marginBottom: 6 }}>Co je nového</div>
        {changes.length ? (
          <div className="col" style={{ gap: 10, maxHeight: 260, overflowY: "auto" }}>
            {changes.map((c) => (
              <div key={c.version}>
                {changes.length > 1 && <b className="small">Verze {c.version}</b>}
                <ul style={{ margin: "4px 0 0", paddingLeft: 18, lineHeight: 1.55 }}>{c.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
              </div>
            ))}
          </div>
        ) : <div className="muted">K této verzi nejsou poznámky.</div>}
      </div>
      {blocked && <div className="small" style={{ padding: "10px 12px", borderRadius: 10, background: "var(--gray-bg)" }}>{blocked}</div>}
    </Modal>
  );
}
