import type { Db, Invoice, Lang } from "./types";
import { totals, usesVat } from "./calc";
import { fmtDate, money, num } from "./format";
import { czIban, fmtIban, spayd } from "./bank";
import fontRegular from "@ibm/plex-sans/fonts/complete/woff/IBMPlexSans-Regular.woff?url";
import fontBold from "@ibm/plex-sans/fonts/complete/woff/IBMPlexSans-Bold.woff?url";
import fontItalic from "@ibm/plex-sans/fonts/complete/woff/IBMPlexSans-Italic.woff?url";

const L = {
  cs: {
    invoice: "Faktura", proforma: "Zálohová faktura", credit: "Opravný daňový doklad", creditNoVat: "Opravný doklad",
    taxDoc: "Faktura – daňový doklad", supplier: "Dodavatel", customer: "Odběratel", ico: "IČO", dic: "DIČ",
    issued: "Datum vystavení", tax: "Datum zdan. plnění", due: "Datum splatnosti", method: "Způsob platby",
    bank: "Převodem", cash: "Hotově", card: "Kartou", account: "Bankovní účet", vs: "Variabilní symbol",
    item: "Položka", qty: "Množství", price: "Cena za MJ", vat: "DPH", total: "Celkem", base: "Základ", amount: "Cena",
    subtotal: "Celkem bez DPH", vatTotal: "DPH", toPay: "Celkem k úhradě", paid: "Uhrazeno", remaining: "Zbývá uhradit",
    notPayer: "Neplátce DPH", identified: "Identifikovaná osoba k DPH", qr: "QR Platba", order: "Objednávka",
    alreadyPaid: "Neplaťte, již uhrazeno.", page: "Strana", rate: "Kurz", proformaNote: "Toto není daňový doklad.",
    creditRef: "Opravný doklad k faktuře", reverse: "Daň odvede zákazník.",
  },
  en: {
    invoice: "Invoice", proforma: "Proforma invoice", credit: "Credit note", creditNoVat: "Credit note",
    taxDoc: "Invoice – tax document", supplier: "Supplier", customer: "Bill to", ico: "Reg. No.", dic: "VAT No.",
    issued: "Issue date", tax: "Taxable supply date", due: "Due date", method: "Payment method",
    bank: "Bank transfer", cash: "Cash", card: "Card", account: "Account No.", vs: "Reference",
    item: "Description", qty: "Qty", price: "Unit price", vat: "VAT", total: "Total", base: "Net", amount: "Amount",
    subtotal: "Subtotal", vatTotal: "VAT", toPay: "Total due", paid: "Paid", remaining: "Balance due",
    notPayer: "Not a VAT payer", identified: "Identified person for VAT", qr: "QR payment", order: "Order",
    alreadyPaid: "Do not pay, already settled.", page: "Page", rate: "Exchange rate", proformaNote: "This is not a tax document.",
    creditRef: "Credit note for invoice", reverse: "Reverse charge: VAT to be accounted for by the recipient.",
  },
} as const;

export const labels = (lang: Lang) => L[lang];

export function docTitle(db: Db, inv: Invoice): string {
  const l = L[inv.language];
  if (inv.type === "proforma") return l.proforma;
  if (inv.type === "credit") return usesVat(db) ? l.credit : l.creditNoVat;
  return usesVat(db) ? l.taxDoc : l.invoice;
}

export function paymentInfo(db: Db, inv: Invoice) {
  const acc = db.bankAccounts.find((a) => a.id === inv.bankAccountId) || db.bankAccounts.find((a) => a.isDefault) || db.bankAccounts[0];
  const t = totals(inv, usesVat(db));
  const iban = acc ? (acc.iban || czIban(acc.number)).replace(/\s/g, "") : "";
  const qr =
    acc && iban && inv.paymentMethod === "bank" && t.remaining > 0 && inv.type !== "credit" && ["CZK", "EUR"].includes(inv.currency)
      ? spayd({ iban, amount: t.remaining, currency: inv.currency, vs: inv.vs, message: `${L[inv.language].invoice} ${inv.number}`, due: undefined })
      : null;
  return { acc, iban, qr, t };
}

// ---------- společný model dokladu (stejný pro náhled v appce i pro PDF) ----------

