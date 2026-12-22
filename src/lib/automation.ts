import type { Interval } from "./types";
import { backend } from "./backend";
import { applyMovements, fioFetch, fioRange } from "./bank";
import { invTotals, nextNumber, usesVat, vatFromGross } from "./calc";
import { cnbRate } from "./lookup";
import { imapDate, parseBankMail } from "./bankmail";
import { addDays, addMonths, count, daysBetween, fmtDate, money, plural, today, uid } from "./format";
import { getDb, getState, log, track, update } from "./store";
import { upcoming } from "./taxes";
import { invoiceFromRecurring, issue, savePdf, sendInvoiceMail, smtpReady } from "./docs";

export function advance(date: string, interval: Interval): string {
  switch (interval) {
    case "weekly": return addDays(date, 7);
    case "monthly": return addMonths(date, 1);
    case "quarterly": return addMonths(date, 3);
    case "halfyearly": return addMonths(date, 6);
    case "yearly": return addMonths(date, 12);
  }
}

/** Vystaví pravidelné faktury a náklady, kterým nastal termín. */
export async function runRecurring(): Promise<number> {
  const t = today();
  const due = getDb().recurring.filter((r) => r.active && r.nextDate <= t && (!r.endDate || r.nextDate <= r.endDate));
  if (!due.length) return 0;
  const created: { id: string; autoSend: boolean }[] = [];
  const rates = new Map<string, number>();
  for (const r of due) if (r.currency !== "CZK") rates.set(r.currency, await cnbRate(r.currency, t).catch(() => 1));
  update((db) => {
    for (const r0 of due) {
      const r = db.recurring.find((x) => x.id === r0.id)!;
      let guard = 0;
      while (r.nextDate <= t && (!r.endDate || r.nextDate <= r.endDate) && guard++ < 24) {
        if (r.kind === "invoice") {
          const inv = invoiceFromRecurring(db, r, r.nextDate);
          inv.exchangeRate = rates.get(r.currency) ?? 1;
          issue(db, inv);
          db.invoices.push(inv);
          created.push({ id: inv.id, autoSend: r.autoSend });
          log(db, `Pravidelná faktura ${inv.number} vystavena (${r.name})`);
        } else {
          db.expenses.push({
            id: uid(), number: nextNumber(db.numbering.expense, r.nextDate, db.expenses.map((e) => e.number)),
            supplierId: r.contactId, supplierName: db.contacts.find((c) => c.id === r.contactId)?.name || r.name,
            description: r.name, category: r.category, issueDate: r.nextDate, dueDate: addDays(r.nextDate, r.dueDays),
            paidDate: null, amount: r.amount, vatAmount: usesVat(db) ? vatFromGross(r.amount, r.vatRate || 0) : 0, currency: r.currency, exchangeRate: rates.get(r.currency) ?? 1,
            vs: "", taxDeductible: true, tags: [], attachments: [], note: "", recurringId: r.id, createdAt: new Date().toISOString(),
          });
          log(db, `Pravidelný náklad zapsán (${r.name})`);
        }
        r.lastGenerated = r.nextDate;
        r.nextDate = advance(r.nextDate, r.interval);
      }
    }
  });
  for (const c of created) {
    await savePdf(c.id).catch(() => {});
    if (c.autoSend && smtpReady()) await sendInvoiceMail(c.id, "invoice").catch(() => {});
  }
  if (created.length) backend.notify("Pravidelné faktury", `${plural(created.length, "Vystavena", "Vystaveny", "Vystaveno")} ${count(created.length, "faktura", "faktury", "faktur")}.`);
  return created.length;
}

let bankBusy = false;

