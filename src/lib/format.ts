import type { Lang } from "./types";

export const uid = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36);

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

const nf = new Intl.NumberFormat("cs-CZ", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nf0 = new Intl.NumberFormat("cs-CZ", { maximumFractionDigits: 0 });
const SYMBOL: Record<string, string> = { CZK: "Kč", EUR: "€", USD: "$", GBP: "£", PLN: "zł", CHF: "CHF" };

export function money(n: number, currency = "CZK", opts: { whole?: boolean; lang?: Lang } = {}): string {
  const whole = opts.whole ?? false;
  const s = (whole ? nf0 : nf).format(whole ? Math.round(n) : n).replace(/\u00a0|\u202f/g, "\u00a0");
  const sym = SYMBOL[currency] ?? currency;
  if (opts.lang === "en") return `${currency} ${new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)}`;
  return `${s}\u00a0${sym}`;
}

export const num = (n: number) =>
  new Intl.NumberFormat("cs-CZ", { maximumFractionDigits: 3 }).format(n);

export const today = () => toISO(new Date());
export function toISO(d: Date): string {
  const p = (x: number) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export function parseISO(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}
export function addDays(s: string, days: number): string {
  const d = parseISO(s);
  d.setDate(d.getDate() + days);
  return toISO(d);
}
export function addMonths(s: string, months: number): string {
  const d = parseISO(s);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + months);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last));
  return toISO(d);
}
export function daysBetween(a: string, b: string): number {
  return Math.round((parseISO(b).getTime() - parseISO(a).getTime()) / 86400000);
}
export function fmtDate(s: string | null | undefined, lang: Lang = "cs"): string {
  if (!s) return "—";
  const d = parseISO(s.slice(0, 10));
  if (lang === "en") return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  return `${d.getDate()}. ${d.getMonth() + 1}. ${d.getFullYear()}`;
}
export const yearOf = (s: string) => Number(s.slice(0, 4));
export const MONTHS = ["Led", "Úno", "Bře", "Dub", "Kvě", "Čvn", "Čvc", "Srp", "Zář", "Říj", "Lis", "Pro"];
export const MONTHS_FULL = ["leden", "únor", "březen", "duben", "květen", "červen", "červenec", "srpen", "září", "říjen", "listopad", "prosinec"];

export function safeFileName(s: string): string {
  return s.replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, " ").trim();
}

export function parseNum(v: string): number {
  const n = Number(String(v).replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter((w) => /^[\p{L}\d]/u.test(w))
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

export function hue(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
  return h;
}