export type KV = [label: string, value: string];
export interface PartyView { title: string; name: string; address: string[]; ids: KV[]; flag: string; rows: KV[] }
export interface InvoiceView {
  title: string;
  number: string;
  logo: string;
  color: string;
  supplier: PartyView;
  customer: PartyView;
  note: string;
  /** jednoduchý doklad: jen název a cena, jako když fakturuješ jednu službu */
  simple: boolean;
  head: string[];
  rows: string[][];
  sums: KV[];
  totalLabel: string;
  total: string;
  qr: string | null;
  qrLabel: string;
  paidNote: string;
  footerNote: string;
  legal: string;
  contact: string;
}

export function invoiceView(db: Db, inv: Invoice): InvoiceView {
  const l = L[inv.language];
  const c = db.company;
  const payer = usesVat(db);
  const withVat = payer && !inv.reverseCharge;
  const { acc, iban, qr, t } = paymentInfo(db, inv);
  const m = (n: number) => money(n, inv.currency, { lang: inv.language });
  const related = inv.relatedId ? db.invoices.find((i) => i.id === inv.relatedId) : null;
  const address = (p: { street: string; zip: string; city: string; country: string }) =>
    [p.street, [p.zip, p.city].filter(Boolean).join(" "), p.country && p.country !== "Česká republika" ? p.country : ""].filter(Boolean);
  const ids = (p: { ico: string; dic: string }): KV[] => [...(p.ico ? [[l.ico, p.ico] as KV] : []), ...(p.dic ? [[l.dic, p.dic] as KV] : [])];
  const foreign = inv.currency !== "CZK";

  const pay: KV[] = [];
  if (inv.paymentMethod === "bank" && acc) {
    if (acc.number && !foreign) pay.push([l.account, acc.number]);
    if (iban && (foreign || !acc.number)) pay.push(["IBAN", fmtIban(iban)]);
    if (acc.swift && foreign) pay.push(["SWIFT", acc.swift]);
    pay.push([l.vs, inv.vs || "—"]);
  }
  pay.push([l.method, l[inv.paymentMethod]]);

  const dates: KV[] = [
    [l.issued, fmtDate(inv.issueDate, inv.language)],
    ...(payer && inv.type !== "proforma" ? [[l.tax, fmtDate(inv.taxDate, inv.language)] as KV] : []),
    [l.due, fmtDate(inv.dueDate, inv.language)],
    ...(inv.orderNumber ? [[l.order, inv.orderNumber] as KV] : []),
  ];

  const lines = inv.lines.filter((ln) => ln.name.trim() || ln.unitPrice);
  const simple = !payer && lines.every((ln) => ln.qty === 1);
  const head = simple ? [l.item, l.amount] : withVat ? [l.item, l.qty, l.price, l.vat, l.total] : [l.item, l.qty, l.price, l.total];
  const rows = lines.map((ln) => {
    const sum = m(Math.round(ln.qty * ln.unitPrice * 100) / 100);
    if (simple) return [ln.name, sum];
    const r = [ln.name, `${num(ln.qty)} ${ln.unit}`.trim(), m(ln.unitPrice)];
    if (withVat) r.push(`${ln.vatRate} %`);
    r.push(sum);
    return r;
  });

  const sums: KV[] = [];
  if (withVat) {
    sums.push([l.subtotal, m(t.subtotal)]);
    for (const r of t.byRate) sums.push([`${l.vatTotal} ${r.rate} %`, m(r.vat)]);
    // daň musí být na dokladu v cizí měně uvedená i v korunách
    if (foreign && t.vat) sums.push([`${l.vatTotal} (CZK)`, money(t.vat * inv.exchangeRate, "CZK", { lang: inv.language })]);
  }
  if (t.paid > 0) {
    sums.push([l.total, m(t.total)]);
    sums.push([l.paid, m(-t.paid)]);
  }

  const notes: string[] = [];
  if (inv.type === "credit" && related) notes.push(`${l.creditRef} ${related.number}.`);
  if (inv.note) notes.push(inv.note);

  return {
    title: docTitle(db, inv),
    number: inv.number,
    logo: c.logo,
    color: /^#[0-9a-f]{6}$/i.test(c.docColor) ? c.docColor : INK,
    supplier: {
      title: l.supplier, name: c.name, address: address(c), ids: ids(c),
      flag: c.vatMode === "none" ? l.notPayer : c.vatMode === "identified" ? l.identified : "",
      rows: pay,
    },
    customer: { title: l.customer, name: inv.client.name, address: address(inv.client), ids: ids(inv.client), flag: "", rows: dates },
    note: notes.join("\n\n"),
    simple, head, rows, sums,
    totalLabel: t.paid > 0 ? l.remaining : sums.length ? l.toPay : "",
    total: m(t.remaining),
    qr,
    qrLabel: l.qr,
    paidNote: t.remaining <= 0 && t.paid > 0 ? l.alreadyPaid : "",
    footerNote: inv.footerNote,
    legal: [
      inv.reverseCharge ? l.reverse : "",
      c.registration,
      inv.type === "proforma" ? l.proformaNote : "",
      foreign && inv.exchangeRate !== 1 ? `${l.rate}: 1 ${inv.currency} = ${num(inv.exchangeRate)} CZK` : "",
    ].filter(Boolean).join(" "),
    contact: [c.email, c.phone, c.web].filter(Boolean).join("  ·  "),
  };
}

