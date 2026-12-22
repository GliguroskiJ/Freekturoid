import type { Db, Invoice } from "./types";
import { expenseNet, incomeIssued, totals, usesVat } from "./calc";
import { addDays, MONTHS_FULL, parseISO, round2, toISO, yearOf } from "./format";
import { isCompany } from "./entity";

/** Sazba daně z příjmů právnických osob v % (21 % platí od roku 2024). */
export const corporateTaxRate = (year: number) => (year >= 2024 ? 21 : 19);
/** Srážková daň z podílu na zisku vypláceného společníkům. */
export const DIVIDEND_TAX = 15;
/** Do této poslední známé daně se zálohy neplatí. */
export const ADVANCE_FREE = 30_000;
export const ADVANCE_QUARTERLY = 150_000;
/** Obrat za minulý rok, do kterého může být plátce DPH čtvrtletní. */
export const QUARTERLY_VAT_LIMIT = 15_000_000;

// ---------- pracovní dny ----------

function easterMonday(year: number): Date {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day + 1);
}

const FIXED_HOLIDAYS = new Set(["01-01", "05-01", "05-08", "07-05", "07-06", "09-28", "10-28", "11-17", "12-24", "12-25", "12-26"]);

export function isWorkday(iso: string): boolean {
  const d = parseISO(iso);
  if (d.getDay() === 0 || d.getDay() === 6 || FIXED_HOLIDAYS.has(iso.slice(5))) return false;
  const monday = toISO(easterMonday(d.getFullYear()));
  return iso !== monday && iso !== addDays(monday, -3);
}

/** Termín, který padne na víkend nebo svátek, se posouvá na nejbližší pracovní den. */
export function taxDay(iso: string): string {
  let d = iso;
  while (!isWorkday(d)) d = addDays(d, 1);
  return d;
}

const day = (y: number, m: number, d: number) => toISO(new Date(y, m, d));

// ---------- DPH ----------

export interface VatPeriod {
  id: string;
  label: string;
  from: string;
  to: string; // včetně
  output: number; // daň z vydaných faktur
  input: number; // odpočet z nákladů
  due: number; // kladné = zaplatit, záporné = vrátí se
  deadline: string;
  state: "past" | "current" | "future";
}

const inCzk = (i: Invoice, n: number) => n * (i.exchangeRate || 1);

/** DPH za jednotlivá období roku z faktur (podle data plnění) a nákladů (podle data dokladu). */
export function vatPeriods(db: Db, year: number, now = toISO(new Date())): VatPeriod[] {
  const step = db.taxes.vatPeriod === "quarter" ? 3 : 1;
  const out: VatPeriod[] = [];
  for (let m = 0; m < 12; m += step) {
    const from = day(year, m, 1), to = day(year, m + step, 0);
    let output = 0, input = 0;
    for (const i of db.invoices) {
      if (i.status === "draft" || i.status === "cancelled" || i.type === "proforma" || i.taxDate < from || i.taxDate > to) continue;
      output += inCzk(i, totals(i, true).vat);
    }
    for (const e of db.expenses) if (e.issueDate >= from && e.issueDate <= to) input += e.vatAmount * (e.exchangeRate || 1);
    out.push({
      id: `${year}-${step === 3 ? `q${m / 3 + 1}` : String(m + 1).padStart(2, "0")}`,
      label: step === 3 ? `${m / 3 + 1}. čtvrtletí` : MONTHS_FULL[m]!,
      from, to, output: round2(output), input: round2(input), due: round2(output - input),
      deadline: taxDay(day(year, m + step, 25)),
      state: to < now ? "past" : from > now ? "future" : "current",
    });
  }
  return out;
}

// ---------- zisk a daň z příjmů ----------

export interface Profit {
  year: number;
  revenue: number;
  costs: number;
  nonDeductible: number;
  profit: number;
  base: number;
  rate: number;
  tax: number;
  afterTax: number;
  dividendTax: number;
  payout: number;
}

/** Odhad hospodaření firmy z dokladů v appce. Nezná odpisy, časové rozlišení ani mzdy, které nejsou zadané jako náklad. */
export function profitState(db: Db, year: number): Profit {
  const revenue = incomeIssued(db, year);
  let costs = 0, nonDeductible = 0;
  for (const e of db.expenses) {
    if (yearOf(e.issueDate) !== year) continue;
    if (e.taxDeductible) costs += expenseNet(db, e); else nonDeductible += expenseNet(db, e);
  }
  for (const h of db.history) if (h.counts && h.kind === "expense" && h.year === year) costs += h.amount;
  const profit = round2(revenue - costs - nonDeductible);
  const base = Math.max(0, Math.floor((revenue - costs - Math.max(0, db.taxes.lossCarry)) / 1000) * 1000);
  // zisk veřejné obchodní společnosti daní její společníci
  const rate = db.company.legalForm === "111" ? 0 : corporateTaxRate(year);
  const tax = Math.round((base * rate) / 100);
  const afterTax = round2(profit - tax);
  const dividendTax = afterTax > 0 ? Math.round((afterTax * DIVIDEND_TAX) / 100) : 0;
  return {
    year, revenue, costs: round2(costs), nonDeductible: round2(nonDeductible), profit, base, rate, tax, afterTax, dividendTax,
    payout: Math.max(0, round2(afterTax - dividendTax)),
  };
}

