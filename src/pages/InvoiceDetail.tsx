import { useState } from "react";
import type { Invoice } from "../lib/types";
import { useDb } from "../lib/store";
import { invTotals, TYPE_LABEL, usesVat, viewStatus } from "../lib/calc";
import { docTitle, labels, paymentInfo } from "../lib/pdf";
import { fillTemplate, saveIsdoc, savePdf, sendInvoiceMail, smtpReady } from "../lib/docs";
import { cancelInvoice, deleteInvoice, markPaid, markUnpaid } from "../lib/actions";
import { fmtIban } from "../lib/bank";
import { backend } from "../lib/backend";
import { daysBetween, fmtDate, money, num, today } from "../lib/format";
import { Button, Confirm, Empty, Field, Icon, Input, Menu, Modal, NumInput, Page, StatusBadge, Textarea, useAction, useNav } from "../ui";

export default function InvoiceDetail({ id }: { id: string }) {
  const db = useDb();
  const nav = useNav();
  const { busy, run } = useAction();
  const inv = db.invoices.find((i) => i.id === id);
  const [pay, setPay] = useState(false);
  const [mail, setMail] = useState<"invoice" | "reminder" | null>(null);
  const [confirm, setConfirm] = useState<"delete" | "cancel" | null>(null);
  if (!inv) return <Page title="Faktura" back={() => nav({ page: "invoices" })}><Empty icon="invoice" title="Doklad nenalezen" /></Page>;

  const st = viewStatus(db, inv);
  const t = invTotals(db, inv);
  const d = daysBetween(today(), inv.dueDate);
  const related = inv.relatedId ? db.invoices.find((i) => i.id === inv.relatedId) : null;
  const children = db.invoices.filter((i) => i.relatedId === inv.id);

  return (
    <Page
      back={() => nav({ page: "invoices" })}
      title={<span className="row">{TYPE_LABEL[inv.type]} <span className="num">{inv.number}</span> <StatusBadge status={st} /></span>}
      actions={
        <>
          <Button icon="eye" disabled={busy === "open"} onClick={() => run("open", async () => backend.openPath(await savePdf(inv.id)))}>Otevřít PDF</Button>
          {inv.status !== "cancelled" && <Button icon="send" onClick={() => setMail(st === "overdue" && inv.sentAt ? "reminder" : "invoice")}>{st === "overdue" && inv.sentAt ? "Poslat upomínku" : "Odeslat e-mailem"}</Button>}
          {inv.status === "open" && <Button variant="accent" icon="check" onClick={() => setPay(true)}>Zaplaceno</Button>}
          <Menu items={[
            { label: "Upravit", icon: "edit", onClick: () => nav({ page: "invoice-edit", id: inv.id }), hidden: !!inv.imported },
            { label: "Duplikovat", icon: "copy", onClick: () => nav({ page: "invoice-edit", id: null, from: { duplicate: inv.id } }) },
            { label: "Vystavit fakturu ze zálohy", icon: "invoice", onClick: () => nav({ page: "invoice-edit", id: null, from: { proforma: inv.id } }), hidden: inv.type !== "proforma" || inv.status === "cancelled" },
            { label: "Vystavit opravný doklad", icon: "undo", onClick: () => nav({ page: "invoice-edit", id: null, from: { credit: inv.id } }), hidden: inv.type !== "invoice" },
            { label: "Zobrazit ve složce", icon: "folder", divider: true, onClick: () => run("reveal", async () => backend.reveal(await savePdf(inv.id))) },
            { label: "Export ISDOC", icon: "download", onClick: () => run("isdoc", async () => backend.reveal(await saveIsdoc(inv.id)), "ISDOC uložen vedle PDF"), hidden: !!inv.imported },
            { label: "Zrušit úhradu", icon: "undo", onClick: () => markUnpaid(inv.id), hidden: !inv.payments.length },
            { label: "Stornovat", icon: "x", divider: true, onClick: () => setConfirm("cancel"), hidden: inv.status === "cancelled" },
            { label: "Smazat", icon: "trash", danger: true, onClick: () => setConfirm("delete") },
          ]}><Button iconOnly icon="more" aria-label="Další akce" /></Menu>
        </>
      }
    >
      <div className="editor">
        {inv.imported ? (
          <div className="card">
            <Empty icon="file" title="Doklad načtený z PDF" text="Tahle faktura vznikla mimo Freekturoid. Appka z ní eviduje částku, data a odběratele, původní PDF nechává beze změny.">
              <Button icon="eye" onClick={() => inv.pdfPath && backend.openPath(inv.pdfPath)}>Otevřít původní PDF</Button>
            </Empty>
          </div>
        ) : (
          <Paper inv={inv} />
        )}
        <div className="col" style={{ gap: 14 }}>
          <div className="card pad col" style={{ gap: 10 }}>
            <h3>{t.paid > 0 && t.remaining > 0 ? "Zbývá uhradit" : inv.status === "paid" ? "Zaplaceno" : "K úhradě"}</h3>
            <div className="stat-value" style={{ marginTop: 0 }}>{money(inv.status === "paid" ? t.total : t.remaining, inv.currency)}</div>
            {inv.currency !== "CZK" && <div className="small muted">≈ {money(t.total * inv.exchangeRate)} (kurz {num(inv.exchangeRate)})</div>}
            <div className="muted">
              {inv.status === "paid" ? `Uhrazeno ${fmtDate(inv.payments[inv.payments.length - 1]?.date)}`
                : inv.status === "cancelled" ? "Doklad je stornovaný"
                : d < 0 ? `${-d} dní po splatnosti` : d === 0 ? "Splatná dnes" : `Splatná za ${d} dní (${fmtDate(inv.dueDate)})`}
            </div>
          </div>

          <div className="card pad col" style={{ gap: 9 }}>
            <h3>Odběratel</h3>
            <button className="link" style={{ textAlign: "left", fontSize: 14 }} onClick={() => inv.contactId && nav({ page: "contact", id: inv.contactId })}>{inv.client.name}</button>
            <div className="small muted selectable">{[inv.client.ico && `IČO ${inv.client.ico}`, inv.client.email].filter(Boolean).join(" · ")}</div>
          </div>

          <div className="card pad col" style={{ gap: 10 }}>
            <h3>Průběh</h3>
            <Step icon="file" text="Vystaveno" date={inv.issueDate} />
            {inv.sentAt && <Step icon="mail" text="Odesláno e-mailem" date={inv.sentAt} />}
            {inv.reminders.map((r, i) => <Step key={r} icon="alert" text={`${i + 1}. upomínka`} date={r} />)}
            {inv.payments.map((p) => <Step key={p.id} icon="check" green text={`${p.source === "bank" ? "Platba z banky" : "Úhrada"} ${money(p.amount, inv.currency)}`} date={p.date} />)}
            {inv.status === "open" && <Step icon="clock" text="Čeká na platbu" muted />}
          </div>

          {(related || children.length > 0 || inv.privateNote || inv.tags.length > 0) && (
            <div className="card pad col" style={{ gap: 9 }}>
              {related && <div>Navazuje na <button className="link" onClick={() => nav({ page: "invoice", id: related.id })}>{TYPE_LABEL[related.type].toLowerCase()} {related.number}</button></div>}
              {children.map((c) => <div key={c.id}>Související: <button className="link" onClick={() => nav({ page: "invoice", id: c.id })}>{TYPE_LABEL[c.type].toLowerCase()} {c.number || "(koncept)"}</button></div>)}
              {inv.tags.length > 0 && <div className="row wrap" style={{ gap: 5 }}>{inv.tags.map((x) => <span className="tag" key={x}>{x}</span>)}</div>}
              {inv.privateNote && <div className="muted selectable">{inv.privateNote}</div>}
            </div>
          )}
        </div>
      </div>

      {pay && <PayModal inv={inv} remaining={t.remaining} onClose={() => setPay(false)} />}
      {mail && <MailModal inv={inv} kind={mail} onClose={() => setMail(null)} />}
      {confirm === "delete" && <Confirm title="Smazat doklad?" text={inv.imported ? "Doklad zmizí z appky, původní PDF zůstane ve složce." : "Doklad zmizí z appky včetně vygenerovaného PDF."} confirm="Smazat" danger onConfirm={() => { deleteInvoice(inv.id); nav({ page: "invoices" }); }} onClose={() => setConfirm(null)} />}
      {confirm === "cancel" && <Confirm title="Stornovat doklad?" text="Stornovaný doklad zůstane v evidenci, ale nepočítá se do příjmů ani statistik." confirm="Stornovat" onConfirm={() => cancelInvoice(inv.id)} onClose={() => setConfirm(null)} />}
    </Page>
  );
}

