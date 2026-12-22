import type { Contact, Db, DocType, Invoice, Recurring } from "./types";
import { backend, join } from "./backend";
import { invTotals, nextInvoiceNumber, vsFromNumber } from "./calc";
import { addDays, fmtDate, money, safeFileName, today, uid } from "./format";
import { getDb, getState, log, newLine, snapshot, track, update } from "./store";
import { invoicePdfBase64 } from "./pdf";
import { isdocXml } from "./isdoc";

export function draftInvoice(db: Db, type: DocType = "invoice", contact?: Contact | null): Invoice {
  const now = new Date().toISOString();
  const issue = today();
  const acc = db.bankAccounts.find((a) => a.isDefault) || db.bankAccounts[0];
  return {
    id: uid(), type, number: "", status: "draft",
    contactId: contact?.id ?? null,
    client: contact ? snapshot(contact) : { name: "", ico: "", dic: "", street: "", city: "", zip: "", country: "Česká republika", email: "" },
    issueDate: issue, taxDate: issue, dueDate: addDays(issue, contact?.dueDays ?? db.defaults.dueDays),
    currency: contact?.currency ?? db.defaults.currency, exchangeRate: 1,
    language: contact?.language ?? db.defaults.language,
    lines: [newLine(db)], note: db.defaults.note, footerNote: db.defaults.footerNote, privateNote: "",
    vs: "", orderNumber: "", bankAccountId: acc?.id ?? null, paymentMethod: "bank", tags: [], payments: [],
    relatedId: null, recurringId: null, sentAt: null, reminders: [], pdfPath: null, createdAt: now, updatedAt: now,
  };
}

/** Přidělí číslo a variabilní symbol a převede koncept na vystavený doklad. */
export function issue(db: Db, inv: Invoice) {
  if (!inv.number) inv.number = nextInvoiceNumber(db, inv.type, inv.issueDate);
  if (!inv.vs) inv.vs = vsFromNumber(inv.number);
  if (inv.status === "draft") inv.status = "open";
  if (inv.status === "open" && invTotals(db, inv).remaining <= 0 && inv.payments.length) inv.status = "paid";
  inv.updatedAt = new Date().toISOString();
}

export function duplicateOf(db: Db, src: Invoice, type: DocType = src.type): Invoice {
  const d = draftInvoice(db, type, db.contacts.find((c) => c.id === src.contactId));
  return {
    ...d,
    client: structuredClone(src.client), contactId: src.contactId, currency: src.currency, exchangeRate: src.exchangeRate,
    language: src.language, lines: src.lines.map((l) => ({ ...l, id: uid() })), note: src.note, footerNote: src.footerNote,
    tags: [...src.tags], bankAccountId: src.bankAccountId, paymentMethod: src.paymentMethod, orderNumber: src.orderNumber, reverseCharge: src.reverseCharge,
  };
}

export function creditNoteOf(db: Db, src: Invoice): Invoice {
  const d = duplicateOf(db, src, "credit");
  d.lines = d.lines.map((l) => ({ ...l, qty: -l.qty }));
  d.relatedId = src.id;
  return d;
}

/** Při vystavení faktury ze zálohy převezme úhrady a zálohovou fakturu uzavře. Koncept ji nechává být. */
export function settleProforma(db: Db, inv: Invoice) {
  const p = inv.type === "invoice" && inv.relatedId ? db.invoices.find((i) => i.id === inv.relatedId && i.type === "proforma" && i.status !== "cancelled") : null;
  if (!p) return;
  inv.payments = p.payments.map((x) => ({ ...x }));
  for (const m of db.movements) if (m.matchedInvoiceId === p.id) m.matchedInvoiceId = inv.id;
  p.payments = [];
  p.status = "cancelled";
  p.privateNote = `Vyúčtováno fakturou ${inv.number}. ${p.privateNote}`.trim();
}

/** Z uhrazené zálohové faktury vytvoří fakturu a převezme úhrady. */
export function invoiceFromProforma(db: Db, src: Invoice): Invoice {
  const d = duplicateOf(db, src, "invoice");
  d.relatedId = src.id;
  d.payments = src.payments.map((p) => ({ ...p, id: uid() }));
  return d;
}

export function pdfFileName(db: Db, inv: Invoice): string {
  const name = db.defaults.pdfNamePattern
    .replace("{cislo}", inv.number || "koncept")
    .replace("{klient}", inv.client.name)
    .replace("{datum}", inv.issueDate);
  return safeFileName(name) + ".pdf";
}

export function invoiceDir(db: Db, inv: Invoice): string | null {
  const dir = getState().local.dataDir;
  if (!dir) return null;
  return join(dir, inv.issueDate.slice(0, 4), db.defaults.invoiceSubfolder);
}

