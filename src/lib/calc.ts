import type { Db, DocType, Expense, Invoice, Line } from "./types";
import { round2, today, yearOf, daysBetween } from "./format";

export interface Totals {
  subtotal: number;
  vat: number;
  total: number;
  byRate: { rate: number; base: number; vat: number }[];
  paid: number;
  remaining: number;
}

export function lineTotal(l: Line): number {
  return round2(l.qty * l.unitPrice);
}

export function totals(inv: Pick<Invoice, "lines" | "payments" | "reverseCharge">, vatPayer: boolean): Totals {
  const withVat = vatPayer && !inv.reverseCharge;
  const map = new Map<number, number>();
  for (const l of inv.lines) map.set(withVat ? l.vatRate : 0, (map.get(withVat ? l.vatRate : 0) || 0) + lineTotal(l));
  const byRate = [...map.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([rate, base]) => ({ rate, base: round2(base), vat: round2((base * rate) / 100) }));
  const subtotal = round2(byRate.reduce((s, r) => s + r.base, 0));
  const vat = round2(byRate.reduce((s, r) => s + r.vat, 0));
  const total = round2(subtotal + vat);
  const paid = round2(inv.payments.reduce((s, p) => s + p.amount, 0));
  return { subtotal, vat, total, byRate, paid, remaining: round2(total - paid) };
}

/** Daň obsažená v částce včetně DPH. */
export const vatFromGross = (gross: number, rate: number) => round2((gross * rate) / (100 + rate));

export const usesVat = (db: Db) => db.company.vatMode === "payer";
export const invTotals = (db: Db, inv: Invoice) => totals(inv, usesVat(db));

export type ViewStatus = "draft" | "open" | "overdue" | "paid" | "partial" | "cancelled";

export function viewStatus(db: Db, inv: Invoice): ViewStatus {
  if (inv.status === "draft") return "draft";
  if (inv.status === "cancelled") return "cancelled";
  if (inv.status === "paid") return "paid";
  // opravný doklad nikdo neplatí, takže nemůže být po splatnosti
  if (inv.type !== "credit" && inv.dueDate < today()) return "overdue";
  const t = invTotals(db, inv);
  if (t.paid > 0 && t.remaining > 0) return "partial";
  return "open";
}

export const STATUS_LABEL: Record<ViewStatus, string> = {
  draft: "Koncept",
  open: "Čeká na platbu",
  overdue: "Po splatnosti",
  paid: "Zaplaceno",
  partial: "Částečně uhrazeno",
  cancelled: "Stornováno",
};

export const TYPE_LABEL: Record<DocType, string> = {
  invoice: "Faktura",
  proforma: "Zálohová faktura",
  credit: "Opravný doklad",
};

// Pořadí je až poslední skupina N, aby šlo mít písmeno N i na začátku řady (NYYYYNNN).
const COUNTER = /N+(?!.*N)/;

/** Vzor číselné řady: YYYY, YY, MM a N… (počet N = počet číslic pořadí). */
export function formatNumber(pattern: string, date: string, counter: number): string {
  const y = date.slice(0, 4);
  const m = date.slice(5, 7);
  return pattern
    .replace(/YYYY/g, y)
    .replace(/YY/g, y.slice(2))
    .replace(/MM/g, m)
    .replace(COUNTER, (n) => String(counter).padStart(n.length, "0"));
}

function patternRegex(pattern: string, date: string): RegExp {
  const y = date.slice(0, 4);
  const m = date.slice(5, 7);
  const esc = pattern
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    .replace(/YYYY/g, y)
    .replace(/YY/g, y.slice(2))
    .replace(/MM/g, m)
    .replace(COUNTER, "(\\d+)");
  return new RegExp("^" + esc + "$");
}

export function nextNumber(pattern: string, date: string, existing: string[]): string {
  const re = patternRegex(pattern, date);
  let max = 0;
  for (const n of existing) {
    const m = re.exec(n);
    if (m && m[1]) max = Math.max(max, Number(m[1]));
  }
  return formatNumber(pattern, date, max + 1);
}

export function nextInvoiceNumber(db: Db, type: DocType, date: string): string {
  return nextNumber(
    db.numbering[type],
    date,
    db.invoices.filter((i) => i.type === type).map((i) => i.number),
  );
}

export const vsFromNumber = (number: string) => number.replace(/\D/g, "").slice(-10);

const czk = (amount: number, rate: number) => round2(amount * (rate || 1));

/** Příjmy podle data úhrady (rozhodné pro paušální režim). */
export function incomePaid(db: Db, year: number): number {
  let s = 0;
  for (const i of db.invoices) {
    if (i.status === "cancelled" || i.status === "draft") continue;
    for (const p of i.payments) if (yearOf(p.date) === year) s += czk(p.amount, i.exchangeRate);
  }
  for (const h of db.history) if (h.counts && h.kind === "income" && h.year === year) s += h.amount;
  return round2(s);
}

