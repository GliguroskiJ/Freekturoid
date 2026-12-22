import { useState } from "react";
import type { PriceItem } from "../lib/types";
import { update, useDb } from "../lib/store";
import { money, uid } from "../lib/format";
import { Button, Empty, Field, Input, Menu, Modal, NumInput, Page, Select, useRemove } from "../ui";

export default function Items() {
  const db = useDb();
  const [edit, setEdit] = useState<PriceItem | null>(null);
  const remove = useRemove();
  const blank = (): PriceItem => ({ id: uid(), name: "", unit: db.defaults.unit, unitPrice: 0, vatRate: db.company.vatMode === "payer" ? db.defaults.vatRate : 0, currency: "CZK" });
  return (
    <Page narrow title="Ceník" actions={<Button variant="accent" icon="plus" onClick={() => setEdit(blank())}>Nová položka</Button>}>
      <div className="card">
        {db.items.length === 0 ? (
          <Empty icon="box" title="Ceník je prázdný" text="Ulož si služby a zboží, které fakturuješ opakovaně. Při psaní faktury se nabídnou samy i s cenou.">
            <Button variant="accent" icon="plus" onClick={() => setEdit(blank())}>Nová položka</Button>
          </Empty>
        ) : (
          <table className="tbl">
            <thead><tr><th>Název</th><th>MJ</th><th className="right">Cena za MJ</th><th style={{ width: 40 }} /></tr></thead>
            <tbody>
              {db.items.map((i) => (
                <tr key={i.id} className="click" onClick={() => setEdit(i)}>
                  <td className="strong">{i.name}</td><td className="muted">{i.unit}</td><td className="right num strong">{money(i.unitPrice, i.currency)}</td>
                  <td><Menu items={[{ label: "Smazat", icon: "trash", danger: true, onClick: () => remove("items", i.id, "Položka smazána") }]} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {edit && <ItemModal item={edit} onClose={() => setEdit(null)} />}
    </Page>
  );
}

function ItemModal({ item, onClose }: { item: PriceItem; onClose: () => void }) {
  const db = useDb();
  const [i, setI] = useState(item);
  const save = () => { update((d) => { const k = d.items.findIndex((x) => x.id === i.id); if (k >= 0) d.items[k] = i; else d.items.push(i); }); onClose(); };
  return (
    <Modal title="Položka ceníku" onClose={onClose} footer={<><Button onClick={onClose}>Zrušit</Button><Button variant="primary" disabled={!i.name.trim()} onClick={save}>Uložit</Button></>}>
      <Field label="Název"><Input autoFocus value={i.name} onChange={(v) => setI({ ...i, name: v })} /></Field>
      <div className="grid g3">
        <Field label="Cena za MJ"><NumInput value={i.unitPrice} onChange={(n) => setI({ ...i, unitPrice: n })} /></Field>
        <Field label="MJ"><Input value={i.unit} onChange={(v) => setI({ ...i, unit: v })} placeholder="ks, hod…" /></Field>
        <Field label="Měna"><Select value={i.currency} onChange={(v) => setI({ ...i, currency: v })} options={["CZK", "EUR", "USD"].map((c) => ({ value: c, label: c }))} /></Field>
      </div>
      {db.company.vatMode === "payer" && <Field label="DPH %"><NumInput value={i.vatRate} onChange={(n) => setI({ ...i, vatRate: n })} /></Field>}
    </Modal>
  );
}