/** Stáhne pohyby z banky a spáruje je. Vrací počet nově zaplacených faktur. */
export async function runBankCheck(manual = false): Promise<{ paid: number; movements: number }> {
  if (bankBusy) return { paid: 0, movements: 0 };
  const { local } = getState();
  const accounts = getDb().bankAccounts.filter((a) => local.fioTokens[a.id]);
  const mail = local.bankMail.enabled && local.bankMail.username && local.bankMail.password ? local.bankMail : null;
  if (!accounts.length && !mail) {
    if (manual) throw new Error("Kontrola plateb není nastavená. Připoj ji v sekci Banka.");
    return { paid: 0, movements: 0 };
  }
  bankBusy = true;
  try {
    return await track(async () => {
      const { from, to } = fioRange(getDb().bank.lastCheck);
      const all: import("./types").BankMovement[] = [];
      for (const a of accounts) all.push(...(await fioFetch(local.fioTokens[a.id]!, a.id, from, to)));
      if (mail) {
        const mails = await backend.imapFetch({ host: mail.host, port: mail.port, username: mail.username, password: mail.password, from: mail.from, since: imapDate(from) });
        const accId = mail.accountId || getDb().bankAccounts[0]?.id || "";
        for (const m of mails) {
          const mv = parseBankMail(m, accId);
          if (mv) all.push(mv);
        }
      }
      let paid: ReturnType<typeof applyMovements>["paid"] = [];
      let movements = 0;
      update((db) => {
        const r = applyMovements(db, all);
        paid = r.paid;
        movements = r.newMovements;
        db.bank.lastCheck = new Date().toISOString();
        for (const p of r.paid)
          log(db, p.full ? `Faktura ${p.invoice.number} zaplacena (${money(p.movement.amount, p.movement.currency)})` : `Částečná úhrada faktury ${p.invoice.number} (${money(p.movement.amount, p.movement.currency)})`, "paid");
    });
    for (const p of paid) {
      backend.notify(
        p.full ? "Faktura zaplacena" : "Přišla částečná úhrada",
        `${p.invoice.client.name} · ${p.invoice.number} · ${money(p.movement.amount, p.movement.currency)}`,
      );
      savePdf(p.invoice.id).catch(() => {});
      if (p.full && getDb().reminders.thankYou && smtpReady() && p.invoice.client.email) sendInvoiceMail(p.invoice.id, "thanks").catch(() => {});
    }
    return { paid: paid.length, movements };
    });
  } finally {
    bankBusy = false;
  }
}

/** Automatické upomínky po splatnosti (jen když jsou zapnuté a je nastavený e-mail). */
export async function runReminders(): Promise<number> {
  const db = getDb();
  if (!db.reminders.enabled || !smtpReady()) return 0;
  const t = today();
  let sent = 0;
  for (const inv of db.invoices) {
    if (inv.status !== "open" || inv.type === "credit" || !inv.client.email || !inv.sentAt) continue;
    const contact = db.contacts.find((c) => c.id === inv.contactId);
    if (contact && !contact.remindersEnabled) continue;
    if (inv.reminders.length >= db.reminders.max) continue;
    if (invTotals(db, inv).remaining <= 0) continue;
    const overdue = daysBetween(inv.dueDate, t);
    const last = inv.reminders[inv.reminders.length - 1];
    const dueNow = last ? daysBetween(last.slice(0, 10), t) >= db.reminders.repeatDays : overdue >= db.reminders.firstAfterDays;
    if (!dueNow) continue;
    try {
      await sendInvoiceMail(inv.id, "reminder");
      sent++;
    } catch {
      /* zkusí se příště */
    }
  }
  return sent;
}

/** Tři dny před daňovým termínem pošle jedno upozornění. */
export function runDeadlineNotices() {
  const due = upcoming(getDb(), today(), 3).filter((d) => !getDb().taxes.notified.includes(d.id));
  if (!due.length) return;
  for (const d of due) backend.notify(d.title, `Termín je ${fmtDate(d.date)}${d.amount && d.amount > 0 ? `, k zaplacení ${money(d.amount, "CZK", { whole: true })}` : ""}.`);
  update((db) => { db.taxes.notified.push(...due.map((d) => d.id)); });
}

let ticking = false;
/** Všechny pravidelné úlohy pro právě otevřenou firmu. */
export async function runAll() {
  if (ticking) return;
  ticking = true;
  try {
    await track(async () => {
      await runRecurring().catch(() => {});
      if (getDb().bank.autoCheck) await runBankCheck().catch(() => {});
      await runReminders().catch(() => {});
      runDeadlineNotices();
    });
  } finally {
    ticking = false;
  }
}

let started = false;
let last = 0;
export function startAutomation() {
  setTimeout(() => { last = Date.now(); runAll(); }, 2500);
  if (started) return;
  started = true;
  setInterval(() => {
    const every = Math.max(2, getDb().bank.intervalMinutes) * 60000;
    if (Date.now() - last >= every) {
      last = Date.now();
      runAll();
    }
  }, 30000);
}
