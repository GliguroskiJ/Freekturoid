import { useMemo, useState } from "react";
import { getDb, setDataDir, update, useDb, useLocal, log } from "../lib/store";
import { importCandidates, scanFolder, type Candidate } from "../lib/importer";
import { incomeIssued, usesVat, years } from "../lib/calc";
import { backend, join } from "../lib/backend";
import { count, money, yearOf } from "../lib/format";
import { Button, Empty, Icon, Input, Modal, NumInput, Page, useAction, useToast } from "../ui";

export default function Folder() {
  const db = useDb();
  const local = useLocal();
  const toast = useToast();
  const { busy, run } = useAction();
  const [progress, setProgress] = useState<[number, number] | null>(null);
  const [found, setFound] = useState<Candidate[] | null>(null);
  const dir = local.dataDir!;
  const perYear = useMemo(() => years(db).map((y) => ({
    y, count: db.invoices.filter((i) => yearOf(i.issueDate) === y && i.status !== "draft").length,
    imported: db.invoices.filter((i) => yearOf(i.issueDate) === y && i.imported).length, total: incomeIssued(db, y),
  })), [db]);

  const scan = () => run("scan", async () => {
    setProgress([0, 0]);
    try {
      const r = await scanFolder(getDb(), dir, (a, b) => setProgress([a, b]));
      if (!r.candidates.length) toast(r.skipped ? `Nic nového. Přeskočeno souborů: ${r.skipped}` : "Ve složce nejsou žádná nová PDF");
      else setFound(r.candidates);
    } finally { setProgress(null); }
  });

  return (
    <Page title="Složka a historie" actions={<Button variant="accent" icon="refresh" loading={busy === "scan"} disabled={busy === "scan"} onClick={scan}>{progress ? `Čtu PDF ${progress[0]}/${progress[1]}…` : "Načíst faktury ze složky"}</Button>}>
      <div className="card pad row">
        <div className="empty-icon" style={{ margin: 0 }}><Icon name="folder" size={22} /></div>
        <div className="grow">
          <b>Hlavní složka</b>
          <div className="muted small selectable ellipsis">{dir}</div>
        </div>
        <Button icon="eye" onClick={() => run("open", () => backend.openPath(dir))}>Otevřít</Button>
        <Button onClick={async () => { const d = await backend.pickFolder("Vyber hlavní složku"); if (d && d !== dir) { const had = await setDataDir(d); toast(had ? "Načtena data z vybrané složky" : "Složka změněna"); } }}>Změnit</Button>
      </div>
      <div className="muted small">
        Nové faktury se ukládají jako PDF do podsložky podle roku vystavení. Data appky leží ve skryté složce <span className="kbd">.freekturoid</span> uvnitř hlavní složky, takže se zálohují a synchronizují spolu s fakturami.
      </div>
      <div className="card">
        <div className="card-head"><h2>Roky</h2></div>
        {perYear.every((p) => !p.count) ? (
          <Empty icon="folder" title="Historie je zatím prázdná" text="Pokud už ve složce máš starší faktury v PDF, appka je přečte a zapíše do historie, aby seděly limity i statistiky.">
            <Button variant="accent" icon="refresh" onClick={scan}>Načíst faktury ze složky</Button>
          </Empty>
        ) : (
          <table className="tbl">
            <thead><tr><th>Rok</th><th className="right">Dokladů</th><th className="right">Z toho načteno z PDF</th><th className="right">Fakturováno</th><th style={{ width: 110 }} /></tr></thead>
            <tbody>{perYear.map((p) => (
              <tr key={p.y}><td className="strong">{p.y}</td><td className="right num">{p.count}</td><td className="right num muted">{p.imported}</td><td className="right num strong">{money(p.total, "CZK", { whole: true })}</td>
                <td className="right"><Button sm onClick={() => run("open", () => backend.openPath(join(dir, String(p.y))))}>Otevřít složku</Button></td></tr>
            ))}</tbody>
          </table>
        )}
      </div>
      {found && <ImportModal list={found} onClose={() => setFound(null)} />}
    </Page>
  );
}

function ImportModal({ list, onClose }: { list: Candidate[]; onClose: () => void }) {
  const toast = useToast();
  const { busy, run } = useAction();
  const payer = usesVat(useDb());
  const [rows, setRows] = useState(list);
  const patch = (path: string, p: Partial<Candidate>) => setRows((r) => r.map((x) => (x.path === path ? { ...x, ...p } : x)));
  const n = rows.filter((r) => r.include).length;
  const sum = rows.filter((r) => r.include).reduce((s, r) => s + r.amount, 0);
  return (
    <Modal wide title={`Nalezené faktury (${rows.length})`} onClose={onClose} footer={<>
      <div className="grow muted">Vybráno {n} · {money(sum)}</div>
      <Button onClick={onClose}>Zrušit</Button>
      <Button variant="accent" disabled={!n || busy === "imp"} onClick={() => run("imp", async () => {
        const db = structuredClone(getDb());
        const added = await importCandidates(db, rows);
        update((d) => { d.invoices = db.invoices; d.contacts = db.contacts; log(d, `Ze složky načteno: ${count(added, "faktura", "faktury", "faktur")}`); });
        toast(`Načteno faktur: ${added}`);
        onClose();
      })}>{busy === "imp" ? "Načítám…" : `Načíst ${count(n, "fakturu", "faktury", "faktur")}`}</Button>
    </>}>
      <div className="muted small">Zkontroluj částky a data. Původní PDF zůstanou beze změny, appka si k nim jen uloží údaje. U starších faktur předpokládám, že jsou zaplacené, u těch ve splatnosti to nech vypnuté.{payer && " Částka je včetně DPH, základ se z ní dopočítá podle sazby."}</div>
      <table className="lines">
        <thead><tr><th style={{ width: 26 }} /><th>Číslo / soubor</th><th>Odběratel</th><th style={{ width: 128 }}>Vystaveno</th><th style={{ width: 110 }} className="right">Částka Kč</th>{payer && <th style={{ width: 60 }} className="right">DPH %</th>}<th style={{ width: 70 }}>Zaplac.</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.path} style={{ opacity: r.include ? 1 : 0.5 }}>
              <td style={{ paddingTop: 10 }}><input type="checkbox" className="check" checked={r.include} onChange={(e) => patch(r.path, { include: e.target.checked })} /></td>
              <td style={{ padding: "6px 6px" }}><b className="num">{r.number}</b><div className="small muted ellipsis" style={{ maxWidth: 170 }}>{r.note || r.file}</div></td>
              <td><Input bare value={r.clientName} onChange={(v) => patch(r.path, { clientName: v })} placeholder="Odběratel" /></td>
              <td><Input bare type="date" value={r.issueDate} onChange={(v) => v && patch(r.path, { issueDate: v, dueDate: r.dueDate < v ? v : r.dueDate })} /></td>
              <td><NumInput bare value={r.amount} onChange={(v) => patch(r.path, { amount: v })} /></td>
              {payer && <td><NumInput bare value={r.vatRate} onChange={(v) => patch(r.path, { vatRate: v })} /></td>}
              <td style={{ paddingTop: 10 }}><input type="checkbox" className="check" checked={r.paid} onChange={(e) => patch(r.path, { paid: e.target.checked })} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </Modal>
  );
}
