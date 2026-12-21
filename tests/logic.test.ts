import { describe, expect, test } from "vitest";
import { formatNumber, nextNumber, totals, vsFromNumber } from "../src/lib/calc";
import { bandFor, bandLimit, monthlyPayment } from "../src/lib/pausal";
import { applyMovements, czIban, isValidIban, spayd } from "../src/lib/bank";
import { parseAmount, parseBankMail, imapDate } from "../src/lib/bankmail";
import { parseInvoiceText, validIco } from "../src/lib/importer";
import { addMonths } from "../src/lib/format";
import { emptyDb } from "../src/lib/store";
import { draftInvoice, issue } from "../src/lib/docs";

describe("číslování", () => {
  test("vzor a další číslo", () => {
    expect(formatNumber("YYYYNN", "2026-12-21", 7)).toBe("202607");
    expect(formatNumber("FV-YY-NNNN", "2026-03-01", 12)).toBe("FV-26-0012");
    expect(nextNumber("YYYYNN", "2026-12-21", ["202625", "202626", "202501", "20260001"])).toBe("202627");
    expect(nextNumber("YYYYNN", "2027-01-02", ["202626"])).toBe("202701");
    expect(vsFromNumber("FV-26-0012")).toBe("260012");
  });
});

describe("částky", () => {
  test("součty s DPH i bez", () => {
    const lines = [{ id: "1", name: "a", qty: 2, unit: "ks", unitPrice: 100.5, vatRate: 21 }, { id: "2", name: "b", qty: 1, unit: "ks", unitPrice: 50, vatRate: 12 }];
    expect(totals({ lines, payments: [] }, false).total).toBe(251);
    const t = totals({ lines, payments: [{ id: "p", date: "2026-01-01", amount: 100, source: "manual" }] }, true);
    expect(t.vat).toBe(48.21);
    expect(t.total).toBe(299.21);
    expect(t.remaining).toBe(199.21);
  });
  test("formáty částek", () => {
    expect(parseAmount("1 500,00")).toBe(1500);
    expect(parseAmount("21,000")).toBe(21000);
    expect(parseAmount("1.234,50")).toBe(1234.5);
    expect(parseAmount("1,234.50")).toBe(1234.5);
  });
});

describe("paušální režim", () => {
  test("limity pásem", () => {
    expect(bandLimit(1, 40)).toBe(1_000_000);
    expect(bandLimit(1, 60)).toBe(1_500_000);
    expect(bandLimit(1, 80)).toBe(2_000_000);
    expect(bandLimit(2, 40)).toBe(1_500_000);
    expect(bandLimit(2, 60)).toBe(2_000_000);
    expect(bandFor(1_200_000, 40)).toBe(2);
    expect(bandFor(1_700_000, 40)).toBe(3);
    expect(bandFor(2_100_000, 80)).toBe(null);
  });
  test("měsíční zálohy", () => {
    expect(monthlyPayment(2026, 1)).toBe(9162);
    expect(monthlyPayment(2027, 1)).toBe(9661);
    expect(monthlyPayment(2027, 1, true)).toBe(11061);
    expect(monthlyPayment(2027, 3)).toBe(27139);
  });
});

