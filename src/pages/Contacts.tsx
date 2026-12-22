import { useMemo, useState } from "react";
import type { Contact } from "../lib/types";
import { newContact, update, useDb } from "../lib/store";
import { avgPayDays, invTotals, viewStatus, years } from "../lib/calc";
import { aresByIco, contactFields, viesCheck } from "../lib/lookup";
import { count, csvRow, fmtDate, money, plural, round2, yearOf } from "../lib/format";
import { backend } from "../lib/backend";
import { Avatar, Button, Confirm, Empty, Field, Icon, Input, Modal, Money, Page, Select, StatusBadge, Switch, Textarea, useAction, useNav, useToast } from "../ui";

export default function Contacts() {
  const db = useDb();
  const nav = useNav();
  const toast = useToast();
  const [q, setQ] = useState("");
  const [edit, setEdit] = useState<Contact | null>(null);
  const stats = useMemo(() => {
    const m = new Map<string, { total: number; count: number; open: number }>();
    for (const i of db.invoices) {
      if (!i.contactId || i.status === "draft" || i.status === "cancelled" || i.type === "proforma") continue;
      const s = m.get(i.contactId) || { total: 0, count: 0, open: 0 };
      const t = invTotals(db, i);
      s.total += t.total * i.exchangeRate;
      s.count++;
      if (i.status === "open") s.open += t.remaining * i.exchangeRate;
      m.set(i.contactId, s);
    }
    return m;
  }, [db]);
  const rows = db.contacts
    .filter((c) => !q || `${c.name} ${c.ico} ${c.email} ${c.city}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => (stats.get(b.id)?.total || 0) - (stats.get(a.id)?.total || 0) || a.name.localeCompare(b.name, "cs"));

  const exportCsv = async () => {
    const head = ["Název", "IČO", "DIČ", "Ulice", "Město", "PSČ", "Země", "E-mail", "Telefon"];
    const esc = (s: string) => `"${String(s).replace(/"/g, '""')}"`;
    const csv = [head.join(";"), ...db.contacts.map((c) => [c.name, c.ico, c.dic, c.street, c.city, c.zip, c.country, c.email, c.phone].map(esc).join(";"))].join("\n");
    const path = await backend.saveDialog("kontakty.csv");
    if (path) { await backend.writeText(path, "\ufeff" + csv); toast("Kontakty exportovány"); }
  };
  const importCsv = async () => {
    const [file] = await backend.pickFiles("Vyber CSV s kontakty", ["csv"]);
    if (!file) return;
    const text = (await backend.readText(file)) || "";
    const lines = text.replace(/^\ufeff/, "").split(/\r?\n/).filter(Boolean);
    const sepCh = (lines[0] || "").includes(";") ? ";" : ",";
    let n = 0;
    update((d) => {
      for (const l of lines.slice(1)) {
        const [name, ico, dic, street, city, zip, country, email, phone] = csvRow(l, sepCh);
        if (!name || d.contacts.some((c) => (ico && c.ico === ico) || c.name === name)) continue;
        d.contacts.push({ ...newContact(), name, ico: ico || "", dic: dic || "", street: street || "", city: city || "", zip: zip || "", country: country || "Česká republika", email: email || "", phone: phone || "" });
        n++;
      }
    });
    toast(n ? `${plural(n, "Načten", "Načteny", "Načteno")} ${count(n, "kontakt", "kontakty", "kontaktů")}` : "Žádný nový kontakt");
  };

  return (
    <Page title="Kontakty" actions={<>
      <div className="search"><Icon name="search" /><Input placeholder="Hledat kontakt…" value={q} onChange={setQ} /></div>
      <Button icon="download" onClick={exportCsv}>Export</Button>
      <Button onClick={importCsv}>Import</Button>
      <Button variant="accent" icon="plus" onClick={() => setEdit(newContact())}>Nový kontakt</Button>
    </>}>
      <div className="card">
        {rows.length === 0 ? (
          <Empty icon="users" title={db.contacts.length ? "Nic nenalezeno" : "Zatím žádné kontakty"} text="Kontakt stačí založit podle IČO, zbytek se doplní z rejstříku ARES.">
            <Button variant="accent" icon="plus" onClick={() => setEdit(newContact())}>Nový kontakt</Button>
          </Empty>
        ) : (
          <table className="tbl">
            <thead><tr><th>Název</th><th>IČO</th><th>E-mail</th><th className="right">Faktur</th><th className="right">Nezaplaceno</th><th className="right">Fakturováno celkem</th></tr></thead>
            <tbody>
              {rows.map((c) => {
                const s = stats.get(c.id);
                return (
                  <tr key={c.id} className="click" onClick={() => nav({ page: "contact", id: c.id })}>
                    <td><div className="row"><Avatar name={c.name} /><div><div className="strong">{c.name}</div><div className="small muted">{c.city}</div></div></div></td>
                    <td className="num muted">{c.ico || "—"}</td>
                    <td className="muted">{c.email || "—"}</td>
                    <td className="right num">{s?.count || 0}</td>
                    <td className="right num" style={s?.open ? { color: "var(--amber)", fontWeight: 600 } : { color: "var(--muted)" }}>{s?.open ? money(round2(s.open)) : "—"}</td>
                    <td className="right num strong">{money(round2(s?.total || 0))}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      {edit && <ContactModal contact={edit} onClose={() => setEdit(null)} />}
    </Page>
  );
}

export function ContactModal({ contact, onClose }: { contact: Contact; onClose: () => void }) {
  const db = useDb();
  const { busy, run } = useAction();
  const [c, setC] = useState(contact);
  const [vies, setVies] = useState<string | null>(null);
  const set = <K extends keyof Contact>(k: K) => (v: Contact[K]) => setC({ ...c, [k]: v });
  const isNew = !db.contacts.some((x) => x.id === c.id);
  const save = () => {
    update((d) => {
      const i = d.contacts.findIndex((x) => x.id === c.id);
      if (i >= 0) d.contacts[i] = c; else d.contacts.push(c);
    });
    onClose();
  };
  return (
    <Modal wide title={isNew ? "Nový kontakt" : "Upravit kontakt"} onClose={onClose} footer={<><Button onClick={onClose}>Zrušit</Button><Button variant="primary" disabled={!c.name.trim()} onClick={save}>Uložit</Button></>}>
      <div className="row" style={{ alignItems: "flex-end" }}>
        <Field label="IČO" className="grow"><Input value={c.ico} onChange={set("ico")} autoFocus={isNew} /></Field>
        <Button icon="search" loading={busy === "ares"} disabled={busy === "ares" || c.ico.length < 6} onClick={() => run("ares", async () => { const a = await aresByIco(c.ico); if (!a) throw new Error("Tohle IČO v ARES není."); setC({ ...c, ...contactFields(a) }); })}>Načíst z ARES</Button>
        <Field label="DIČ" className="grow"><Input value={c.dic} onChange={set("dic")} /></Field>
        <Button loading={busy === "vies"} disabled={busy === "vies" || c.dic.length < 4} onClick={() => run("vies", async () => { const r = await viesCheck(c.dic); setVies(r === null ? "VIES teď neodpovídá" : r.valid ? "DIČ je platné" : "DIČ ve VIES není"); })}>Ověřit ve VIES</Button>
      </div>
      {vies && <div className="small muted">{vies}</div>}
      <Field label="Název"><Input value={c.name} onChange={set("name")} /></Field>
      <div className="grid g4">
        <Field label="Ulice a číslo" className="span2"><Input value={c.street} onChange={set("street")} /></Field>
        <Field label="PSČ"><Input value={c.zip} onChange={set("zip")} /></Field>
        <Field label="Město"><Input value={c.city} onChange={set("city")} /></Field>
      </div>
      <div className="grid g3">
        <Field label="E-mail pro faktury"><Input value={c.email} onChange={set("email")} /></Field>
        <Field label="Telefon"><Input value={c.phone} onChange={set("phone")} /></Field>
        <Field label="Kontaktní osoba"><Input value={c.contactPerson} onChange={set("contactPerson")} /></Field>
      </div>
      <div className="grid g4">
        <Field label="Typ"><Select value={c.type} onChange={set("type")} options={[{ value: "customer", label: "Odběratel" }, { value: "supplier", label: "Dodavatel" }, { value: "both", label: "Obojí" }]} /></Field>
        <Field label="Splatnost"><Select value={c.dueDays ?? -1} onChange={(v) => set("dueDays")(v < 0 ? null : v)} options={[{ value: -1, label: `Výchozí (${db.defaults.dueDays} dní)` }, ...[7, 10, 14, 21, 30, 45, 60].map((d) => ({ value: d, label: `${d} dní` }))]} /></Field>
        <Field label="Měna"><Select value={c.currency ?? ""} onChange={(v) => set("currency")(v || null)} options={[{ value: "", label: "Výchozí" }, ...["CZK", "EUR", "USD", "GBP"].map((x) => ({ value: x, label: x }))]} /></Field>
        <Field label="Jazyk faktur"><Select value={c.language ?? ""} onChange={(v) => set("language")((v || null) as Contact["language"])} options={[{ value: "", label: "Výchozí" }, { value: "cs", label: "Čeština" }, { value: "en", label: "Angličtina" }]} /></Field>
      </div>
      <Field label="Poznámka"><Textarea rows={2} value={c.note} onChange={set("note")} /></Field>
      <div className="row between"><div><b>Automatické upomínky</b><div className="small muted">Posílat tomuto klientovi upomínky po splatnosti.</div></div><Switch on={c.remindersEnabled} onChange={set("remindersEnabled")} /></div>
    </Modal>
  );
}

export function ContactDetail({ id }: { id: string }) {
  const db = useDb();
  const nav = useNav();
  const [edit, setEdit] = useState(false);
  const [del, setDel] = useState(false);
  const c = db.contacts.find((x) => x.id === id);
  if (!c) return <Page title="Kontakt" back={() => nav({ page: "contacts" })}><Empty icon="users" title="Kontakt nenalezen" /></Page>;
  const invs = db.invoices.filter((i) => i.contactId === id).sort((a, b) => (a.issueDate < b.issueDate ? 1 : -1));
  const real = invs.filter((i) => i.status !== "draft" && i.status !== "cancelled" && i.type !== "proforma");
  const total = round2(real.reduce((s, i) => s + invTotals(db, i).total * i.exchangeRate, 0));
  const open = round2(real.filter((i) => i.status === "open").reduce((s, i) => s + invTotals(db, i).remaining * i.exchangeRate, 0));
  const avg = avgPayDays(db, id);
  const perYear = years(db).map((y) => ({ y, v: round2(real.filter((i) => yearOf(i.issueDate) === y).reduce((s, i) => s + invTotals(db, i).total * i.exchangeRate, 0)) })).filter((x) => x.v > 0);
  return (
    <Page back={() => nav({ page: "contacts" })} title={c.name} actions={<>
      <Button icon="trash" variant="danger" onClick={() => setDel(true)}>Smazat</Button>
      <Button icon="edit" onClick={() => setEdit(true)}>Upravit</Button>
      <Button variant="accent" icon="plus" onClick={() => nav({ page: "invoice-edit", id: null, from: { contact: c.id } })}>Vystavit fakturu</Button>
    </>}>
      <div className="card stats">
        <div className="stat"><div className="stat-label">Fakturováno celkem</div><div className="stat-value"><Money value={total} whole /></div><div className="stat-sub">{count(real.length, "doklad", "doklady", "dokladů")}</div></div>
        <div className="stat"><div className="stat-label">Nezaplaceno</div><div className="stat-value"><Money value={open} whole /></div></div>
        <div className="stat"><div className="stat-label">Průměrná doba úhrady</div><div className="stat-value">{avg === null ? "—" : <>{avg} <small>{plural(avg, "den", "dny", "dní")}</small></>}</div></div>
        <div className="stat"><div className="stat-label">Po letech</div><div className="col" style={{ gap: 2, marginTop: 8 }}>{perYear.length ? perYear.slice(0, 3).map((x) => <div key={x.y} className="row between small"><span className="muted">{x.y}</span><b className="num">{money(x.v, "CZK", { whole: true })}</b></div>) : <span className="muted small">Zatím nic</span>}</div></div>
      </div>
      <div className="grid" style={{ gridTemplateColumns: "300px minmax(0,1fr)" }}>
        <div className="card pad col selectable" style={{ gap: 8, alignSelf: "start" }}>
          <div className="row"><Avatar name={c.name} lg /><div><b>{c.name}</b><div className="small muted">{c.type === "supplier" ? "Dodavatel" : c.type === "both" ? "Odběratel i dodavatel" : "Odběratel"}</div></div></div>
          <div style={{ marginTop: 6 }}>{c.street}<br />{c.zip} {c.city}</div>
          {c.ico && <div className="muted">IČO {c.ico}{c.dic && ` · DIČ ${c.dic}`}</div>}
          {c.email && <div className="row"><Icon name="mail" size={14} />{c.email}</div>}
          {c.phone && <div className="muted">{c.phone}</div>}
          {c.contactPerson && <div className="muted">{c.contactPerson}</div>}
          {c.note && <div className="muted" style={{ whiteSpace: "pre-wrap" }}>{c.note}</div>}
        </div>
        <div className="card">
          <div className="card-head"><h2>Doklady</h2></div>
          {invs.length === 0 ? <Empty icon="invoice" title="Zatím žádné doklady" /> : (
            <table className="tbl"><tbody>
              {invs.map((i) => (
                <tr key={i.id} className="click" onClick={() => nav(i.status === "draft" ? { page: "invoice-edit", id: i.id } : { page: "invoice", id: i.id })}>
                  <td className="strong num">{i.number || "koncept"}</td>
                  <td className="muted num">{fmtDate(i.issueDate)}</td>
                  <td><StatusBadge status={viewStatus(db, i)} /></td>
                  <td className="right num strong">{money(invTotals(db, i).total, i.currency)}</td>
                </tr>
              ))}
            </tbody></table>
          )}
        </div>
      </div>
      {edit && <ContactModal contact={c} onClose={() => setEdit(false)} />}
      {del && <Confirm title="Smazat kontakt?" text="Vystavené doklady zůstanou zachované, jen ztratí vazbu na kontakt." confirm="Smazat" danger onClose={() => setDel(false)}
        onConfirm={() => { update((d) => { d.contacts = d.contacts.filter((x) => x.id !== id); for (const i of d.invoices) if (i.contactId === id) i.contactId = null; }); nav({ page: "contacts" }); }} />}
    </Page>
  );
}
