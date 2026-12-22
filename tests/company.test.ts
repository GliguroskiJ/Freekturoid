import { describe, expect, test } from "vitest";
import { applyAres, defaultTemplates, entityOf, legalFormFromName, PERSON_REGISTRATION, registrationMissing, registrationText, setEntity } from "../src/lib/entity";
import { mapAres } from "../src/lib/lookup";
import { deadlines, isWorkday, profitState, taxAdvances, taxDay, upcoming, vatPeriods } from "../src/lib/taxes";
import { emptyDb, readDb } from "../src/lib/store";
import { draftInvoice, invoiceFromProforma, issue, settleProforma } from "../src/lib/docs";
import { expenseNet, formatNumber, incomeIssued, nextNumber, totals, vatFromGross, viewStatus } from "../src/lib/calc";
import { count, csvRow, parseNum } from "../src/lib/format";
import { guessVatRate } from "../src/lib/importer";
import { isdocXml } from "../src/lib/isdoc";
import type { Db, Expense } from "../src/lib/types";

const company = (vat: "none" | "payer" = "payer"): Db => {
  const db = emptyDb();
  db.company.name = "Vzor s.r.o.";
  db.company.legalForm = "112";
  db.company.vatMode = vat;
  setEntity(db, "company");
  return db;
};
const invoice = (db: Db, date: string, unitPrice: number, vatRate = 21, patch = {}) => {
  const inv = draftInvoice(db);
  Object.assign(inv, { issueDate: date, taxDate: date, dueDate: date, ...patch });
  Object.assign(inv.lines[0]!, { name: "Práce", unitPrice, vatRate });
  issue(db, inv);
  db.invoices.push(inv);
  return inv;
};
const expense = (issueDate: string, amount: number, vatAmount: number, taxDeductible = true): Expense => ({
  id: issueDate + amount, supplier: "Dodavatel", description: "", category: "", amount, vatAmount, currency: "CZK", exchangeRate: 1, issueDate, dueDate: issueDate,
  paidDate: issueDate, vs: "", taxDeductible, attachments: [], tags: [], note: "",
} as unknown as Expense);

describe("poznání firmy", () => {
  test("odpověď ARES", () => {
    const a = mapAres({
      ico: "27082440", obchodniJmeno: "Vzor s.r.o.", dic: "CZ27082440", pravniForma: "112", sidlo: { nazevUlice: "Dlouhá", cisloDomovni: 12, cisloOrientacni: 3, nazevObce: "Brno", psc: 60200 },
      seznamRegistraci: { stavZdrojeDph: "AKTIVNI" }, dalsiUdaje: [{ datovyZdroj: "res" }, { spisovaZnacka: "C 54321/KSBR" }],
    });
    expect(a).toMatchObject({ street: "Dlouhá 12/3", zip: "602 00", legalForm: "112", fileMark: "C 54321/KSBR", vatPayer: true });
    const c = applyAres(emptyDb().company, a);
    expect(c).toMatchObject({ entity: "company", vatMode: "payer", registration: "Zapsáno v obchodním rejstříku vedeném Krajským soudem v Brně, oddíl C, vložka 54321." });
    expect(registrationMissing(c)).toBe(false);
  });
  test("živnostník zůstane OSVČ", () => {
    const c = applyAres(emptyDb().company, mapAres({ ico: "12345679", obchodniJmeno: "Jan Vzorný", pravniForma: "101", seznamRegistraci: { stavZdrojeDph: "NEEXISTUJICI" } }));
    expect(c).toMatchObject({ entity: "person", vatMode: "none", registration: PERSON_REGISTRATION });
  });
  test("vlastní text zápisu se při opakovaném načtení nepřepíše", () => {
    const a = mapAres({ ico: "12345679", obchodniJmeno: "Jan Vzorný", pravniForma: "101" });
    const c = { ...applyAres(emptyDb().company, a), registration: "Můj vlastní text" };
    expect(applyAres(c, a).registration).toBe("Můj vlastní text");
  });
  test("právní forma z názvu", () => {
    const forms = { "Vzor s.r.o.": "112", "Vzor, spol. s r. o.": "112", "Vzor s. r. o. v likvidaci": "112", "Lumen a.s.": "121", "Spolek přátel, z.s.": "706", "Alfa SE": "932", "Jan Kasro": "", "Josef Vaše": "", "Petra Nováková": "" };
    for (const [name, code] of Object.entries(forms)) expect([name, legalFormFromName(name)]).toEqual([name, code]);
    expect(["", "101", "112", "121", "706"].map(entityOf)).toEqual(["person", "person", "company", "company", "company"]);
  });
  test("zápis v rejstříku", () => {
    expect(registrationText("B 8039/MSPH")).toBe("Zapsáno v obchodním rejstříku vedeném Městským soudem v Praze, oddíl B, vložka 8039.");
    expect(registrationText("L 12/KSOS")).toContain("veřejném rejstříku");
    expect(registrationText("nesmysl")).toBe("");
  });
  test("přepnutí mění paušál a jen neupravené texty", () => {
    const db = emptyDb();
    db.pausal.enabled = true;
    db.templates.thanksBody = "Moje";
    setEntity(db, "company");
    expect(db.pausal.enabled).toBe(false);
    expect(db.templates).toEqual({ ...defaultTemplates("company"), thanksBody: "Moje" });
    setEntity(db, "person");
    expect(db.templates).toEqual({ ...defaultTemplates("person"), thanksBody: "Moje" });
    expect(db.company.registration).toBe(PERSON_REGISTRATION);
  });
  test("starší data bez typu subjektu", () => {
    const old = (name: string) => { const db = emptyDb() as any; db.company.name = name; delete db.company.entity; delete db.taxes; db.pausal.enabled = true; return readDb(JSON.stringify(db)); };
    expect(old("Jan Vzorný")).toMatchObject({ company: { entity: "person" }, pausal: { enabled: true }, taxes: { done: [] } });
    expect(old("Vzor s.r.o.")).toMatchObject({ company: { entity: "company", legalForm: "112" }, pausal: { enabled: false } });
  });
});