// ---------- PDF ----------


const FONTS = { Plex: { normal: "Plex-Regular.woff", bold: "Plex-Bold.woff", italics: "Plex-Italic.woff", bolditalics: "Plex-Bold.woff" } };

async function fontB64(url: string): Promise<string> {
  const buf = new Uint8Array(await (await fetch(url)).arrayBuffer());
  let bin = "";
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(bin);
}

let pdfMakeP: Promise<{ pdfMake: any; vfs: Record<string, string> }> | null = null;
async function loadPdfMake() {
  if (!pdfMakeP) {
    pdfMakeP = (async () => {
      const [{ default: pdfMake }, r, b, i] = await Promise.all([
        import("pdfmake/build/pdfmake"),
        fontB64(fontRegular), fontB64(fontBold), fontB64(fontItalic),
      ]);
      return { pdfMake, vfs: { "Plex-Regular.woff": r, "Plex-Bold.woff": b, "Plex-Italic.woff": i } };
    })();
    pdfMakeP.catch(() => { pdfMakeP = null; });
  }
  return pdfMakeP;
}

const INK = "#1A1A1A";
const MUTED = "#6F6F6F";
const LINE = "#D9D9D9";
const PAGE_W = 595.28;
const MARGIN = 38;
const GAP = 40;
const COL = (PAGE_W - 2 * MARGIN - GAP) / 2;
const noLines = { hLineWidth: () => 0, vLineWidth: () => 0, paddingLeft: () => 0, paddingRight: () => 0, paddingTop: () => 1.6, paddingBottom: () => 1.6 };