describe("banka", () => {
  test("IBAN a QR platba", () => {
    expect(czIban("19-2000145399/0800")).toBe("CZ6508000000192000145399");
    expect(isValidIban("CZ65 0800 0000 1920 0014 5399")).toBe(true);
    expect(isValidIban("CZ6508000000192000145398")).toBe(false);
    expect(spayd({ iban: "CZ6508000000192000145399", amount: 1500, currency: "CZK", vs: "202627", message: "Faktura č. 202627" }))
      .toBe("SPD*1.0*ACC:CZ6508000000192000145399*AM:1500.00*CC:CZK*X-VS:202627*MSG:FAKTURA C. 202627");
  });
  test("avízo z e-mailu", () => {
    const m = parseBankMail({ id: "a", date: 1797850000, subject: "Informace o změně zůstatku", body: "Dobrý den,\nna Váš účet 123/3030 byla připsána příchozí úhrada.\nČástka: 12 500,00 CZK\nVariabilní symbol: 202627\nZ účtu: 2000145399/0800\nZůstatek: 99 999,00 CZK" }, "acc");
    expect(m?.amount).toBe(12500);
    expect(m?.vs).toBe("202627");
    expect(m?.counterAccount).toBe("2000145399/0800");
    const out = parseBankMail({ id: "b", date: 0, subject: "", body: "Odchozí platba 300,00 Kč byla odepsána z účtu." }, "acc");
    expect(out?.amount).toBe(-300);
    expect(parseBankMail({ id: "c", date: 0, subject: "Novinky", body: "Máme pro vás novou aplikaci." }, "acc")).toBe(null);
    expect(imapDate("2026-12-05")).toBe("5-Dec-2026");
  });
  test("spárování platby s fakturou", () => {
    const db = emptyDb();
    const inv = draftInvoice(db);
    inv.client.name = "Klient";
    inv.lines[0]!.unitPrice = 12500;
    inv.lines[0]!.name = "Práce";
    inv.issueDate = "2026-12-01";
    issue(db, inv);
    db.invoices.push(inv);
    const mv = { id: "m1", accountId: "", date: "2026-12-10", amount: 12500, currency: "CZK", vs: inv.vs, counterAccount: "", counterName: "", message: "", matchedInvoiceId: null, matchedExpenseId: null, ignored: false };
    const r = applyMovements(db, [mv]);
    expect(r.paid.length).toBe(1);
    expect(db.invoices[0]!.status).toBe("paid");
    expect(applyMovements(db, [mv]).newMovements).toBe(0); // stejný pohyb podruhé nic neudělá
  });
  test("částečná úhrada nechá fakturu otevřenou", () => {
    const db = emptyDb();
    const inv = draftInvoice(db);
    inv.lines[0]!.unitPrice = 1000;
    issue(db, inv);
    db.invoices.push(inv);
    applyMovements(db, [{ id: "m2", accountId: "", date: "2026-12-10", amount: 400, currency: "CZK", vs: inv.vs, counterAccount: "", counterName: "", message: "", matchedInvoiceId: null, matchedExpenseId: null, ignored: false }]);
    expect(db.invoices[0]!.status).toBe("open");
    expect(db.invoices[0]!.payments.length).toBe(1);
  });
});

describe("import z PDF", () => {
  test("vytěžení údajů", () => {
    const text = "Způsob platby Převodem\n Datum vystavení 07. 12. 2026\nDatum splatnosti 21. 12. 2026\nFaktura 202626\nDODAVATEL ODBĚRATEL\nJan Novák\n 27082440\nNeplátce DPH\n Firma s.r.o.\n 45274649\nFakturuji vám za následující služby\n CENA\nÚprava webu 1 500,00 Kč\n 1 500,00 KčSumář Cena";
    const r = parseInvoiceText(text, "202626.pdf", "27082440");
    expect(r).toMatchObject({ amount: 1500, issueDate: "2026-12-07", dueDate: "2026-12-21", number: "202626", icos: ["45274649"], description: "Úprava webu" });
    const r2 = parseInvoiceText("FAKTURA 20260001\n60 000,00 Kč\n31. 1. 2026Datum vystavení:\nDatum splatnosti: 14. 2. 2026\n Celkem zaplaťte: 60 000,00 Kč", "(1) 20260001.pdf", "27082440");
    expect(r2).toMatchObject({ amount: 60000, issueDate: "2026-01-31", dueDate: "2026-02-14", number: "20260001" });
  });
  test("kontrola IČO", () => {
    expect(validIco("27082440")).toBe(true);
    expect(validIco("12345678")).toBe(false);
  });
});

test("posun o měsíc drží konec měsíce", () => {
  expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
  expect(addMonths("2026-12-15", 1)).toBe("2027-01-15");
});