/** Vystavené doklady podle DUZP bez DPH (obrat pro DPH, výnosy firmy). */
export function incomeIssued(db: Db, year: number): number {
  let s = 0;
  for (const i of db.invoices) {
    if (i.status === "cancelled" || i.status === "draft" || i.type === "proforma") continue;
    if (yearOf(i.taxDate) === year) s += czk(totals(i, false).total, i.exchangeRate);
  }
  for (const h of db.history) if (h.counts && h.kind === "income" && h.year === year) s += h.amount;
  return round2(s);
}

/** Podíl částky bez DPH, kterým se přepočítá úhrada na čistý příjem. */
const netShare = (db: Db, i: Invoice) => {
  const t = invTotals(db, i);
  return t.total ? t.subtotal / t.total : 1;
};

/** Náklad bez DPH, kterou si plátce odečte. */
export const expenseNet = (db: Db, e: Expense) => round2((e.amount - (usesVat(db) ? e.vatAmount : 0)) * (e.exchangeRate || 1));

/** Vystavené a dosud neuhrazené (výhled). */
export function outstanding(db: Db): { open: number; overdue: number; openCount: number; overdueCount: number } {
  const t = today();
  let open = 0, overdue = 0, openCount = 0, overdueCount = 0;
  for (const i of db.invoices) {
    if (i.status !== "open") continue;
    const rem = czk(invTotals(db, i).remaining, i.exchangeRate);
    if (i.type === "credit") { open += rem; continue; }
    if (i.dueDate < t) { overdue += rem; overdueCount++; } else { open += rem; openCount++; }
  }
  return { open: round2(open), overdue: round2(overdue), openCount, overdueCount };
}

export function expensesTotal(db: Db, year: number, by: "issued" | "paid" = "issued"): number {
  let s = 0;
  for (const e of db.expenses) {
    const d = by === "paid" ? e.paidDate : e.issueDate;
    if (d && yearOf(d) === year) s += expenseNet(db, e);
  }
  for (const h of db.history) if (h.counts && h.kind === "expense" && h.year === year) s += h.amount;
  return round2(s);
}

export type StatBasis = "issued" | "paid" | "tax";

/** Příjmy a výdaje po měsících. U plátce DPH jsou všechny částky bez DPH. */
export function monthly(db: Db, year: number, basis: StatBasis): { income: number[]; expense: number[] } {
  const income = Array(12).fill(0) as number[];
  const expense = Array(12).fill(0) as number[];
  for (const i of db.invoices) {
    if (i.status === "cancelled" || i.status === "draft") continue;
    if (basis === "paid") {
      for (const p of i.payments) if (yearOf(p.date) === year) income[Number(p.date.slice(5, 7)) - 1] += czk(p.amount * netShare(db, i), i.exchangeRate);
    } else if (i.type !== "proforma") {
      const d = basis === "tax" ? i.taxDate : i.issueDate;
      if (yearOf(d) === year) income[Number(d.slice(5, 7)) - 1] += czk(invTotals(db, i).subtotal, i.exchangeRate);
    }
  }
  for (const h of db.history) {
    if (!h.counts || h.year !== year) continue;
    const m = Number(h.date.slice(5, 7)) - 1;
    if (m >= 0 && m < 12) (h.kind === "income" ? income : expense)[m] += h.amount;
  }
  for (const e of db.expenses) {
    const d = basis === "paid" ? e.paidDate : e.issueDate;
    if (d && yearOf(d) === year) expense[Number(d.slice(5, 7)) - 1] += expenseNet(db, e);
  }
  return { income: income.map(round2), expense: expense.map(round2) };
}

export function topClients(db: Db, year: number | null): { id: string; name: string; total: number; count: number }[] {
  const map = new Map<string, { id: string; name: string; total: number; count: number }>();
  for (const i of db.invoices) {
    if (i.status === "cancelled" || i.status === "draft" || i.type === "proforma") continue;
    if (year && yearOf(i.issueDate) !== year) continue;
    const key = i.contactId || i.client.name;
    const cur = map.get(key) || { id: key, name: i.client.name, total: 0, count: 0 };
    cur.total += czk(invTotals(db, i).subtotal, i.exchangeRate);
    cur.count++;
    map.set(key, cur);
  }
  return [...map.values()].map((c) => ({ ...c, total: round2(c.total) })).sort((a, b) => b.total - a.total);
}

export function years(db: Db): number[] {
  const set = new Set<number>([new Date().getFullYear()]);
  for (const i of db.invoices) set.add(yearOf(i.issueDate));
  for (const e of db.expenses) set.add(yearOf(e.issueDate));
  for (const h of db.history) set.add(h.year);
  return [...set].sort((a, b) => b - a);
}

export function avgPayDays(db: Db, contactId: string): number | null {
  const ds: number[] = [];
  for (const i of db.invoices) {
    if (i.contactId !== contactId || i.status !== "paid" || !i.payments.length) continue;
    ds.push(daysBetween(i.issueDate, i.payments[i.payments.length - 1]!.date));
  }
  return ds.length ? Math.round(ds.reduce((a, b) => a + b, 0) / ds.length) : null;
}

export const expenseOverdue = (e: Expense) => !e.paidDate && e.dueDate < today();