describe("daňové termíny", () => {
  test("víkendy a svátky", () => {
    expect(isWorkday("2027-03-26")).toBe(false); // Velký pátek
    expect(isWorkday("2027-03-29")).toBe(false); // Velikonoční pondělí
    expect(["2027-04-25", "2027-07-25", "2027-09-25", "2027-12-25", "2027-05-01", "2026-12-25"].map(taxDay)).toEqual(["2027-04-26", "2027-07-26", "2027-09-27", "2027-12-27", "2027-05-03", "2026-12-28"]);
  });
  test("měsíční a čtvrtletní plátce", () => {
    const db = company();
    invoice(db, "2027-01-10", 10000);
    invoice(db, "2027-02-10", 10000);
    db.expenses.push(expense("2027-02-11", 12100, 2100));
    const m = vatPeriods(db, 2027, "2027-03-05");
    expect(m.length).toBe(12);
    expect(m.slice(0, 3).map((p) => [p.due, p.deadline, p.state])).toEqual([[2100, "2027-02-25", "past"], [0, "2027-03-25", "past"], [0, "2027-04-26", "current"]]);
    db.taxes.vatPeriod = "quarter";
    const q = vatPeriods(db, 2027, "2027-03-05");
    expect(q.map((p) => p.deadline)).toEqual(["2027-04-26", "2027-07-26", "2027-10-25", "2028-01-25"]);
    expect(q[0]).toMatchObject({ output: 4200, input: 2100, due: 2100 });
    // firma podává kontrolní hlášení měsíčně i jako čtvrtletní plátce
    const titles = deadlines(db, "2027-01-01", "2027-04-30").filter((d) => d.kind === "vat").map((d) => d.title);
    expect(titles).toEqual(["DPH za 4. čtvrtletí", "Kontrolní hlášení za leden", "Kontrolní hlášení za únor", "DPH za 1. čtvrtletí"]);
  });
  test("celý rok neplátce se zálohami a zaměstnanci", () => {
    const db = company("none");
    db.taxes.lastTax = 200_000;
    const l = deadlines(db, "2027-01-01", "2027-12-31");
    expect(l.map((d) => d.date)).toEqual(["2027-03-15", "2027-05-03", "2027-06-15", "2027-09-15", "2027-12-15", "2027-12-31"]);
    expect(l[0]!.amount).toBe(50_000);
    db.taxes.employees = true;
    expect(deadlines(db, "2027-01-01", "2027-12-31").filter((d) => d.kind === "staff").length).toBe(12);
    db.taxes.done.push(l[0]!.id);
    expect(upcoming(db, "2027-03-01", 20).some((d) => d.id === l[0]!.id)).toBe(false);
  });
  test("OSVČ bez DPH žádné firemní termíny nemá", () => {
    expect(deadlines(emptyDb(), "2027-01-01", "2027-12-31")).toEqual([]);
  });
  test("zálohy podle poslední daně", () => {
    expect(taxAdvances(30_000).months).toEqual([]);
    expect(taxAdvances(100_000)).toEqual({ months: [5, 11], amount: 40_000 });
    expect(taxAdvances(150_001)).toEqual({ months: [2, 5, 8, 11], amount: 37_600 });
  });
});