export function buildDocDefinition(db: Db, inv: Invoice): any {
  const v = invoiceView(db, inv);
  const kv = (rows: KV[]) =>
    rows.length ? { table: { widths: ["auto", "*"], body: rows.map(([k, val]) => [{ text: k, color: MUTED }, { text: val, alignment: "right" }]) }, layout: noLines, margin: [0, 12, 0, 0] } : null;
  const party = (p: PartyView) => ({
    width: COL,
    stack: [
      { canvas: [{ type: "line", x1: 0, y1: 0, x2: 12, y2: 0, lineWidth: 1, lineColor: v.color }] },
      { text: p.title.toUpperCase(), fontSize: 7.5, color: MUTED, characterSpacing: 0.3, margin: [0, 9, 0, 13] },
      { text: p.name || "—", bold: true, fontSize: 10, margin: [0, 0, 0, 4] },
      { text: p.address.join("\n"), color: MUTED, lineHeight: 1.35 },
      kv(p.ids),
      p.flag ? { text: p.flag, margin: [0, p.ids.length ? 0 : 12, 0, 0] } : null,
      kv(p.rows),
    ].filter(Boolean),
  });
  const n = v.head.length;
  const widths = v.simple ? ["*", 110] : n === 5 ? ["*", 62, 80, 40, 86] : ["*", 70, 90, 96];
  const totalW = COL + 30;

  return {
    pageSize: "A4",
    pageMargins: [MARGIN, 36, MARGIN, 64],
    info: { title: `${v.title} ${v.number}`, author: v.supplier.name, creator: "Freekturoid" },
    defaultStyle: { font: "Plex", fontSize: 8.5, color: INK },
    footer: (page: number, pages: number) => ({
      margin: [MARGIN, 14, MARGIN, 0],
      stack: [
        { text: v.legal, color: MUTED, fontSize: 7 },
        {
          columns: [
            { text: v.contact, color: MUTED, fontSize: 7 },
            { text: pages > 1 ? `${page}/${pages}` : "", alignment: "right", color: MUTED, fontSize: 7 },
          ],
          margin: [0, 3, 0, 0],
        },
      ],
    }),
    content: [
      {
        columns: [
          v.logo ? { image: v.logo, fit: [170, 46], width: "*" } : { text: "", width: "*" },
          {
            width: COL,
            stack: [
              { canvas: [{ type: "line", x1: 0, y1: 0, x2: COL, y2: 0, lineWidth: 1.6, lineColor: v.color }] },
              { text: [{ text: `${v.title} `, bold: true }, { text: v.number || "", bold: true, color: MUTED }], fontSize: 15, margin: [0, 9, 0, 0] },
            ],
          },
        ],
        columnGap: GAP,
      },
      { columns: [party(v.supplier), party(v.customer)], columnGap: GAP, margin: [0, 22, 0, 0] },
      v.note ? { text: v.note, italics: true, color: MUTED, margin: [0, 34, 0, 0], lineHeight: 1.3 } : null,
      {
        margin: [0, v.note ? 16 : 34, 0, 0],
        table: {
          headerRows: 1,
          widths,
          body: [
            v.head.map((h, i) => ({ text: v.simple && i === 0 ? "" : h.toUpperCase(), fontSize: 7, color: MUTED, characterSpacing: 0.3, alignment: i === 0 ? "left" : "right", margin: [0, 0, 0, 5] })),
            ...v.rows.map((r) => r.map((cell, i) => ({ text: cell, alignment: i === 0 ? "left" : "right", color: i === 0 || i === r.length - 1 ? INK : MUTED, margin: [0, 6, 0, 6] }))),
          ],
        },
        layout: {
          hLineWidth: (i: number) => (i === 0 ? 0 : 0.7),
          vLineWidth: () => 0,
          hLineColor: () => LINE,
          paddingLeft: () => 0, paddingRight: () => 0, paddingTop: () => 0, paddingBottom: () => 0,
        },
      },
      {
        unbreakable: true,
        margin: [0, 28, 0, 0],
        columns: [
          v.qr
            ? { width: 96, stack: [{ qr: v.qr, fit: 92, eccLevel: "M", margin: [8, 8, 0, 0] }, { text: v.qrLabel, color: "#9A9A9A", fontSize: 7.5, margin: [14, 5, 0, 0] }] }
            : { width: 96, text: v.paidNote, color: MUTED },
          { text: "", width: "*" },
          {
            width: totalW,
            stack: [
              v.sums.length ? { table: { widths: ["*", "auto"], body: v.sums.map(([k, val]) => [{ text: k, color: MUTED }, { text: val, alignment: "right" }]) }, layout: noLines, margin: [0, 0, 0, 8] } : null,
              { canvas: [{ type: "line", x1: 0, y1: 0, x2: totalW, y2: 0, lineWidth: 1, lineColor: v.color }] },
              {
                columns: [
                  { text: v.totalLabel, color: MUTED, margin: [0, 5, 0, 0], width: "*" },
                  { text: v.total, bold: true, fontSize: 13, alignment: "right", width: "auto" },
                ],
                margin: [0, 9, 0, 0],
              },
            ].filter(Boolean),
          },
        ],
      },
      v.footerNote ? { text: v.footerNote, margin: [0, 26, 0, 0], lineHeight: 1.3 } : null,
    ].filter(Boolean),
  };
}

export async function invoicePdfBase64(db: Db, inv: Invoice): Promise<string> {
  const { pdfMake, vfs } = await loadPdfMake();
  return new Promise((resolve, reject) => {
    try {
      pdfMake.createPdf(buildDocDefinition(db, inv), undefined, FONTS, vfs).getBase64((b64: string) => resolve(b64));
    } catch (err) {
      reject(err);
    }
  });
}
