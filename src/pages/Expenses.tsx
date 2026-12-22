import { useMemo, useState } from "react";
import type { Expense } from "../lib/types";
import { getState, update, useDb } from "../lib/store";
import { expenseOverdue, nextNumber, usesVat, vatFromGross, years } from "../lib/calc";
import { isCompany } from "../lib/entity";
import { backend, basename, join } from "../lib/backend";
import { count, fmtDate, money, round2, safeFileName, today, uid, yearOf } from "../lib/format";
import { Button, Empty, Field, Icon, Input, Menu, Modal, NumInput, Page, Seg, Select, Switch, Textarea, useAction, useRemove } from "../ui";

type Tab = "all" | "unpaid" | "paid";

export default function Expenses() {
  const db = useDb();
  const [tab, setTab] = useState<Tab>("all");
  const [year, setYear] = useState<number>(new Date().getFullYear());
  const [q, setQ] = useState("");
  const [edit, setEdit] = useState<Expense | null>(null);
  const remove = useRemove();
  const vat = usesVat(db);
  const blank = (): Expense => ({
    id: uid(), number: "", supplierId: null, supplierName: "", description: "", category: db.categories[0] || "", issueDate: today(), dueDate: today(),
    paidDate: today(), amount: 0, vatAmount: 0, currency: "CZK", exchangeRate: 1, vs: "", taxDeductible: true, tags: [], attachments: [], note: "",
    recurringId: null, createdAt: new Date().toISOString(),
  });
  const rows = useMemo(() => db.expenses
    .filter((e) => !year || yearOf(e.issueDate) === year)
    .filter((e) => !q || `${e.supplierName} ${e.description} ${e.category} ${e.number}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => (a.issueDate < b.issueDate ? 1 : -1)), [db, year, q]);
  const shown = rows.filter((e) => tab === "all" || (tab === "paid" ? !!e.paidDate : !e.paidDate));
  const sum = round2(shown.reduce((s, e) => s + e.amount * e.exchangeRate, 0));

  return (
    <Page title="Náklady" actions={<>
      <div className="search"><Icon name="search" /><Input placeholder="Hledat náklad…" value={q} onChange={setQ} /></div>
      <Button variant="accent" icon="plus" onClick={() => setEdit(blank())}>Nový náklad</Button>
    </>}>
      <div className="row between">
        <Seg value={tab} onChange={setTab} options={[{ value: "all", label: "Vše", count: rows.length }, { value: "unpaid", label: "K úhradě", count: rows.filter((e) => !e.paidDate).length }, { value: "paid", label: "Zaplacené" }]} />
        <Select style={{ width: 130 }} value={year} onChange={setYear} options={[{ value: 0, label: "Všechny roky" }, ...years(db).map((y) => ({ value: y, label: String(y) }))]} />
      </div>
      <div className="card">
        {shown.length === 0 ? (
          <Empty icon="receipt" title="Žádné náklady" text={isCompany(db) ? "Eviduj přijaté faktury a účtenky včetně příloh. Počítá se z nich zisk firmy, odhad daně a u plátce i odpočet DPH." : db.pausal.enabled ? "Eviduj přijaté faktury a účtenky včetně příloh. V paušálním režimu nejsou povinné, ale uvidíš díky nim skutečný zisk." : "Eviduj přijaté faktury a účtenky včetně příloh. Uvidíš díky nim skutečný zisk."}>
            <Button variant="accent" icon="plus" onClick={() => setEdit(blank())}>Nový náklad</Button>
          </Empty>
        ) : (
          <table className="tbl">
            <thead><tr><th>Dodavatel</th><th>Kategorie</th><th>Datum</th><th>Stav</th><th className="right">Částka</th><th style={{ width: 40 }} /></tr></thead>
            <tbody>
              {shown.map((e) => (
                <tr key={e.id} className="click" onClick={() => setEdit(e)}>
                  <td><div className="strong">{e.supplierName || "Bez dodavatele"}</div><div className="small muted ellipsis" style={{ maxWidth: 340 }}>{e.description}{e.attachments.length > 0 && `${e.description ? ", " : ""}${count(e.attachments.length, "příloha", "přílohy", "příloh")}`}</div></td>
                  <td><span className="tag">{e.category || "—"}</span></td>
                  <td className="num muted">{fmtDate(e.issueDate)}</td>
                  <td><span className={`badge ${e.paidDate ? "paid" : expenseOverdue(e) ? "overdue" : "open"}`}><i className="dot" />{e.paidDate ? "Zaplaceno" : expenseOverdue(e) ? "Po splatnosti" : "K úhradě"}</span></td>
                  <td className="right num"><div className="strong">{money(e.amount, e.currency)}</div>{vat && e.vatAmount > 0 && <div className="small muted">z toho DPH {money(e.vatAmount, e.currency)}</div>}</td>
                  <td><Menu items={[
                    { label: e.paidDate ? "Označit jako nezaplacený" : "Označit jako zaplacený", icon: "check", onClick: () => update((d) => { const x = d.expenses.find((y) => y.id === e.id); if (x) x.paidDate = x.paidDate ? null : today(); }) },
                    { label: "Smazat", icon: "trash", danger: true, divider: true, onClick: () => remove("expenses", e.id, "Náklad smazán") },
                  ]} /></td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td colSpan={4} className="muted">{count(shown.length, "náklad", "náklady", "nákladů")}</td><td className="right num">{money(sum)}</td><td /></tr></tfoot>
          </table>
        )}
      </div>
      {edit && <ExpenseModal expense={edit} onClose={() => setEdit(null)} />}
    </Page>
  );
}

function ExpenseModal({ expense, onClose }: { expense: Expense; onClose: () => void }) {
  const db = useDb();
  const { run } = useAction();
  const [e, setE] = useState(expense);
  const set = <K extends keyof Expense>(k: K) => (v: Expense[K]) => setE((p) => ({ ...p, [k]: v }));
  const isNew = !db.expenses.some((x) => x.id === e.id);
  const vat = usesVat(db);
  // sazba se neukládá, pozná se z poměru daně a částky
  const [rate, setRate] = useState(() => (isNew ? (vat ? db.defaults.vatRate : 0) : [0, 21, 12].find((r) => Math.abs(vatFromGross(expense.amount, r) - expense.vatAmount) < 0.02) ?? -1));
  const save = () => {
    update((d) => {
      const x = { ...e, vatAmount: vat ? e.vatAmount : 0, number: e.number || nextNumber(d.numbering.expense, e.issueDate, d.expenses.map((y) => y.number)) };
      const i = d.expenses.findIndex((y) => y.id === e.id);
      if (i >= 0) d.expenses[i] = x; else d.expenses.push(x);
    });
    onClose();
  };
  const attach = () => run("attach", async () => {
    const files = await backend.pickFiles("Vyber přílohy", ["pdf", "jpg", "jpeg", "png", "heic", "isdoc"]);
    const dir = getState().local.dataDir;
    if (!files.length || !dir) return;
    const added: string[] = [];
    for (const f of files) {
      const target = join(dir, e.issueDate.slice(0, 4), db.defaults.expenseSubfolder, safeFileName(`${e.issueDate} ${e.supplierName || "naklad"} ${basename(f)}`));
      await backend.copy(f, target);
      added.push(target);
    }
    setE((p) => ({ ...p, attachments: [...p.attachments, ...added] }));
  });
  return (
    <Modal wide title={isNew ? "Nový náklad" : "Upravit náklad"} onClose={onClose} footer={<><Button onClick={onClose}>Zrušit</Button><Button variant="primary" disabled={!e.amount && !e.supplierName} onClick={save}>Uložit</Button></>}>
      <div className="grid g3">
        <Field label="Dodavatel" className="span2"><Input autoFocus={isNew} value={e.supplierName} list="dodavatele" onChange={(v) => setE((p) => ({ ...p, supplierName: v, supplierId: db.contacts.find((c) => c.name === v)?.id ?? null }))} /></Field>
        <Field label="Kategorie"><Select value={e.category} onChange={set("category")} options={db.categories.map((c) => ({ value: c, label: c }))} /></Field>
      </div>
      <datalist id="dodavatele">{db.contacts.filter((c) => c.type !== "customer").map((c) => <option key={c.id} value={c.name} />)}</datalist>
      <Field label="Popis"><Input value={e.description} onChange={set("description")} placeholder="Za co to bylo" /></Field>
      <div className="grid g4">
        <Field label={vat ? "Částka včetně DPH" : "Částka"}><NumInput value={e.amount} onChange={(n) => setE((p) => ({ ...p, amount: n, vatAmount: rate >= 0 ? vatFromGross(n, rate) : p.vatAmount }))} placeholder="0" /></Field>
        <Field label="Měna"><Select value={e.currency} onChange={set("currency")} options={["CZK", "EUR", "USD", "GBP"].map((c) => ({ value: c, label: c }))} /></Field>
        <Field label="Datum dokladu"><Input type="date" value={e.issueDate} onChange={(v) => v && set("issueDate")(v)} /></Field>
        <Field label="Splatnost"><Input type="date" value={e.dueDate} onChange={(v) => v && set("dueDate")(v)} /></Field>
      </div>
      {vat && (
        <div className="grid g4">
          <Field label="Sazba DPH"><Select value={rate} onChange={(r) => { setRate(r); if (r >= 0) set("vatAmount")(vatFromGross(e.amount, r)); }} options={[{ value: 21, label: "21 %" }, { value: 12, label: "12 %" }, { value: 0, label: "Bez odpočtu" }, { value: -1, label: "Vlastní částka" }]} /></Field>
          <Field label="DPH k odpočtu"><NumInput value={e.vatAmount} onChange={(n) => { setRate(-1); set("vatAmount")(n); }} placeholder="0" /></Field>
          <Field label="Základ bez DPH"><div className="readout num">{money(e.amount - e.vatAmount, e.currency)}</div></Field>
        </div>
      )}
      {e.currency !== "CZK" && <Field label={`Kurz (1 ${e.currency} v Kč)`} style={{ maxWidth: 200 }}><NumInput value={e.exchangeRate} onChange={set("exchangeRate")} /></Field>}
      <div className="grid g3">
        <Field label="Variabilní symbol" hint="Pro spárování odchozí platby"><Input value={e.vs} onChange={set("vs")} /></Field>
        <Field label="Zaplaceno dne"><Input type="date" value={e.paidDate || ""} onChange={(v) => set("paidDate")(v || null)} /></Field>
        <Field label="Štítky"><Input value={e.tags.join(", ")} onChange={(v) => set("tags")(v.split(",").map((s) => s.trim()).filter(Boolean))} /></Field>
      </div>
      <div className="row between"><div><b>Daňově uznatelný</b><div className="small muted">{isCompany(db) ? "Neuznatelný náklad nesnižuje základ daně." : "Jen pro tvůj přehled."}</div></div><Switch on={e.taxDeductible} onChange={set("taxDeductible")} /></div>
      <Field label="Poznámka"><Textarea rows={2} value={e.note} onChange={set("note")} /></Field>
      <div className="col" style={{ gap: 6 }}>
        <div className="label">Přílohy</div>
        {e.attachments.map((a) => (
          <div key={a} className="row">
            <Icon name="file" size={14} /><button className="link grow ellipsis" style={{ textAlign: "left" }} onClick={() => run("open", () => backend.openPath(a))}>{basename(a)}</button>
            <Button variant="ghost" sm iconOnly icon="x" onClick={() => setE((p) => ({ ...p, attachments: p.attachments.filter((x) => x !== a) }))} />
          </div>
        ))}
        <div><Button sm icon="plus" onClick={attach}>Přidat přílohu</Button></div>
      </div>
    </Modal>
  );
}