function Step({ icon, text, date, green, muted }: { icon: string; text: string; date?: string; green?: boolean; muted?: boolean }) {
  return (
    <div className="row" style={{ opacity: muted ? 0.6 : 1 }}>
      <div className="empty-icon" style={{ width: 26, height: 26, borderRadius: 8, margin: 0, ...(green ? { background: "var(--green-bg)", color: "var(--green)" } : {}) }}><Icon name={icon} size={13} /></div>
      <div className="grow">{text}</div>
      {date && <div className="small muted num">{fmtDate(date.slice(0, 10))}</div>}
    </div>
  );
}

function PayModal({ inv, remaining, onClose }: { inv: Invoice; remaining: number; onClose: () => void }) {
  const [date, setDate] = useState(today());
  const [amount, setAmount] = useState(remaining);
  return (
    <Modal title={`Úhrada faktury ${inv.number}`} onClose={onClose} footer={<><Button onClick={onClose}>Zrušit</Button><Button variant="accent" icon="check" onClick={() => { markPaid(inv.id, date, amount); onClose(); }}>Zapsat úhradu</Button></>}>
      <div className="grid g2">
        <Field label="Datum úhrady"><Input type="date" value={date} onChange={(v) => v && setDate(v)} /></Field>
        <Field label={`Částka (${inv.currency})`} hint={amount < remaining ? "Zapíše se jako částečná úhrada." : undefined}><NumInput value={amount} onChange={setAmount} /></Field>
      </div>
    </Modal>
  );
}

