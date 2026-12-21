import type { BankMovement, Db, Invoice } from "./types";
import { backend } from "./backend";
import { invTotals } from "./calc";
import { addDays, round2, today, uid } from "./format";

export function parseCzAccount(s: string): { prefix: string; number: string; bank: string } | null {
  const m = /^\s*(?:(\d{1,6})-)?(\d{2,10})\s*\/\s*(\d{4})\s*$/.exec(s);
  return m ? { prefix: m[1] || "", number: m[2]!, bank: m[3]! } : null;
}

function mod97(digits: string): number {
  let r = 0;
  for (const ch of digits) r = (r * 10 + Number(ch)) % 97;
  return r;
}

export function czIban(account: string): string {
  const a = parseCzAccount(account);
  if (!a) return "";
  const bban = a.bank + a.prefix.padStart(6, "0") + a.number.padStart(10, "0");
  const check = String(98 - mod97(bban + "123500")).padStart(2, "0");
  return `CZ${check}${bban}`;
}

export function isValidIban(iban: string): boolean {
  const s = iban.replace(/\s/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{8,30}$/.test(s)) return false;
  const re = (s.slice(4) + s.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  return mod97(re) === 1;
}

export const fmtIban = (iban: string) => iban.replace(/\s/g, "").replace(/(.{4})/g, "$1 ").trim();

const ascii = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\*/g, " ").toUpperCase();

/** Řetězec pro QR Platbu (Short Payment Descriptor). */
export function spayd(o: { iban: string; amount: number; currency: string; vs?: string; message?: string; due?: string }): string {
  const parts = ["SPD", "1.0", `ACC:${o.iban.replace(/\s/g, "")}`, `AM:${o.amount.toFixed(2)}`, `CC:${o.currency}`];
  if (o.vs) parts.push(`X-VS:${o.vs}`);
  if (o.due) parts.push(`DT:${o.due.replace(/-/g, "")}`);
  if (o.message) parts.push(`MSG:${ascii(o.message).slice(0, 60)}`);
  return parts.join("*");
}

// ---------- Fio banka ----------

interface FioTx {
  [k: string]: { value: unknown } | null;
}

export async function fioFetch(token: string, accountId: string, from: string, to: string): Promise<BankMovement[]> {
  const res = await backend.http({
    url: `https://fioapi.fio.cz/v1/rest/periods/${encodeURIComponent(token.trim())}/${from}/${to}/transactions.json`,
  });
  if (res.status === 409) throw new Error("Fio dovoluje jeden dotaz za 30 sekund. Zkus to za chvíli znovu.");
  if (res.status === 500 || res.status === 404) throw new Error("Fio token není platný nebo vypršel.");
  if (res.status === 422) throw new Error("Fio vyžaduje pro starší data silné ověření v internetbankingu. Zkrať období.");
  if (res.status >= 400) throw new Error(`Fio API odpovědělo chybou ${res.status}.`);
  const json = JSON.parse(res.body);
  const list: FioTx[] = json?.accountStatement?.transactionList?.transaction ?? [];
  const v = (t: FioTx, n: number) => t[`column${n}`]?.value;
  return list.map((t) => ({
    id: `fio-${v(t, 22)}`,
    accountId,
    date: String(v(t, 0) ?? "").slice(0, 10),
    amount: Number(v(t, 1) ?? 0),
    currency: String(v(t, 14) ?? "CZK"),
    vs: String(v(t, 5) ?? ""),
    counterAccount: v(t, 2) ? `${v(t, 2)}/${v(t, 3) ?? ""}` : "",
    counterName: String(v(t, 10) ?? v(t, 7) ?? ""),
    message: String(v(t, 16) ?? v(t, 25) ?? ""),
    matchedInvoiceId: null,
    matchedExpenseId: null,
    ignored: false,
  }));
}

const normVs = (s: string) => s.replace(/\D/g, "").replace(/^0+/, "");

