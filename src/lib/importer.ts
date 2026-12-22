import type { Db, Invoice } from "./types";
import { backend, basename, type Entry } from "./backend";
import { parseAmount } from "./bankmail";
import { aresByIco } from "./lookup";
import { round2, toISO, today, uid } from "./format";
import { draftInvoice } from "./docs";
import { usesVat, vatFromGross, vsFromNumber } from "./calc";

export interface Candidate {
  path: string;
  file: string;
  year: number;
  number: string;
  issueDate: string;
  dueDate: string;
  amount: number;
  /** Sazba DPH obsažená v částce (u neplátce 0). */
  vatRate: number;
  clientName: string;
  clientIco: string;
  description: string;
  paid: boolean;
  include: boolean;
  note: string;
}

const DATE = /(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4})/;
const iso = (m: RegExpExecArray) => `${m[3]}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}`;

function dateNear(text: string, label: RegExp): string | null {
  const m = label.exec(text);
  if (!m) return null;
  const end = m.index + m[0].length;
  const lineEnd = text.indexOf("\n", end);
  const sameAfter = DATE.exec(text.slice(end, lineEnd < 0 ? end + 40 : lineEnd));
  if (sameAfter) return iso(sameAfter);
  const lineStart = text.lastIndexOf("\n", m.index) + 1;
  const before = [...text.slice(lineStart, m.index).matchAll(new RegExp(DATE, "g"))];
  if (before.length) return iso(before[before.length - 1] as RegExpExecArray);
  const after = DATE.exec(text.slice(end, end + 60));
  return after ? iso(after) : null;
}

export function validIco(ico: string): boolean {
  if (!/^\d{8}$/.test(ico)) return false;
  let s = 0;
  for (let i = 0; i < 7; i++) s += Number(ico[i]) * (8 - i);
  return (11 - (s % 11)) % 10 === Number(ico[7]);
}

/** Vytěží údaje z textu faktury v PDF. */
export function parseInvoiceText(text: string, fileName: string, ownIco: string) {
  const flat = text.replace(/[\u00a0\u202f]/g, " ");
  const amounts = [...flat.matchAll(/(\d[\d .,]*\d|\d)\s?Kč/g)].map((m) => ({ v: parseAmount(m[1]!), i: m.index! }));
  let amount = 0;
  const key = /(celkem\s*(k\s*úhradě|zaplaťte)?|k\s*úhradě)/gi;
  let k: RegExpExecArray | null;
  while ((k = key.exec(flat))) {
    const near = amounts.filter((a) => Math.abs(a.i - k!.index) < 80 && a.v > 0);
    if (near.length) amount = Math.max(amount, ...near.map((a) => a.v));
  }
  if (!amount && amounts.length) amount = Math.max(...amounts.map((a) => a.v));

  const issue = dateNear(flat, /datum\s*vystavení/i) || (DATE.exec(flat) ? iso(DATE.exec(flat)!) : null);
  const due = dateNear(flat, /(datum\s*)?splatnost[i]?/i);
  const fileDigits = /(\d{6,10})(?!.*\d{6,})/.exec(fileName.replace(/\.pdf$/i, ""))?.[1];
  const number = /faktura\s*(?:číslo:?\s*)?(\d{5,10})/i.exec(flat)?.[1] || fileDigits || fileName.replace(/\.pdf$/i, "");
  const icos = [...new Set([...flat.matchAll(/\b(\d{8})\b/g)].map((m) => m[1]!))].filter((x) => validIco(x) && x !== ownIco && x !== number);
  let desc = "";
  const fm = /fakturuji\s*v[aá]m\s*za\s*(?:následující\s*služby)?[ \t]*([^\n]*)/i.exec(flat);
  if (fm) {
    desc = fm[1]!.trim();
    if (!desc) {
      const rest = flat.slice(fm.index + fm[0].length).split("\n").map((l) => l.trim()).filter((l) => l && !/^(cena|položka|popis)$/i.test(l));
      desc = rest[0] || "";
    }
    desc = desc.replace(/\s*\d[\d .,]*\s?Kč\s*$/i, "").trim().slice(0, 140);
  }
  return { amount, issueDate: issue, dueDate: due, number, icos, description: desc };
}

/** Sazba DPH podle textu faktury. Přenesená daňová povinnost je bez daně. */
export function guessVatRate(text: string, fallback: number): number {
  if (/daň odvede zákazník|reverse charge/i.test(text)) return 0;
  const has = (r: number) => new RegExp(`(?:^|\\D)${r}\\s?%`).test(text);
  return has(21) ? 21 : has(12) ? 12 : fallback;
}

export interface ScanResult {
  candidates: Candidate[];
  skipped: number;
}