describe("hospodaření firmy", () => {
  test("zisk, daň a podíly bez DPH", () => {
    const db = company();
    invoice(db, "2026-05-01", 1_000_000);
    db.expenses.push(expense("2026-05-02", 242_000, 42_000), expense("2026-05-03", 12_100, 2_100, false));
    expect(expenseNet(db, db.expenses[0]!)).toBe(200_000);
    expect(profitState(db, 2026)).toMatchObject({ revenue: 1_000_000, costs: 200_000, nonDeductible: 10_000, profit: 790_000, base: 800_000, tax: 168_000, afterTax: 622_000, dividendTax: 93_300, payout: 528_700 });
    db.taxes.lossCarry = 900_000;
    expect(profitState(db, 2026).tax).toBe(0);
  });
  test("přenesená daňová povinnost", () => {
    const db = company();
    const inv = invoice(db, "2026-05-01", 1000, 21, { reverseCharge: true });
    expect(totals(inv, true)).toMatchObject({ vat: 0, total: 1000 });
    expect(incomeIssued(db, 2026)).toBe(1000);
    const xml = isdocXml(db, inv);
    expect(xml).toContain("<LineExtensionTaxAmount>0.00</LineExtensionTaxAmount>");
    expect(xml).toContain("Daň odvede zákazník.");
  });
  test("DPH z částky a sazba z PDF", () => {
    expect(vatFromGross(1210, 21)).toBe(210);
    expect(vatFromGross(1120, 12)).toBe(120);
    expect(guessVatRate("Celkem DPH 12 % 120,00", 21)).toBe(12);
  });
});

describe("opravené chyby", () => {
  test("písmeno N v předponě čísla", () => {
    expect(formatNumber("NYYYYNNN", "2026-01-05", 3)).toBe("N2026003");
    expect(nextNumber("NYYYYNNN", "2026-01-05", ["N2026003"])).toBe("N2026004");
  });
  test("koncept z výzvy k platbě výzvu nezavře, vystavená faktura ano", () => {
    const db = emptyDb();
    const p = invoice(db, "2026-05-01", 1000, 0, { type: "proforma" });
    p.payments = [{ id: "a", date: "2026-05-02", amount: 1000, source: "manual" }];
    const inv = invoiceFromProforma(db, p);
    expect([p.status, p.payments.length]).toEqual(["open", 1]);
    settleProforma(db, inv);
    expect([p.status, p.payments.length, inv.payments.length]).toEqual(["cancelled", 0, 1]);
  });
  test("dobropis není po splatnosti", () => {
    const db = emptyDb();
    expect(viewStatus(db, invoice(db, "2020-01-01", -500, 0, { type: "credit" }))).not.toBe("overdue");
  });
  test("čísla, tvary slov a CSV", () => {
    expect(["1.234,50", "1 234,5", "1234.5", "1,234.50", "", "abc"].map(parseNum)).toEqual([1234.5, 1234.5, 1234.5, 1234.5, 0, 0]);
    expect([1, 3, 5, 0].map((n) => count(n, "faktura", "faktury", "faktur"))).toEqual(["1 faktura", "3 faktury", "5 faktur", "0 faktur"]);
    expect(csvRow('a;"b;c";"d ""e"""', ";")).toEqual(["a", "b;c", 'd "e"']);
  });
});