export interface MatchResult {
  paid: { invoice: Invoice; movement: BankMovement; full: boolean }[];
  newMovements: number;
}

/** Zařadí nové pohyby a spáruje je s fakturami a náklady. Mění předanou db. */
export function applyMovements(db: Db, incoming: BankMovement[]): MatchResult {
  const known = new Set(db.movements.map((m) => m.id));
  const result: MatchResult = { paid: [], newMovements: 0 };
  for (const mv of incoming) {
    if (known.has(mv.id)) continue;
    known.add(mv.id);
    result.newMovements++;
    db.movements.push(mv);
    matchMovement(db, mv, result);
  }
  db.movements.sort((a, b) => (a.date < b.date ? 1 : -1));
  return result;
}

export function candidates(db: Db, mv: BankMovement): Invoice[] {
  if (mv.amount <= 0) return [];
  const open = db.invoices.filter((i) => i.status === "open" && i.type !== "credit");
  const vs = normVs(mv.vs);
  const byVs = vs ? open.filter((i) => normVs(i.vs) === vs) : [];
  if (byVs.length) return byVs;
  const text = `${mv.message} ${mv.vs}`.replace(/\s/g, "");
  const byNumber = open.filter((i) => i.number.length >= 4 && text.includes(i.number.replace(/\s/g, "")));
  if (byNumber.length) return byNumber;
  return open.filter(
    (i) => i.currency === mv.currency && Math.abs(invTotals(db, i).remaining - mv.amount) <= db.bank.tolerance,
  );
}

function matchMovement(db: Db, mv: BankMovement, result: MatchResult) {
  if (mv.amount > 0) {
    const vs = normVs(mv.vs);
    const c = candidates(db, mv);
    // Automaticky jen při jednoznačné shodě: VS nebo číslo faktury, případně jediná faktura na stejnou částku.
    const strong = c.filter((i) => (vs && normVs(i.vs) === vs) || `${mv.message}`.includes(i.number));
    const pick = strong.length === 1 ? strong[0] : strong.length === 0 && c.length === 1 ? c[0] : undefined;
    if (pick && pick.currency === mv.currency) {
      const full = payInvoice(db, pick, mv.amount, mv.date, "bank", mv.id);
      mv.matchedInvoiceId = pick.id;
      result.paid.push({ invoice: pick, movement: mv, full });
    }
  } else if (mv.amount < 0) {
    const vs = normVs(mv.vs);
    const e = vs
      ? db.expenses.find((x) => !x.paidDate && !!x.vs && normVs(x.vs) === vs && Math.abs(x.amount + mv.amount) <= db.bank.tolerance)
      : undefined;
    if (e) {
      e.paidDate = mv.date;
      mv.matchedExpenseId = e.id;
    }
  }
}

/** Přidá úhradu. Vrací true, pokud je faktura tímto celá zaplacená. */
export function payInvoice(db: Db, inv: Invoice, amount: number, date: string, source: "manual" | "bank", bankRef?: string): boolean {
  inv.payments.push({ id: uid(), date, amount: round2(amount), source, bankRef });
  const t = invTotals(db, inv);
  const full = t.remaining <= db.bank.tolerance;
  if (full) inv.status = "paid";
  inv.updatedAt = new Date().toISOString();
  return full;
}

export function unpayInvoice(db: Db, inv: Invoice) {
  const refs = new Set(inv.payments.map((p) => p.bankRef).filter(Boolean));
  for (const m of db.movements) if (refs.has(m.id)) m.matchedInvoiceId = null;
  inv.payments = [];
  if (inv.status === "paid") inv.status = "open";
  inv.updatedAt = new Date().toISOString();
}

export const fioRange = (lastCheck: string | null) => ({
  from: lastCheck ? addDays(lastCheck.slice(0, 10), -5) : addDays(today(), -60),
  to: today(),
});
