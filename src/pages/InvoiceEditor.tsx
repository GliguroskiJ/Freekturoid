import { useEffect, useMemo, useRef, useState } from "react";
import type { Contact, Invoice, Line } from "../lib/types";
import { getDb, newContact, newLine, snapshot, update, useDb } from "../lib/store";
import { creditNoteOf, draftInvoice, duplicateOf, invoiceFromProforma, issue, savePdf, settleProforma } from "../lib/docs";
import { lineTotal, nextInvoiceNumber, totals, TYPE_LABEL, usesVat } from "../lib/calc";
import { aresByIco, aresSearch, contactFields, cnbRate, type AresSubject } from "../lib/lookup";
import { isCompany } from "../lib/entity";
import { pausalState } from "../lib/pausal";
import { addDays, daysBetween, money, uid } from "../lib/format";
import { PaperFit } from "../ui/Paper";
import { Button, Field, Icon, Input, NumInput, Page, Select, Setting, Switch, Textarea, useAction, useNav, useToast, type Route } from "../ui";

type From = Extract<Route, { page: "invoice-edit" }>["from"];

function initial(id: string | null, from: From): Invoice {
  const db = getDb();
  if (id) return structuredClone(db.invoices.find((i) => i.id === id)!);
  const src = (x?: string) => db.invoices.find((i) => i.id === x);
  if (from?.duplicate && src(from.duplicate)) return duplicateOf(db, src(from.duplicate)!);
  if (from?.credit && src(from.credit)) return creditNoteOf(db, src(from.credit)!);
  if (from?.proforma && src(from.proforma)) return invoiceFromProforma(db, src(from.proforma)!);
  return draftInvoice(db, from?.type || "invoice", db.contacts.find((c) => c.id === from?.contact));
}

