import { useState } from "react";
import type { Interval, Recurring as Rec } from "../lib/types";
import { newLine, update, useDb } from "../lib/store";
import { runRecurring } from "../lib/automation";
import { lineTotal, usesVat } from "../lib/calc";
import { addMonths, fmtDate, money, round2, today, uid } from "../lib/format";
import { Button, Empty, Field, Input, Menu, Modal, NumInput, Page, Select, Switch, Textarea, useAction, useRemove } from "../ui";

const INTERVAL: Record<Interval, string> = { weekly: "Týdně", monthly: "Měsíčně", quarterly: "Čtvrtletně", halfyearly: "Pololetně", yearly: "Ročně" };

export default function Recurring() {
  const db = useDb();
  const { run } = useAction();
  const [edit, setEdit] = useState<Rec | null>(null);
  const remove = useRemove();
  const blank = (kind: Rec["kind"]): Rec => ({
    id: uid(), kind, name: "", contactId: null, lines: [newLine(db)], note: db.defaults.note, currency: "CZK", interval: "monthly",
    nextDate: addMonths(today().slice(0, 8) + "01", 1), endDate: null, dueDays: db.defaults.dueDays, autoSend: false, active: true, lastGenerated: null,
    amount: 0, category: db.categories[0] || "", vatRate: usesVat(db) ? db.defaults.vatRate : 0,
  });
  const amount = (r: Rec) => (r.kind === "invoice" ? round2(r.lines.reduce((s, l) => s + lineTotal(l), 0)) : r.amount);
  return (
    <Page title="Pravidelné faktury a náklady" actions={<>
      <Button icon="refresh" onClick={() => run("run", async () => { const n = await runRecurring(); if (!n) throw new Error("Žádná pravidelná faktura dnes nemá termín."); }, "Hotovo")}>Spustit teď</Button>
      <Button icon="plus" onClick={() => setEdit(blank("expense"))}>Pravidelný náklad</Button>
      <Button variant="accent" icon="plus" onClick={() => setEdit(blank("invoice"))}>Pravidelná faktura</Button>
    </>}>
      <div className="card">
        {db.recurring.length === 0 ? (
          <Empty icon="repeat" title="Nic se neopakuje" text="Nastav fakturu, kterou vystavuješ každý měsíc, a appka ji v daný den vystaví sama. Na přání ji rovnou odešle klientovi.">
            <Button variant="accent" icon="plus" onClick={() => setEdit(blank("invoice"))}>Pravidelná faktura</Button>
          </Empty>
        ) : (
          <table className="tbl">
            <thead><tr><th>Název</th><th>Komu</th><th>Opakování</th><th>Příští termín</th><th className="right">Částka</th><th>Aktivní</th><th style={{ width: 40 }} /></tr></thead>
            <tbody>
              {db.recurring.map((r) => (
                <tr key={r.id} className="click" onClick={() => setEdit(r)}>
                  <td><div className="strong">{r.name || "Bez názvu"}</div><div className="small muted">{r.kind === "invoice" ? (r.autoSend ? "Faktura, odešle se e-mailem" : "Faktura") : "Náklad"}</div></td>
                  <td>{db.contacts.find((c) => c.id === r.contactId)?.name || "—"}</td>
                  <td>{INTERVAL[r.interval]}</td>
                  <td className="num">{fmtDate(r.nextDate)}</td>
                  <td className="right num strong">{money(amount(r), r.currency)}</td>
                  <td onClick={(e) => e.stopPropagation()}><Switch on={r.active} onChange={(v) => update((d) => { const x = d.recurring.find((y) => y.id === r.id); if (x) x.active = v; })} /></td>
                  <td><Menu items={[{ label: "Smazat", icon: "trash", danger: true, onClick: () => remove("recurring", r.id, "Pravidelný doklad smazán") }]} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {edit && <RecModal rec={edit} onClose={() => setEdit(null)} />}
    </Page>
  );
}

function RecModal({ rec, onClose }: { rec: Rec; onClose: () => void }) {
  const db = useDb();
  const [r, setR] = useState(rec);
  const set = <K extends keyof Rec>(k: K) => (v: Rec[K]) => setR((p) => ({ ...p, [k]: v }));
  const save = () => { update((d) => { const i = d.recurring.findIndex((x) => x.id === r.id); if (i >= 0) d.recurring[i] = r; else d.recurring.push(r); }); onClose(); };
  const inv = r.kind === "invoice";
  const vat = usesVat(db);
  return (
    <Modal wide title={inv ? "Pravidelná faktura" : "Pravidelný náklad"} onClose={onClose} footer={<><Button onClick={onClose}>Zrušit</Button><Button variant="primary" disabled={!r.name.trim() || (inv && !r.contactId)} onClick={save}>Uložit</Button></>}>
      <div className="grid g2">
        <Field label="Název"><Input autoFocus value={r.name} onChange={set("name")} placeholder={inv ? "Např. Měsíční správa webu" : "Např. Nájem kanceláře"} /></Field>
        <Field label={inv ? "Odběratel" : "Dodavatel"}><Select value={r.contactId || ""} onChange={(v) => set("contactId")(v || null)} options={[{ value: "", label: "Vyber kontakt…" }, ...db.contacts.map((c) => ({ value: c.id, label: c.name }))]} /></Field>
      </div>
      <div className="grid g4">
        <Field label="Opakování"><Select value={r.interval} onChange={set("interval")} options={(Object.keys(INTERVAL) as Interval[]).map((k) => ({ value: k, label: INTERVAL[k] }))} /></Field>
        <Field label="Příští vystavení"><Input type="date" value={r.nextDate} onChange={(v) => v && set("nextDate")(v)} /></Field>
        <Field label="Konec (nepovinné)"><Input type="date" value={r.endDate || ""} onChange={(v) => set("endDate")(v || null)} /></Field>
        <Field label="Splatnost (dní)"><NumInput value={r.dueDays} onChange={set("dueDays")} /></Field>
      </div>
      {inv ? (
        <>
          <Field label="Text před položkami"><Textarea rows={1} value={r.note} onChange={set("note")} /></Field>
          <table className="lines">
            <thead><tr><th>Položka</th><th style={{ width: 80 }} className="right">Množství</th><th style={{ width: 60 }}>MJ</th><th style={{ width: 120 }} className="right">Cena za MJ</th>{vat && <th style={{ width: 70 }} className="right">DPH %</th>}<th style={{ width: 30 }} /></tr></thead>
            <tbody>
              {r.lines.map((l) => {
                const sl = (patch: object) => setR((p) => ({ ...p, lines: p.lines.map((x) => (x.id === l.id ? { ...x, ...patch } : x)) }));
                return (
                  <tr key={l.id}>
                    <td><Input bare value={l.name} onChange={(v) => sl({ name: v })} placeholder="Co fakturuješ" /></td>
                    <td><NumInput bare value={l.qty} onChange={(n) => sl({ qty: n })} /></td>
                    <td><Input bare value={l.unit} onChange={(v) => sl({ unit: v })} /></td>
                    <td><NumInput bare value={l.unitPrice} onChange={(n) => sl({ unitPrice: n })} placeholder="0" /></td>
                    {vat && <td><NumInput bare value={l.vatRate} onChange={(n) => sl({ vatRate: n })} /></td>}
                    <td><Button variant="ghost" sm iconOnly icon="x" onClick={() => setR((p) => ({ ...p, lines: p.lines.length > 1 ? p.lines.filter((x) => x.id !== l.id) : p.lines }))} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div><Button sm icon="plus" onClick={() => setR((p) => ({ ...p, lines: [...p.lines, newLine(db)] }))}>Přidat položku</Button></div>
          <div className="row between"><div><b>Rovnou odeslat klientovi</b><div className="small muted">Po vystavení pošle fakturu e-mailem. Vyžaduje nastavený e-mail.</div></div><Switch on={r.autoSend} onChange={set("autoSend")} /></div>
        </>
      ) : (
        <div className={`grid ${vat ? "g3" : "g2"}`}>
          <Field label={vat ? "Částka včetně DPH" : "Částka"}><NumInput value={r.amount} onChange={set("amount")} placeholder="0" /></Field>
          {vat && <Field label="Sazba DPH"><Select value={r.vatRate || 0} onChange={set("vatRate")} options={[{ value: 21, label: "21 %" }, { value: 12, label: "12 %" }, { value: 0, label: "Bez odpočtu" }]} /></Field>}
          <Field label="Kategorie"><Select value={r.category} onChange={set("category")} options={db.categories.map((c) => ({ value: c, label: c }))} /></Field>
        </div>
      )}
    </Modal>
  );
}
