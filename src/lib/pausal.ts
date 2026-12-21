import type { Db } from "./types";
import { incomeIssued, incomePaid, outstanding } from "./calc";

/** Měsíční zálohy paušální daně v Kč (zdroj: Finanční správa). */
export const PAUSAL_MONTHLY: Record<number, [number, number, number]> = {
  2024: [7498, 16745, 27139],
  2025: [8716, 16745, 27139],
  2026: [9162, 16745, 27139],
  2027: [9661, 16745, 27139],
};
export const EET_OFF_SURCHARGE: Record<number, number> = { 2027: 1400 };

export const PAUSAL_MAX = 2_000_000;
/** Obrat pro povinnou registraci k DPH (od 2025 za kalendářní rok). */
export const VAT_LIMIT = 2_000_000;
export const VAT_LIMIT_IMMEDIATE = 2_536_500;

/** Limit příjmů pásma podle převažujícího výdajového paušálu (75 % příjmů). */
export function bandLimit(band: 1 | 2 | 3, rate: 80 | 60 | 40): number {
  if (band === 3) return 2_000_000;
  if (band === 2) return rate >= 60 ? 2_000_000 : 1_500_000;
  return rate === 80 ? 2_000_000 : rate === 60 ? 1_500_000 : 1_000_000;
}

export function monthlyPayment(year: number, band: 1 | 2 | 3, eetOff = false): number {
  const known = Object.keys(PAUSAL_MONTHLY).map(Number).sort((a, b) => a - b);
  const y = PAUSAL_MONTHLY[year] ? year : year > known[known.length - 1]! ? known[known.length - 1]! : known[0]!;
  return PAUSAL_MONTHLY[y]![band - 1]! + (band === 1 && eetOff ? EET_OFF_SURCHARGE[y] || 0 : 0);
}

/** Nejnižší pásmo, do kterého se daný příjem vejde. */
export function bandFor(income: number, rate: 80 | 60 | 40): 1 | 2 | 3 | null {
  for (const b of [1, 2, 3] as const) if (income <= bandLimit(b, rate)) return b;
  return null;
}

export interface PausalState {
  year: number;
  band: 1 | 2 | 3;
  limit: number;
  income: number; // rozhodné příjmy
  pending: number; // vystaveno, čeká na úhradu
  ratio: number;
  projected: number; // odhad do konce roku
  remaining: number;
  level: "ok" | "watch" | "danger" | "over";
  neededBand: 1 | 2 | 3 | null;
  monthly: number;
  message: string;
}

export function pausalState(db: Db, year: number, now = new Date()): PausalState {
  const { band, expenseRate, countBy, eetOff } = db.pausal;
  const limit = bandLimit(band, expenseRate);
  const income = countBy === "paid" ? incomePaid(db, year) : incomeIssued(db, year);
  const o = outstanding(db);
  const pending = countBy === "paid" && year === now.getFullYear() ? o.open + o.overdue : 0;
  const ratio = income / limit;
  let projected = income;
  if (year === now.getFullYear()) {
    const start = new Date(year, 0, 1).getTime();
    const frac = Math.max(0.02, (now.getTime() - start) / (new Date(year + 1, 0, 1).getTime() - start));
    projected = Math.max(income + pending, income / frac);
  }
  const neededBand = bandFor(income, expenseRate);
  const level: PausalState["level"] =
    income > limit ? "over" : (income + pending) / limit > 0.95 ? "danger" : ratio > 0.8 || projected > limit ? "watch" : "ok";
  const kc = (n: number) => new Intl.NumberFormat("cs-CZ").format(Math.round(n)) + " Kč";
  let message = `Do limitu ${band}. pásma zbývá ${kc(Math.max(0, limit - income))}.`;
  if (level === "over") {
    message =
      income > PAUSAL_MAX
        ? "Příjmy přesáhly 2 000 000 Kč. Paušální režim za tento rok končí a podává se běžné daňové přiznání."
        : `Limit ${band}. pásma je překročený. Po skončení roku podej Oznámení o jiné výši paušální daně a doplať rozdíl do ${neededBand}. pásma.`;
  } else if (level === "danger") {
    message = income + pending > limit
      ? `Pozor, až přijdou neuhrazené faktury (${kc(pending)}), limit ${band}. pásma překročíš o ${kc(income + pending - limit)}.`
      : `Pozor, s neuhrazenými fakturami jsi těsně pod limitem. Po jejich úhradě zbude ${kc(limit - income - pending)}.`;
  } else if (level === "watch" && projected > limit) {
    message = `Při současném tempu limit do konce roku překročíš (odhad ${kc(projected)}).`;
  }
  return {
    year, band, limit, income, pending, ratio, projected,
    remaining: Math.max(0, limit - income), level, neededBand,
    monthly: monthlyPayment(year, band, eetOff), message,
  };
}

export function vatState(db: Db, year: number) {
  const turnover = incomeIssued(db, year);
  return {
    turnover,
    limit: VAT_LIMIT,
    ratio: turnover / VAT_LIMIT,
    level: turnover > VAT_LIMIT ? "over" : turnover > VAT_LIMIT * 0.85 ? "watch" : "ok",
    immediate: turnover > VAT_LIMIT_IMMEDIATE,
  } as const;
}