export default function InvoiceEditor({ id, from }: { id: string | null; from?: From }) {
  const db = useDb();
  const nav = useNav();
  const toast = useToast();
  const { busy, run } = useAction();
  const [inv, setInv] = useState<Invoice>(() => initial(id, from));
  const [editClient, setEditClient] = useState(false);
  const [preview, setPreview] = useState(true);
  const payer = usesVat(db);
  const vat = payer && !inv.reverseCharge;
  const t = totals(inv, payer);
  const set = <K extends keyof Invoice>(k: K, v: Invoice[K]) => setInv((p) => ({ ...p, [k]: v }));
  const setLine = (lid: string, patch: Partial<Line>) => setInv((p) => ({ ...p, lines: p.lines.map((l) => (l.id === lid ? { ...l, ...patch } : l)) }));
  const isNew = !db.invoices.some((i) => i.id === inv.id);
  const issued = inv.status !== "draft";
  const dueDays = daysBetween(inv.issueDate, inv.dueDate);
  const placeholderNumber = useMemo(() => nextInvoiceNumber(db, inv.type, inv.issueDate), [db, inv.type, inv.issueDate]);

  // kurz ČNB při změně měny nebo data
  useEffect(() => {
    if (inv.currency === "CZK") { if (inv.exchangeRate !== 1) set("exchangeRate", 1); return; }
    let live = true;
    cnbRate(inv.currency, inv.taxDate).then((r) => live && set("exchangeRate", r)).catch(() => {});
    return () => { live = false; };
  }, [inv.currency, inv.taxDate]);

  const pickContact = (c: Contact) => {
    setInv((p) => ({
      ...p, contactId: c.id, client: snapshot(c),
      dueDate: addDays(p.issueDate, c.dueDays ?? db.defaults.dueDays),
      currency: c.currency ?? p.currency, language: c.language ?? p.language,
    }));
  };

  const persist = (doIssue: boolean) =>
    run(doIssue ? "issue" : "draft", async () => {
      if (doIssue) {
        if (!inv.client.name.trim()) throw new Error("Vyber nebo vyplň odběratele.");
        if (!inv.lines.some((l) => l.name.trim())) throw new Error("Přidej aspoň jednu položku s názvem.");
        if (t.total === 0) throw new Error("Faktura má nulovou částku. Doplň cenu položek.");
        if (inv.number && db.invoices.some((i) => i.id !== inv.id && i.type === inv.type && i.number === inv.number)) throw new Error(`Číslo ${inv.number} už existuje.`);
      }
      const clean: Invoice = { ...inv, lines: inv.lines.filter((l) => l.name.trim() || l.unitPrice), updatedAt: new Date().toISOString() };
      update((d) => {
        if (doIssue) {
          if (clean.status === "draft") {
            if (!clean.number) clean.number = nextInvoiceNumber(d, clean.type, clean.issueDate);
            settleProforma(d, clean);
          }
          issue(d, clean);
        }
        const idx = d.invoices.findIndex((i) => i.id === clean.id);
        if (idx >= 0) d.invoices[idx] = clean; else d.invoices.push(clean);
      });
      if (doIssue) {
        await savePdf(clean.id).catch((e) => toast(`PDF se nepodařilo uložit: ${e}`, "error"));
        nav({ page: "invoice", id: clean.id });
      } else {
        toast("Koncept uložen");
        nav({ page: "invoices" });
      }
    });

  const previewNumber = inv.number || placeholderNumber;
  const previewInv = useMemo(() => ({ ...inv, number: previewNumber, vs: inv.vs || previewNumber.replace(/\D/g, "").slice(0, 10) }), [inv, previewNumber]);

  const projected = db.pausal.enabled && inv.type !== "proforma" ? pausalState(db, Number(inv.issueDate.slice(0, 4))) : null;
  const addCzk = t.total * inv.exchangeRate;

  return (
    <Page
      back={() => nav(id && issued ? { page: "invoice", id } : { page: "invoices" })}
      title={`${isNew ? "Nová" : "Úprava"}: ${TYPE_LABEL[inv.type].toLowerCase()}`}
      actions={
        <>
          <Button variant="ghost" icon="eye" onClick={() => setPreview(!preview)}>{preview ? "Skrýt náhled" : "Náhled"}</Button>
          {!issued && <Button onClick={() => persist(false)} loading={busy === "draft"} disabled={!!busy}>Uložit koncept</Button>}
          <Button variant="accent" icon="check" onClick={() => persist(true)} loading={busy === "issue"} disabled={!!busy}>{issued ? "Uložit změny" : "Vystavit"}</Button>
        </>
      }
    >
      <div className={`editor ${preview ? "with-preview" : "solo"}`}>
        <div className="col" style={{ gap: 14 }}>
          <div className="card pad col" style={{ gap: 14 }}>
            <div className="row between">
              <h3>Odběratel</h3>
              {inv.client.name && <button className="link small" onClick={() => setEditClient(!editClient)}>{editClient ? "Skrýt údaje" : "Upravit údaje na dokladu"}</button>}
            </div>
            <ClientPicker value={inv.client.name} onPick={pickContact} onText={(name) => setInv((p) => ({ ...p, contactId: null, client: { ...p.client, name } }))} />
            {inv.client.name && !editClient && (
              <div className="muted small selectable">
                {[inv.client.street, [inv.client.zip, inv.client.city].filter(Boolean).join(" "), inv.client.ico && `IČO ${inv.client.ico}`, inv.client.dic && `DIČ ${inv.client.dic}`, inv.client.email].filter(Boolean).join(" · ") || "Bez adresy"}
              </div>
            )}
            {editClient && (
              <div className="grid g4">
                {(["street", "zip", "city", "country", "ico", "dic", "email"] as const).map((k) => (
                  <Field key={k} label={{ street: "Ulice", zip: "PSČ", city: "Město", country: "Země", ico: "IČO", dic: "DIČ", email: "E-mail" }[k]} className={k === "street" || k === "email" ? "span2" : ""}>
                    <Input value={inv.client[k]} onChange={(v) => setInv((p) => ({ ...p, client: { ...p.client, [k]: v } }))} />
                  </Field>
                ))}
              </div>
            )}
          </div>

          <div className="card pad col" style={{ gap: 12 }}>
            <h3>Údaje dokladu</h3>
            <div className="grid g3">
            <Field label="Číslo dokladu" hint={!inv.number ? "Přidělí se při vystavení" : undefined}>
              <Input className="num" value={inv.number} placeholder={placeholderNumber} onChange={(v) => set("number", v.trim())} />
            </Field>
            <Field label="Datum vystavení"><Input type="date" value={inv.issueDate} onChange={(v) => v && setInv((p) => ({ ...p, issueDate: v, taxDate: p.taxDate === p.issueDate ? v : p.taxDate, dueDate: addDays(v, Math.max(0, dueDays)) }))} /></Field>
            {payer && <Field label="Datum zdan. plnění"><Input type="date" value={inv.taxDate} onChange={(v) => v && set("taxDate", v)} /></Field>}
            <Field label="Splatnost">
              <Select value={[0, 7, 10, 14, 21, 30, 45, 60].includes(dueDays) ? dueDays : -1} onChange={(d) => d >= 0 && set("dueDate", addDays(inv.issueDate, d))}
                  options={[...[0, 7, 10, 14, 21, 30, 45, 60].map((d) => ({ value: d, label: d === 0 ? "Ihned" : `${d} dní` })), { value: -1, label: "Vlastní" }]} />
              </Field>
              <Field label="Datum splatnosti"><Input type="date" value={inv.dueDate} onChange={(v) => v && set("dueDate", v)} /></Field>
              <Field label="Měna"><Select value={inv.currency} onChange={(v) => set("currency", v)} options={["CZK", "EUR", "USD", "GBP", "PLN", "CHF"].map((c) => ({ value: c, label: c }))} /></Field>
              <Field label="Úhrada"><Select value={inv.paymentMethod} onChange={(v) => set("paymentMethod", v)} options={[{ value: "bank", label: "Převodem" }, { value: "cash", label: "Hotově" }, { value: "card", label: "Kartou" }]} /></Field>
            {inv.currency !== "CZK" && <Field label={`Kurz ČNB (1 ${inv.currency} v Kč)`}><NumInput value={inv.exchangeRate} onChange={(n) => set("exchangeRate", n)} /></Field>}
            {db.bankAccounts.length > 1 && inv.paymentMethod === "bank" && (
              <Field label="Bankovní účet"><Select value={inv.bankAccountId || ""} onChange={(v) => set("bankAccountId", v)} options={db.bankAccounts.map((a) => ({ value: a.id, label: `${a.name} · ${a.number || a.iban}` }))} /></Field>
            )}
            <Field label="Variabilní symbol" hint={!inv.vs ? "Doplní se z čísla dokladu" : undefined}><Input className="num" value={inv.vs} onChange={(v) => set("vs", v.replace(/\D/g, "").slice(0, 10))} /></Field>
            </div>
          </div>

          <div className="card pad col" style={{ gap: 12 }}>
            <h3>Položky</h3>
            <Field><Textarea rows={1} value={inv.note} onChange={(v) => set("note", v)} placeholder={`Text před položkami, např. ${isCompany(db) ? "Fakturujeme" : "Fakturuji"} vám za následující služby`} /></Field>
            <table className="lines">
              <thead>
                <tr>
                  <th>Název</th>
                  <th style={{ width: 78 }} className="right">Množství</th>
                  <th style={{ width: 62 }}>MJ</th>
                  <th style={{ width: 118 }} className="right">Cena za MJ</th>
                  {vat && <th style={{ width: 70 }} className="right">DPH %</th>}
                  <th style={{ width: 118 }} className="right">Celkem</th>
                  <th style={{ width: 30 }} />
                </tr>
              </thead>
              <tbody>
                {inv.lines.map((l) => (
                  <tr key={l.id}>
                    <td>
                      <Input bare value={l.name} list="cenik" placeholder="Co fakturuješ" onChange={(v) => {
                        const item = db.items.find((x) => x.name === v);
                        setLine(l.id, item ? { name: v, unit: item.unit, unitPrice: item.unitPrice, vatRate: payer ? item.vatRate : 0 } : { name: v });
                      }} />
                    </td>
                    <td><NumInput bare value={l.qty} onChange={(n) => setLine(l.id, { qty: n })} /></td>
                    <td><Input bare value={l.unit} onChange={(v) => setLine(l.id, { unit: v })} /></td>
                    <td><NumInput bare value={l.unitPrice} onChange={(n) => setLine(l.id, { unitPrice: n })} placeholder="0" /></td>
                    {vat && <td><NumInput bare value={l.vatRate} onChange={(n) => setLine(l.id, { vatRate: n })} /></td>}
                    <td className="right num" style={{ padding: "9px 8px", fontWeight: 600 }}>{money(lineTotal(l), inv.currency)}</td>
                    <td><Button variant="ghost" iconOnly sm icon="x" aria-label="Odebrat" onClick={() => setInv((p) => ({ ...p, lines: p.lines.length > 1 ? p.lines.filter((x) => x.id !== l.id) : p.lines }))} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <datalist id="cenik">{db.items.map((i) => <option key={i.id} value={i.name} />)}</datalist>
            <div><Button sm icon="plus" onClick={() => setInv((p) => ({ ...p, lines: [...p.lines, { ...newLine(db), id: uid() }] }))}>Přidat položku</Button></div>
            <Field label="Poznámka pod položkami"><Textarea rows={2} value={inv.footerNote} onChange={(v) => set("footerNote", v)} placeholder="Nepovinné" /></Field>
          </div>

          <div className="card pad col" style={{ gap: 14 }}>
            <h3>Další údaje</h3>
            <div className="grid g3">
              <Field label="Objednávka č."><Input value={inv.orderNumber} onChange={(v) => set("orderNumber", v)} /></Field>
              <Field label="Štítky" hint="Odděl čárkou"><Input value={inv.tags.join(", ")} onChange={(v) => set("tags", v.split(",").map((s) => s.trim()).filter(Boolean))} /></Field>
              <Field label="Jazyk dokladu"><Select value={inv.language} onChange={(v) => set("language", v)} options={[{ value: "cs", label: "Čeština" }, { value: "en", label: "Angličtina" }]} /></Field>
            </div>
            {(payer || db.company.vatMode === "identified") && (
              <Setting title="Přenesená daňová povinnost" desc="Faktura bez DPH s textem „Daň odvede zákazník“. Typicky služby pro firmu z EU."><Switch on={!!inv.reverseCharge} onChange={(v) => set("reverseCharge", v)} /></Setting>
            )}
            <Field label="Soukromá poznámka" hint="Na faktuře se netiskne."><Textarea rows={1} value={inv.privateNote} onChange={(v) => set("privateNote", v)} /></Field>
          </div>

          <div className="card pad">
            {vat && (
              <>
                <div className="sum-row"><span className="muted">Bez DPH</span><span className="num">{money(t.subtotal, inv.currency)}</span></div>
                {t.byRate.filter((r) => r.rate > 0).map((r) => <div className="sum-row" key={r.rate}><span className="muted">DPH {r.rate} %</span><span className="num">{money(r.vat, inv.currency)}</span></div>)}
              </>
            )}
            {t.paid > 0 && <div className="sum-row"><span className="muted">Uhrazeno zálohou</span><span className="num">{money(-t.paid, inv.currency)}</span></div>}
            <div className="sum-total"><span>Celkem k úhradě</span><b className="num">{money(t.remaining, inv.currency)}</b></div>
            {inv.currency !== "CZK" && <div className="small muted right" style={{ marginTop: 6 }}>≈ {money(addCzk)}</div>}
            {projected && !issued && addCzk > 0 && (
              <div className={`banner ${projected.income + projected.pending + addCzk > projected.limit ? "red" : "blue"}`} style={{ marginTop: 12, fontSize: 12.5 }}>
                <Icon name="shield" />
                <span>
                  {projected.income + projected.pending + addCzk > projected.limit
                    ? `Touhle fakturou překročíš limit ${projected.band}. pásma paušálu.`
                    : `Po úhradě budeš na ${Math.round(((projected.income + projected.pending + addCzk) / projected.limit) * 100)} % limitu ${projected.band}. pásma.`}
                </span>
              </div>
            )}
          </div>
        </div>

        {preview && (
          <div className="preview-col">
            <div className="row between small muted" style={{ marginBottom: 8 }}><span>Náhled dokladu</span><span>Mění se, jak píšeš</span></div>
            <PaperFit inv={previewInv} />
          </div>
        )}
      </div>
    </Page>
  );
}

function ClientPicker({ value, onPick, onText }: { value: string; onPick: (c: Contact) => void; onText: (name: string) => void }) {
  const db = useDb();
  const [open, setOpen] = useState(false);
  const [ares, setAres] = useState<AresSubject[]>([]);
  const [loading, setLoading] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const q = value.trim().toLowerCase();
  const local = db.contacts.filter((c) => c.type !== "supplier" && (!q || `${c.name} ${c.ico}`.toLowerCase().includes(q))).slice(0, 6);

  useEffect(() => {
    if (!open || q.length < 3) { setAres([]); return; }
    setLoading(true);
    const h = setTimeout(async () => {
      try {
        const r = /^\d{8}$/.test(q) ? await aresByIco(q).then((a) => (a ? [a] : [])) : await aresSearch(value.trim());
        setAres(r.filter((a) => !db.contacts.some((c) => c.ico === a.ico)).slice(0, 5));
      } catch { setAres([]); }
      setLoading(false);
    }, 350);
    return () => clearTimeout(h);
  }, [q, open]);

  useEffect(() => {
    const h = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("mousedown", h);
    return () => window.removeEventListener("mousedown", h);
  }, []);

  const fromAres = (a: AresSubject) => {
    const c: Contact = { ...newContact(), ...contactFields(a) };
    update((d) => { d.contacts.push(c); });
    onPick(c);
    setOpen(false);
  };

  return (
    <div style={{ position: "relative" }} ref={ref}>
      <Input value={value} placeholder="Začni psát název nebo IČO…" onChange={(v) => { onText(v); setOpen(true); }} onFocus={() => setOpen(true)} style={{ height: 40, fontSize: 15, fontWeight: 600 }} />
      {open && (local.length > 0 || ares.length > 0 || loading) && (
        <div className="suggest">
          {local.map((c) => (
            <button key={c.id} onClick={() => { onPick(c); setOpen(false); }}>
              <b>{c.name}</b>
              <small>{[c.ico && `IČO ${c.ico}`, c.city].filter(Boolean).join(" · ") || "Kontakt"}</small>
            </button>
          ))}
          {ares.length > 0 && <div className="nav-label" style={{ paddingTop: 8 }}>Z rejstříku ARES</div>}
          {ares.map((a) => (
            <button key={a.ico} onClick={() => fromAres(a)}>
              <b>{a.name}</b>
              <small>IČO {a.ico} · {a.street}, {a.city}</small>
            </button>
          ))}
          {loading && !ares.length && <div className="small muted" style={{ padding: "6px 10px" }}>Hledám v ARES…</div>}
        </div>
      )}
    </div>
  );
}