function MailModal({ inv, kind, onClose }: { inv: Invoice; kind: "invoice" | "reminder"; onClose: () => void }) {
  const db = useDb();
  const nav = useNav();
  const { busy, run } = useAction();
  const [to, setTo] = useState(inv.client.email);
  const [subject, setSubject] = useState(fillTemplate(db, inv, kind === "invoice" ? db.templates.invoiceSubject : db.templates.reminderSubject));
  const [body, setBody] = useState(fillTemplate(db, inv, kind === "invoice" ? db.templates.invoiceBody : db.templates.reminderBody));
  const ready = smtpReady();
  return (
    <Modal wide title={kind === "invoice" ? "Odeslat fakturu" : "Poslat upomínku"} onClose={onClose}
      footer={<>
        <Button onClick={onClose}>Zrušit</Button>
        {ready
          ? <Button variant="accent" icon="send" disabled={busy === "send" || !to.trim()} onClick={() => run("send", async () => { await sendInvoiceMail(inv.id, kind, { to, subject, body }); onClose(); }, "E-mail odeslán")}>{busy === "send" ? "Odesílám…" : "Odeslat"}</Button>
          : <Button variant="primary" onClick={() => nav({ page: "settings" })}>Nastavit e-mail</Button>}
      </>}>
      {!ready && <div className="banner"><Icon name="info" /><span>Odesílání e-mailů ještě není nastavené. Stačí jednou vyplnit SMTP v Nastavení.</span></div>}
      <Field label="Komu"><Input value={to} onChange={setTo} placeholder="klient@firma.cz" /></Field>
      <Field label="Předmět"><Input value={subject} onChange={setSubject} /></Field>
      <Field label="Zpráva"><Textarea rows={9} value={body} onChange={setBody} /></Field>
      <div className="row small muted"><Icon name="file" size={14} /> V příloze půjde PDF faktury {inv.number}.</div>
    </Modal>
  );
}

