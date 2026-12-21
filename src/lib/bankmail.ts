import type { BankMovement } from "./types";
import { toISO } from "./format";

const strip = (html: string) =>
  html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<br\s*\/?>|<\/(p|div|tr|td|li|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/[ \t\u00a0\u202f]+/g, " ");

export function parseAmount(s: string): number {
  let t = s.replace(/[\s\u00a0\u202f]/g, "");
  // 1.500,00 | 1,500.00 | 1500,00 | 21,000
  if (/,\d{2}$/.test(t)) t = t.replace(/\./g, "").replace(",", ".");
  else if (/\.\d{2}$/.test(t)) t = t.replace(/,/g, "");
  else t = t.replace(/[.,]/g, "");
  const n = Number(t);
  return Number.isFinite(n) ? n : 0;
}

const AMOUNT = /([+\-−–]?\s?\d[\d\s\u00a0\u202f.,]*\d|\d)\s?(Kč|CZK|EUR|€|USD)/i;

/**
 * Vytěží pohyb z e-mailového avíza banky (Air Bank „Informace o změně zůstatku“ a podobná).
 * Parser je záměrně tolerantní: hledá částku, směr platby a variabilní symbol.
 */
export function parseBankMail(mail: { id: string; date: number; subject: string; body: string }, accountId: string): BankMovement | null {
  const text = strip(`${mail.subject}\n${mail.body}`);
  const lower = text.toLowerCase();
  const incoming = /příchozí|připsán|přišl|přijat|navýšen|zvýšil|kredit/.test(lower);
  const outgoing = /odchozí|odepsán|odešl|snížil|snížen|zaplatili jste|platba kartou|debet/.test(lower);
  if (!incoming && !outgoing) return null;

  // částka: nejdřív u klíčových slov, zůstatek ignorujeme
  const lines = text.split(/\n/).map((l) => l.trim()).filter(Boolean);
  let amountStr: string | null = null;
  let currency = "CZK";
  const pick = (l: string) => {
    const m = AMOUNT.exec(l);
    if (!m) return false;
    amountStr = m[1]!;
    currency = /eur|€/i.test(m[2]!) ? "EUR" : /usd/i.test(m[2]!) ? "USD" : "CZK";
    return true;
  };
  for (const l of lines) if (/částk|úhrad|platb|připsán|odepsán|přišl|odešl/i.test(l) && !/zůstat/i.test(l) && pick(l)) break;
  if (!amountStr) for (const l of lines) if (!/zůstat/i.test(l) && pick(l)) break;
  if (!amountStr) return null;
  let amount = Math.abs(parseAmount(String(amountStr).replace(/[−–]/g, "-")));
  if (!amount) return null;
  if (outgoing && !incoming) amount = -amount;
  else if (incoming && outgoing && /^\s?[-−–]/.test(String(amountStr))) amount = -amount;

  const vs = /(?:variabiln[íi]\s*symbol|\bVS)\s*[:\-]?\s*(\d{1,10})/i.exec(text)?.[1] ?? "";
  const counterAccount = /(?:z\s*účtu|protiúčet|účet\s*(?:plátce|odesílatele|protistrany))\s*[:\-]?\s*((?:\d{1,6}-)?\d{2,10}\s*\/\s*\d{4})/i.exec(text)?.[1]?.replace(/\s/g, "") ?? "";
  const counterName = /(?:název\s*(?:proti)?účtu|plátce|odesílatel|od)\s*[:\-]\s*([^\n]{2,60})/i.exec(text)?.[1]?.trim() ?? "";
  const message = /(?:zpráva(?:\s*pro\s*příjemce)?|poznámka)\s*[:\-]\s*([^\n]{1,140})/i.exec(text)?.[1]?.trim() ?? "";
  return {
    id: `mail-${mail.id}`,
    accountId,
    date: toISO(new Date((mail.date || Date.now() / 1000) * 1000)),
    amount, currency, vs, counterAccount, counterName, message,
    matchedInvoiceId: null, matchedExpenseId: null, ignored: false,
  };
}

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** Datum ve tvaru pro IMAP SEARCH (např. 5-Dec-2026). */
export function imapDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d}-${MON[(m || 1) - 1]}-${y}`;
}
