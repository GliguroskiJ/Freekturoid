import type { Db, Invoice } from "./types";
import { totals, usesVat } from "./calc";
import { czIban } from "./bank";

const x = (s: string | number) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const f = (n: number) => n.toFixed(2);

function party(p: { name: string; ico: string; dic: string; street: string; city: string; zip: string; country: string }) {
  return `<Party><PartyIdentification><ID>${x(p.ico)}</ID></PartyIdentification><PartyName><Name>${x(p.name)}</Name></PartyName><PostalAddress><StreetName>${x(p.street)}</StreetName><BuildingNumber></BuildingNumber><CityName>${x(p.city)}</CityName><PostalZone>${x(p.zip)}</PostalZone><Country><IdentificationCode>CZ</IdentificationCode><Name>${x(p.country)}</Name></Country></PostalAddress>${p.dic ? `<PartyTaxScheme><CompanyID>${x(p.dic)}</CompanyID><TaxScheme>VAT</TaxScheme></PartyTaxScheme>` : ""}</Party>`;
}

/** Elektronická faktura ve formátu ISDOC 6.0.1. */
export function isdocXml(db: Db, inv: Invoice): string {
  const vat = usesVat(db);
  const t = totals(inv, vat);
  const acc = db.bankAccounts.find((a) => a.id === inv.bankAccountId) || db.bankAccounts[0];
  const docType = inv.type === "proforma" ? 4 : inv.type === "credit" ? 2 : 1;
  const foreign = inv.currency !== "CZK";
  const lines = inv.lines
    .map((l, i) => {
      const base = Math.round(l.qty * l.unitPrice * 100) / 100;
      const rate = vat && !inv.reverseCharge ? l.vatRate : 0;
      const tax = Math.round(base * rate) / 100;
      return `<InvoiceLine><ID>${i + 1}</ID><InvoicedQuantity unitCode="${x(l.unit)}">${l.qty}</InvoicedQuantity><LineExtensionAmount>${f(base)}</LineExtensionAmount><LineExtensionAmountTaxInclusive>${f(base + tax)}</LineExtensionAmountTaxInclusive><LineExtensionTaxAmount>${f(tax)}</LineExtensionTaxAmount><UnitPrice>${f(l.unitPrice)}</UnitPrice><UnitPriceTaxInclusive>${f(l.unitPrice * (1 + rate / 100))}</UnitPriceTaxInclusive><ClassifiedTaxCategory><Percent>${rate}</Percent><VATCalculationMethod>0</VATCalculationMethod></ClassifiedTaxCategory><Item><Description>${x(l.name)}</Description></Item></InvoiceLine>`;
    })
    .join("");
  const sub = t.byRate
    .map(
      (r) =>
        `<TaxSubTotal><TaxableAmount>${f(r.base)}</TaxableAmount><TaxAmount>${f(r.vat)}</TaxAmount><TaxInclusiveAmount>${f(r.base + r.vat)}</TaxInclusiveAmount><AlreadyClaimedTaxableAmount>0</AlreadyClaimedTaxableAmount><AlreadyClaimedTaxAmount>0</AlreadyClaimedTaxAmount><AlreadyClaimedTaxInclusiveAmount>0</AlreadyClaimedTaxInclusiveAmount><DifferenceTaxableAmount>${f(r.base)}</DifferenceTaxableAmount><DifferenceTaxAmount>${f(r.vat)}</DifferenceTaxAmount><DifferenceTaxInclusiveAmount>${f(r.base + r.vat)}</DifferenceTaxInclusiveAmount><TaxCategory><Percent>${r.rate}</Percent></TaxCategory></TaxSubTotal>`,
    )
    .join("");
  const bank = acc
    ? `<Details><PaymentDueDate>${inv.dueDate}</PaymentDueDate><ID>${x(acc.number.split("/")[0] || "")}</ID><BankCode>${x(acc.number.split("/")[1] || "")}</BankCode><Name></Name><IBAN>${x(acc.iban || czIban(acc.number))}</IBAN><BIC>${x(acc.swift)}</BIC><VariableSymbol>${x(inv.vs)}</VariableSymbol></Details>`
    : "";
  return `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="http://isdoc.cz/namespace/2013" version="6.0.1"><DocumentType>${docType}</DocumentType><ID>${x(inv.number)}</ID><UUID>${x(inv.id)}</UUID><IssueDate>${inv.issueDate}</IssueDate><TaxPointDate>${inv.taxDate}</TaxPointDate><VATApplicable>${vat}</VATApplicable><ElectronicPossibilityAgreementReference></ElectronicPossibilityAgreementReference><Note>${x([inv.reverseCharge && vat ? "Daň odvede zákazník." : "", inv.note].filter(Boolean).join("\n"))}</Note><LocalCurrencyCode>CZK</LocalCurrencyCode>${foreign ? `<ForeignCurrencyCode>${x(inv.currency)}</ForeignCurrencyCode>` : ""}<CurrRate>${foreign ? inv.exchangeRate : 1}</CurrRate><RefCurrRate>1</RefCurrRate><AccountingSupplierParty>${party(db.company)}</AccountingSupplierParty><AccountingCustomerParty>${party(inv.client)}</AccountingCustomerParty><InvoiceLines>${lines}</InvoiceLines><TaxTotal>${sub}<TaxAmount>${f(t.vat)}</TaxAmount></TaxTotal><LegalMonetaryTotal><TaxExclusiveAmount>${f(t.subtotal)}</TaxExclusiveAmount><TaxInclusiveAmount>${f(t.total)}</TaxInclusiveAmount><AlreadyClaimedTaxExclusiveAmount>0</AlreadyClaimedTaxExclusiveAmount><AlreadyClaimedTaxInclusiveAmount>0</AlreadyClaimedTaxInclusiveAmount><DifferenceTaxExclusiveAmount>${f(t.subtotal)}</DifferenceTaxExclusiveAmount><DifferenceTaxInclusiveAmount>${f(t.total)}</DifferenceTaxInclusiveAmount><PayableRoundingAmount>0</PayableRoundingAmount><PaidDepositsAmount>${f(t.paid)}</PaidDepositsAmount><PayableAmount>${f(t.remaining)}</PayableAmount></LegalMonetaryTotal><PaymentMeans><Payment><PaidAmount>${f(t.remaining)}</PaidAmount><PaymentMeansCode>${inv.paymentMethod === "cash" ? 10 : inv.paymentMethod === "card" ? 48 : 42}</PaymentMeansCode>${bank}</Payment></PaymentMeans></Invoice>`;
}