/** Vygeneruje PDF do složky příslušného roku a vrátí cestu. */
export const savePdf = (id: string): Promise<string> => track(() => writePdf(id));

async function writePdf(id: string): Promise<string> {
  const db = getDb();
  const inv = db.invoices.find((i) => i.id === id);
  if (!inv) throw new Error("Faktura nenalezena.");
  if (inv.imported && inv.pdfPath) return inv.pdfPath;
  const dir = invoiceDir(db, inv);
  if (!dir) throw new Error("Není nastavená hlavní složka.");
  const path = join(dir, pdfFileName(db, inv));
  const b64 = await invoicePdfBase64(db, inv);
  await backend.writeB64(path, b64);
  if (inv.pdfPath && inv.pdfPath !== path) await backend.remove(inv.pdfPath).catch(() => {});
  if (inv.pdfPath !== path) update((d) => { const i = d.invoices.find((x) => x.id === id); if (i) i.pdfPath = path; });
  return path;
}

export async function saveIsdoc(id: string): Promise<string> {
  const db = getDb();
  const inv = db.invoices.find((i) => i.id === id)!;
  const dir = invoiceDir(db, inv);
  if (!dir) throw new Error("Není nastavená hlavní složka.");
  const path = join(dir, pdfFileName(db, inv).replace(/\.pdf$/, ".isdoc"));
  await backend.writeText(path, isdocXml(db, inv));
  return path;
}

export function fillTemplate(db: Db, inv: Invoice, tpl: string): string {
  const t = invTotals(db, inv);
  const map: Record<string, string> = {
    cislo: inv.number, castka: money(t.remaining > 0 ? t.remaining : t.total, inv.currency), splatnost: fmtDate(inv.dueDate),
    klient: inv.client.name, ja: db.company.name, vs: inv.vs, vystaveno: fmtDate(inv.issueDate),
  };
  return tpl.replace(/\{(\w+)\}/g, (m, k) => map[k] ?? m);
}

export const smtpReady = () => {
  const s = getState().local.smtp;
  return !!(s.host && s.fromEmail);
};

export const sendInvoiceMail = (...args: Parameters<typeof sendMail>) => track(() => sendMail(...args));

async function sendMail(id: string, kind: "invoice" | "reminder" | "thanks", override?: { to?: string; subject?: string; body?: string }) {
  const db = getDb();
  const inv = db.invoices.find((i) => i.id === id);
  if (!inv) throw new Error("Faktura nenalezena.");
  const smtp = getState().local.smtp;
  if (!smtpReady()) throw new Error("Nejdřív nastav odesílání e-mailů v Nastavení → E-mail.");
  const to = (override?.to ?? inv.client.email).split(/[,;]/).map((s) => s.trim()).filter(Boolean);
  if (!to.length) throw new Error("Odběratel nemá vyplněný e-mail.");
  const tp = db.templates;
  const subject = override?.subject ?? fillTemplate(db, inv, kind === "invoice" ? tp.invoiceSubject : kind === "reminder" ? tp.reminderSubject : tp.thanksSubject);
  const body = override?.body ?? fillTemplate(db, inv, kind === "invoice" ? tp.invoiceBody : kind === "reminder" ? tp.reminderBody : tp.thanksBody);
  const attachments = kind === "thanks" ? [] : [{ path: await savePdf(id), name: pdfFileName(db, inv) }];
  await backend.sendEmail({
    host: smtp.host, port: smtp.port, username: smtp.username, password: smtp.password, security: smtp.security,
    fromName: smtp.fromName || db.company.name, fromEmail: smtp.fromEmail, to, bcc: smtp.bccSelf ? [smtp.fromEmail] : [],
    subject, body, attachments,
  });
  update((d) => {
    const i = d.invoices.find((x) => x.id === id);
    if (!i) return;
    const now = new Date().toISOString();
    if (kind === "invoice") i.sentAt = now;
    if (kind === "reminder") i.reminders.push(now);
    log(d, kind === "invoice" ? `Faktura ${i.number} odeslána na ${to.join(", ")}` : kind === "reminder" ? `Upomínka k faktuře ${i.number} odeslána` : `Poděkování za úhradu ${i.number} odesláno`, "mail");
  });
}

export function invoiceFromRecurring(db: Db, r: Recurring, date: string): Invoice {
  const contact = db.contacts.find((c) => c.id === r.contactId) || null;
  const inv = draftInvoice(db, "invoice", contact);
  inv.issueDate = date;
  inv.taxDate = date;
  inv.dueDate = addDays(date, r.dueDays);
  inv.currency = r.currency;
  inv.lines = r.lines.map((l) => ({ ...l, id: uid() }));
  inv.note = r.note;
  inv.recurringId = r.id;
  return inv;
}