/** Náhled dokladu v HTML – odpovídá rozložení generovaného PDF. */
export function Paper({ inv }: { inv: Invoice }) {
  const db = useDb();
  const l = labels(inv.language);
  const c = db.company;
  const vat = usesVat(db);
  const { acc, iban, t } = paymentInfo(db, inv);
  const m = (n: number) => money(n, inv.currency, { lang: inv.language });
  const party = (title: string, p: { name: string; street: string; zip: string; city: string; ico: string; dic: string }) => (
    <div style={{ flex: 1 }}>
      <div className="p-label" style={{ marginBottom: 7 }}>{title}</div>
      <div style={{ fontWeight: 700, fontSize: 14 }}>{p.name || "—"}</div>
      <div>{p.street}</div>
      <div>{[p.zip, p.city].filter(Boolean).join(" ")}</div>
      <div className="p-muted" style={{ marginTop: 6 }}>{p.ico && <div>{l.ico}: {p.ico}</div>}{p.dic && <div>{l.dic}: {p.dic}</div>}</div>
    </div>
  );
  const kv = (rows: [string, string][]) => (
    <table style={{ flex: 1, width: "auto" }}><tbody>{rows.map(([k, v]) => <tr key={k}><td className="p-muted" style={{ padding: "2px 14px 2px 0", width: 1, whiteSpace: "nowrap" }}>{k}</td><td style={{ fontWeight: 650 }}>{v}</td></tr>)}</tbody></table>
  );
  return (
    <div className="paper">
      <div className="row between" style={{ alignItems: "flex-start" }}>
        {c.logo ? <img src={c.logo} alt="" style={{ maxHeight: 60, maxWidth: 180 }} /> : <div style={{ fontSize: 18, fontWeight: 700, marginTop: 8 }}>{c.name}</div>}
        <div className="right"><div className="p-label">{docTitle(db, inv)}</div><div className="p-num">{inv.number || "—"}</div></div>
      </div>
      <div className="p-rule" style={{ background: c.accent }} />
      <div className="row" style={{ alignItems: "flex-start", gap: 30 }}>{party(l.supplier, c)}{party(l.customer, inv.client)}</div>
      <div className="row" style={{ alignItems: "flex-start", gap: 30, marginTop: 26 }}>
        {kv([[l.issued, fmtDate(inv.issueDate, inv.language)], ...(vat && inv.type !== "proforma" ? [[l.tax, fmtDate(inv.taxDate, inv.language)] as [string, string]] : []), [l.due, fmtDate(inv.dueDate, inv.language)], [l.method, l[inv.paymentMethod]]])}
        {inv.paymentMethod === "bank" && acc ? kv([...(acc.number ? [[l.account, acc.number] as [string, string]] : []), ...(iban ? [["IBAN", fmtIban(iban)] as [string, string]] : []), [l.vs, inv.vs || "—"]]) : <div style={{ flex: 1 }} />}
      </div>
      {inv.note && <div style={{ marginTop: 24, whiteSpace: "pre-wrap" }}>{inv.note}</div>}
      <table className="p-items" style={{ marginTop: 22 }}>
        <thead><tr><th>{l.item}</th><th>{l.qty}</th><th>{l.price}</th>{vat && <th>{l.vat}</th>}<th>{l.total}</th></tr></thead>
        <tbody>
          {inv.lines.map((ln) => (
            <tr key={ln.id}><td>{ln.name}</td><td className="p-muted">{num(ln.qty)} {ln.unit}</td><td className="p-muted">{m(ln.unitPrice)}</td>{vat && <td className="p-muted">{ln.vatRate} %</td>}<td>{m(Math.round(ln.qty * ln.unitPrice * 100) / 100)}</td></tr>
          ))}
        </tbody>
      </table>
      <div className="row" style={{ justifyContent: "flex-end", marginTop: 18 }}>
        <div style={{ width: 290 }}>
          {vat && <div className="row between" style={{ padding: "2px 16px" }}><span className="p-muted">{l.subtotal}</span><span>{m(t.subtotal)}</span></div>}
          {vat && t.byRate.map((r) => <div key={r.rate} className="row between" style={{ padding: "2px 16px" }}><span className="p-muted">{l.vatTotal} {r.rate} %</span><span>{m(r.vat)}</span></div>)}
          {t.paid > 0 && <div className="row between" style={{ padding: "2px 16px" }}><span className="p-muted">{l.paid}</span><span>{m(-t.paid)}</span></div>}
          <div className="p-total"><span>{t.paid > 0 ? l.remaining : l.toPay}</span><b>{m(t.remaining)}</b></div>
        </div>
      </div>
      {inv.footerNote && <div style={{ marginTop: 24, whiteSpace: "pre-wrap" }}>{inv.footerNote}</div>}
      <div className="p-muted" style={{ marginTop: 26, fontSize: 11 }}>{c.registration} {c.vatMode === "none" ? l.notPayer : c.vatMode === "identified" ? l.identified : ""}</div>
    </div>
  );
}