/** Zálohy na daň z příjmů podle poslední známé daně. Měsíce jsou počítané od nuly. */
export function taxAdvances(lastTax: number): { months: number[]; amount: number } {
  const up = (n: number) => Math.ceil(round2(n) / 100) * 100;
  if (lastTax <= ADVANCE_FREE) return { months: [], amount: 0 };
  if (lastTax <= ADVANCE_QUARTERLY) return { months: [5, 11], amount: up(lastTax * 0.4) };
  return { months: [2, 5, 8, 11], amount: up(lastTax * 0.25) };
}

// ---------- termíny ----------

export interface Deadline {
  id: string;
  date: string;
  title: string;
  note: string;
  /** Známá částka v Kč, záporná se vrací. */
  amount: number | null;
  /** Období ještě běží, částka se bude měnit. */
  running?: boolean;
  kind: "vat" | "income" | "staff" | "register";
}

/** Termíny firmy (a plátce DPH) mezi dvěma dny včetně, seřazené podle data. */
export function deadlines(db: Db, from: string, to: string): Deadline[] {
  const out: Deadline[] = [];
  const company = isCompany(db);
  const vat = usesVat(db);
  const t = db.taxes;
  const adv = taxAdvances(t.lastTax);
  const add = (d: Deadline) => { if (d.date >= from && d.date <= to) out.push(d); };
  const monthName = (m: number) => MONTHS_FULL[(m + 12) % 12]!;

  // termín z konce měsíce se může posunout do dalšího, proto začínáme o měsíc dřív
  const start = parseISO(from), end = parseISO(to);
  for (let c = new Date(start.getFullYear(), start.getMonth() - 1, 1); c <= end; c.setMonth(c.getMonth() + 1)) {
    const y = c.getFullYear(), m = c.getMonth();
    const prev = `${m ? y : y - 1}-${String(m || 12).padStart(2, "0")}`;
    if (vat) {
      const periods = vatPeriods(db, m ? y : y - 1, from);
      const p = t.vatPeriod === "month" ? periods[(m + 11) % 12] : m % 3 === 0 ? periods[(m / 3 + 3) % 4] : undefined;
      if (p) add({ id: `dph-${p.id}`, date: p.deadline, title: `DPH za ${p.label}`, note: "Přiznání a kontrolní hlášení", amount: p.state === "future" ? null : p.due, running: p.state === "current", kind: "vat" });
      // kontrolní hlášení podává právnická osoba vždy měsíčně
      else if (company) add({ id: `kh-${prev}`, date: taxDay(day(y, m, 25)), title: `Kontrolní hlášení za ${monthName(m - 1)}`, note: "Firma ho podává každý měsíc", amount: null, kind: "vat" });
    }
    if (!company) continue;
    if (t.employees) add({ id: `mzdy-${prev}`, date: taxDay(day(y, m, 20)), title: `Odvody za zaměstnance za ${monthName(m - 1)}`, note: "Pojištění, záloha na daň a měsíční hlášení", amount: null, kind: "staff" });
    if (db.company.legalForm !== "111" && adv.months.includes(m)) add({ id: `zaloha-${y}-${m + 1}`, date: taxDay(day(y, m, 15)), title: "Záloha na daň z příjmů", note: `${adv.months.indexOf(m) + 1}. záloha z ${adv.months.length}`, amount: adv.amount, kind: "income" });
    const filing = { paper: [3, 1], electronic: [4, 1], advisor: [6, 1] }[t.filing] as [number, number];
    if (m === filing[0]) add({ id: `dppo-${y - 1}`, date: taxDay(day(y, m, filing[1])), title: `Daň z příjmů za rok ${y - 1}`, note: "Přiznání a doplatek daně", amount: null, kind: "income" });
    if (m === 11) add({ id: `zaverka-${y - 1}`, date: day(y, 11, 31), title: `Účetní závěrka ${y - 1} do sbírky listin`, note: "Nejpozději do 12 měsíců od konce roku", amount: null, kind: "register" });
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** Nejbližší neodškrtnuté termíny. */
export function upcoming(db: Db, now = toISO(new Date()), horizon = 100): Deadline[] {
  return deadlines(db, now, addDays(now, horizon)).filter((d) => !db.taxes.done.includes(d.id));
}

export const hasDeadlines = (db: Db) => isCompany(db) || usesVat(db);