/** Projde složky roků a najde faktury v PDF, které appka ještě nezná. */
export async function scanFolder(db: Db, dataDir: string, onProgress?: (done: number, total: number) => void): Promise<ScanResult> {
  const entries = await backend.list(dataDir, 3);
  const known = new Set(db.invoices.map((i) => i.pdfPath).filter(Boolean));
  const knownNumbers = new Set(db.invoices.map((i) => i.number));
  const pdfs: (Entry & { year: number })[] = [];
  for (const e of entries) {
    if (e.isDir || !/\.pdf$/i.test(e.name)) continue;
    const rel = e.path.slice(dataDir.length).replace(/^[\\/]/, "");
    const year = Number(/^(\d{4})[\\/]/.exec(rel)?.[1]);
    if (!year || known.has(e.path)) continue;
    pdfs.push({ ...e, year });
  }
  const names = new Map<string, string>();
  const out: Candidate[] = [];
  let skipped = 0;
  let done = 0;
  for (const p of pdfs) {
    onProgress?.(done++, pdfs.length);
    let text = "";
    try {
      text = await backend.pdfText(p.path);
    } catch {
      /* neparsovatelné PDF */
    }
    const r = parseInvoiceText(text, p.name, db.company.ico);
    // vydaná faktura musí obsahovat moje IČO a být očíslovaná
    const mine = !db.company.ico || text.includes(db.company.ico);
    if (!mine || !/\d{5,}/.test(r.number) || knownNumbers.has(r.number)) {
      skipped++;
      continue;
    }
    let clientName = "";
    const ico = r.icos[0] || "";
    if (ico) {
      if (!names.has(ico)) {
        const c = db.contacts.find((x) => x.ico === ico);
        names.set(ico, c?.name || (await aresByIco(ico).then((a) => a?.name || "").catch(() => "")));
      }
      clientName = names.get(ico) || "";
    }
    const issueDate = r.issueDate || toISO(new Date(p.modified));
    const dueDate = r.dueDate && r.dueDate >= issueDate ? r.dueDate : issueDate;
    out.push({
      path: p.path, file: basename(p.path), year: p.year, number: r.number, issueDate, dueDate, amount: r.amount, vatRate: usesVat(db) ? guessVatRate(text, db.defaults.vatRate) : 0,
      clientName, clientIco: ico, description: r.description, paid: dueDate < today(), include: r.amount > 0,
      note: r.amount > 0 ? "" : "Částku se nepodařilo přečíst",
    });
  }
  onProgress?.(pdfs.length, pdfs.length);
  // duplicitní čísla (např. „20250009 2.pdf“) – ponechat jen první
  const seen = new Set<string>();
  for (const c of out.sort((a, b) => (a.number < b.number ? -1 : 1))) {
    if (seen.has(c.number)) { c.include = false; c.note = "Duplicitní číslo"; }
    seen.add(c.number);
  }
  return { candidates: out, skipped };
}

/** Převede potvrzené kandidáty na faktury (PDF zůstává původní). Mění db. */
export async function importCandidates(db: Db, list: Candidate[]): Promise<number> {
  let n = 0;
  for (const c of list) {
    if (!c.include || db.invoices.some((i) => i.number === c.number)) continue;
    let contact = c.clientIco ? db.contacts.find((x) => x.ico === c.clientIco) : db.contacts.find((x) => x.name === c.clientName);
    if (!contact && (c.clientIco || c.clientName)) {
      const a = c.clientIco ? await aresByIco(c.clientIco).catch(() => null) : null;
      contact = {
        id: uid(), name: a?.name || c.clientName || c.clientIco, ico: c.clientIco, dic: a?.dic || "", street: a?.street || "",
        city: a?.city || "", zip: a?.zip || "", country: a?.country || "Česká republika", email: "", phone: "", web: "",
        contactPerson: "", note: "", dueDays: null, currency: null, language: null, type: "customer", remindersEnabled: true,
        createdAt: new Date().toISOString(),
      };
      db.contacts.push(contact);
    }
    const inv: Invoice = draftInvoice(db, "invoice", contact || null);
    Object.assign(inv, {
      number: c.number, vs: vsFromNumber(c.number), status: c.paid ? "paid" : "open", issueDate: c.issueDate, taxDate: c.issueDate,
      dueDate: c.dueDate, note: "", footerNote: "", imported: true, pdfPath: c.path,
      lines: [{ id: uid(), name: c.description || "Služby dle faktury", qty: 1, unit: "", unitPrice: round2(c.amount - vatFromGross(c.amount, c.vatRate)), vatRate: c.vatRate }],
      payments: c.paid ? [{ id: uid(), date: c.dueDate, amount: c.amount, source: "manual" }] : [],
    } satisfies Partial<Invoice>);
    if (!contact) inv.client.name = c.clientName || "Neznámý odběratel";
    db.invoices.push(inv);
    n++;
  }
  return n;
}
