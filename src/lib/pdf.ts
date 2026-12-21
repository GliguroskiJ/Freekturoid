import type { Db, Invoice, Lang } from "./types";
import { totals, usesVat } from "./calc";
import { fmtDate, money, num } from "./format";
import { czIban, fmtIban, spayd } from "./bank";

const L = {
  cs: {
    invoice: "Faktura", proforma: "Zálohová faktura", credit: "Opravný daňový doklad", creditNoVat: "Opravný doklad",
    taxDoc: "Faktura – daňový doklad", supplier: "Dodavatel", customer: "Odběratel", ico: "IČO", dic: "DIČ",
    issued: "Datum vystavení", tax: "Datum zdan. plnění", due: "Datum splatnosti", method: "Způsob úhrady",
    bank: "Bankovní převod", cash: "Hotově", card: "Kartou", account: "Číslo účtu", vs: "Variabilní symbol",
    item: "Položka", qty: "Množství", price: "Cena za MJ", vat: "DPH", total: "Celkem", base: "Základ",
    subtotal: "Celkem bez DPH", vatTotal: "DPH", toPay: "Celkem k úhradě", paid: "Uhrazeno", remaining: "Zbývá uhradit",
    notPayer: "Nejsem plátce DPH.", identified: "Identifikovaná osoba k DPH.", qr: "QR Platba", order: "Objednávka",
    alreadyPaid: "Neplaťte, již uhrazeno.", page: "Strana", rate: "Kurz", proformaNote: "Toto není daňový doklad.",
    creditRef: "Opravný doklad k faktuře",
  },
  en: {
    invoice: "Invoice", proforma: "Proforma invoice", credit: "Credit note", creditNoVat: "Credit note",
    taxDoc: "Invoice – tax document", supplier: "Supplier", customer: "Bill to", ico: "Reg. No.", dic: "VAT No.",
    issued: "Issue date", tax: "Taxable supply date", due: "Due date", method: "Payment method",
    bank: "Bank transfer", cash: "Cash", card: "Card", account: "Account No.", vs: "Reference",
    item: "Description", qty: "Qty", price: "Unit price", vat: "VAT", total: "Total", base: "Net",
    subtotal: "Subtotal", vatTotal: "VAT", toPay: "Total due", paid: "Paid", remaining: "Balance due",
    notPayer: "Supplier is not a VAT payer.", identified: "Supplier is an identified person for VAT.", qr: "QR payment", order: "Order",
    alreadyPaid: "Do not pay, already settled.", page: "Page", rate: "Exchange rate", proformaNote: "This is not a tax document.",
    creditRef: "Credit note for invoice",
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

let pdfMakeP: Promise<any> | null = null;
async function loadPdfMake() {
  if (!pdfMakeP) {
    pdfMakeP = (async () => {
      const [{ default: pdfMake }, fonts] = await Promise.all([
        import("pdfmake/build/pdfmake"),
        import("pdfmake/build/vfs_fonts"),
      ]);
      const f: any = fonts;
      (pdfMake as any).vfs = f.default?.vfs ?? f.vfs ?? f.default?.pdfMake?.vfs ?? f.pdfMake?.vfs ?? f.default;
      return pdfMake;
    })();
  }
  return pdfMakeP;
}

export function buildDocDefinition(db: Db, inv: Invoice): any {
  const l = L[inv.language];
  const c = db.company;
  const withVat = usesVat(db);
  const { acc, iban, qr, t } = paymentInfo(db, inv);
  const accent = c.accent || "#F0461E";
  const ink = "#16181D";
  const muted = "#6B7280";
  const m = (n: number) => money(n, inv.currency, { lang: inv.language });
  const related = inv.relatedId ? db.invoices.find((i) => i.id === inv.relatedId) : null;

  const party = (title: string, p: { name: string; street: string; zip: string; city: string; country: string; ico: string; dic: string }, extra: string[] = []) => ({
    stack: [
      { text: title.toUpperCase(), style: "label", margin: [0, 0, 0, 6] },
      { text: p.name || "—", bold: true, fontSize: 11.5, margin: [0, 0, 0, 3] },
      { text: [p.street, [p.zip, p.city].filter(Boolean).join(" "), p.country && p.country !== "Česká republika" ? p.country : ""].filter(Boolean).join("\n"), color: ink, lineHeight: 1.25 },
      {
        margin: [0, 6, 0, 0],
        color: muted,
        text: [p.ico ? `${l.ico}: ${p.ico}` : "", p.dic ? `${l.dic}: ${p.dic}` : "", ...extra].filter(Boolean).join("\n"),
        lineHeight: 1.25,
      },
    ],
  });

  const head = withVat
    ? [l.item, l.qty, l.price, l.vat, l.total]
    : [l.item, l.qty, l.price, l.total];
  const widths = withVat ? ["*", 62, 80, 36, 86] : ["*", 70, 90, 96];
  const rows = inv.lines.map((ln) => {
    const base = [
      { text: ln.name, margin: [0, 5, 0, 5] },
      { text: `${num(ln.qty)} ${ln.unit}`.trim(), alignment: "right", margin: [0, 5, 0, 5], color: muted },
      { text: m(ln.unitPrice), alignment: "right", margin: [0, 5, 0, 5], color: muted },
    ];
    if (withVat) base.push({ text: `${ln.vatRate} %`, alignment: "right", margin: [0, 5, 0, 5], color: muted });
    base.push({ text: m(Math.round(ln.qty * ln.unitPrice * 100) / 100), alignment: "right", margin: [0, 5, 0, 5] } as any);
    return base;
  });

  const sumRows: any[] = [];
  if (withVat) {
    sumRows.push([{ text: l.subtotal, color: muted }, { text: m(t.subtotal), alignment: "right" }]);
    for (const r of t.byRate) sumRows.push([{ text: `${l.vatTotal} ${r.rate} %`, color: muted }, { text: m(r.vat), alignment: "right" }]);
  }
  if (t.paid > 0) {
    sumRows.push([{ text: l.total, color: muted }, { text: m(t.total), alignment: "right" }]);
    sumRows.push([{ text: l.paid, color: muted }, { text: m(-t.paid), alignment: "right" }]);
  }
  const dueLabel = t.paid > 0 ? l.remaining : l.toPay;

  const meta: [string, string][] = [
    [l.issued, fmtDate(inv.issueDate, inv.language)],
    ...(withVat && inv.type !== "proforma" ? ([[l.tax, fmtDate(inv.taxDate, inv.language)]] as [string, string][]) : []),
    [l.due, fmtDate(inv.dueDate, inv.language)],
    [l.method, l[inv.paymentMethod]],
    ...(inv.orderNumber ? ([[l.order, inv.orderNumber]] as [string, string][]) : []),
  ];
  const pay: [string, string][] =
    inv.paymentMethod === "bank" && acc
      ? [
          ...(acc.number ? ([[l.account, acc.number]] as [string, string][]) : []),
          ...(iban ? ([["IBAN", fmtIban(iban)]] as [string, string][]) : []),
          ...(acc.swift ? ([["SWIFT", acc.swift]] as [string, string][]) : []),
          [l.vs, inv.vs],
        ]
      : [];
  const kv = (rows2: [string, string][]) => ({
    table: { widths: ["auto", "*"], body: rows2.map(([k, v]) => [{ text: k, color: muted }, { text: v, bold: true }]) },
    layout: { hLineWidth: () => 0, vLineWidth: () => 0, paddingLeft: () => 0, paddingRight: () => 10, paddingTop: () => 2, paddingBottom: () => 2 },
  });

  const notes: string[] = [];
  if (inv.type === "credit" && related) notes.push(`${l.creditRef} ${related.number}.`);
  if (inv.note) notes.push(inv.note);

  const legal = [
    c.registration,
    c.vatMode === "none" ? l.notPayer : c.vatMode === "identified" ? l.identified : "",
    inv.type === "proforma" ? l.proformaNote : "",
    inv.currency !== "CZK" && inv.exchangeRate !== 1 ? `${l.rate}: 1 ${inv.currency} = ${num(inv.exchangeRate)} CZK` : "",
  ].filter(Boolean).join(" ");

  return {
    pageSize: "A4",
    pageMargins: [46, 46, 46, 64],
    info: { title: `${docTitle(db, inv)} ${inv.number}`, author: c.name, creator: "Freekturoid" },
    defaultStyle: { font: "Roboto", fontSize: 9.5, color: ink },
    styles: { label: { fontSize: 7.5, color: muted, characterSpacing: 0.8, bold: true } },
    footer: (page: number, pages: number) => ({
      margin: [46, 16, 46, 0],
      columns: [
        { text: [c.email, c.phone, c.web].filter(Boolean).join("  ·  "), color: muted, fontSize: 8 },
        { text: pages > 1 ? `${l.page} ${page}/${pages}` : "", alignment: "right", color: muted, fontSize: 8 },
      ],
    }),
    content: [
      {
        columns: [
          c.logo ? { image: c.logo, fit: [150, 54] } : { text: c.name, fontSize: 15, bold: true, margin: [0, 8, 0, 0] },
          {
            stack: [
              { text: docTitle(db, inv).toUpperCase(), style: "label", alignment: "right" },
              { text: inv.number || "—", fontSize: 22, bold: true, alignment: "right", margin: [0, 2, 0, 0] },
            ],
          },
        ],
      },
      { canvas: [{ type: "rect", x: 0, y: 0, w: 503, h: 3, r: 1.5, color: accent }], margin: [0, 16, 0, 22] },
      { columns: [party(l.supplier, c), party(l.customer, inv.client)], columnGap: 28 },
      { columns: [kv(meta), pay.length ? kv(pay) : { text: "" }], columnGap: 28, margin: [0, 24, 0, 0] },
      notes.length ? { text: notes.join("\n\n"), margin: [0, 22, 0, 0], lineHeight: 1.3 } : null,
      {
        margin: [0, 22, 0, 0],
        table: {
          headerRows: 1,
          widths,
          body: [
            head.map((h, i) => ({ text: h.toUpperCase(), style: "label", alignment: i === 0 ? "left" : "right", margin: [0, 0, 0, 6] })),
            ...rows,
          ],
        },
        layout: {
          hLineWidth: (i: number) => (i === 0 ? 0 : i === 1 ? 1 : 0.5),
          vLineWidth: () => 0,
          hLineColor: (i: number) => (i === 1 ? ink : "#E5E7EB"),
          paddingLeft: () => 0,
          paddingRight: () => 0,
          paddingTop: () => 0,
          paddingBottom: () => 0,
        },
      },
      {
        unbreakable: true,
        margin: [0, 18, 0, 0],
        columns: [
          qr
            ? { stack: [{ qr, fit: 108, eccLevel: "M" }, { text: l.qr, style: "label", margin: [0, 5, 0, 0] }], width: 130 }
            : { text: t.remaining <= 0 && t.paid > 0 ? l.alreadyPaid : "", width: "*", color: muted, margin: [0, 8, 0, 0] },
          { text: "", width: "*" },
          {
            width: 240,
            stack: [
              sumRows.length
                ? {
                    table: { widths: ["*", "auto"], body: sumRows },
                    layout: { hLineWidth: () => 0, vLineWidth: () => 0, paddingLeft: () => 0, paddingRight: () => 0, paddingTop: () => 2, paddingBottom: () => 2 },
                    margin: [14, 0, 14, 8],
                  }
                : null,
              {
                table: {
                  widths: ["*", "auto"],
                  body: [[
                    { text: dueLabel, color: "#FFFFFF", margin: [14, 11, 0, 11] },
                    { text: m(t.remaining), color: "#FFFFFF", bold: true, fontSize: 14, alignment: "right", margin: [0, 8, 14, 8] },
                  ]],
                },
                layout: { hLineWidth: () => 0, vLineWidth: () => 0, fillColor: () => ink, paddingLeft: () => 0, paddingRight: () => 0, paddingTop: () => 0, paddingBottom: () => 0 },
              },
            ].filter(Boolean),
          },
        ],
      },
      inv.footerNote ? { text: inv.footerNote, margin: [0, 24, 0, 0], lineHeight: 1.3 } : null,
      { text: legal, color: muted, fontSize: 8.5, margin: [0, 24, 0, 0], lineHeight: 1.3 },
    ].filter(Boolean),
  };
}

export async function invoicePdfBase64(db: Db, inv: Invoice): Promise<string> {
  const pdfMake = await loadPdfMake();
  return new Promise((resolve, reject) => {
    try {
      pdfMake.createPdf(buildDocDefinition(db, inv)).getBase64((b64: string) => resolve(b64));
    } catch (err) {
      reject(err);
    }
  });
}
