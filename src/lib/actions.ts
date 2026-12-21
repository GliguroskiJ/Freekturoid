import { payInvoice, unpayInvoice } from "./bank";
import { invTotals } from "./calc";
import { backend } from "./backend";
import { savePdf } from "./docs";
import { money, today } from "./format";
import { getDb, log, update } from "./store";

export function markPaid(id: string, date = today(), amount?: number) {
  update((db) => {
    const inv = db.invoices.find((i) => i.id === id);
    if (!inv) return;
    const rem = invTotals(db, inv).remaining;
    const a = amount ?? rem;
    const full = payInvoice(db, inv, a, date, "manual");
    log(db, full ? `Faktura ${inv.number} označena jako zaplacená` : `Částečná úhrada ${money(a, inv.currency)} k faktuře ${inv.number}`, "paid");
  });
  savePdf(id).catch(() => {});
}

export function markUnpaid(id: string) {
  update((db) => {
    const inv = db.invoices.find((i) => i.id === id);
    if (inv) unpayInvoice(db, inv);
  });
  savePdf(id).catch(() => {});
}

export function cancelInvoice(id: string) {
  update((db) => {
    const inv = db.invoices.find((i) => i.id === id);
    if (inv) { inv.status = "cancelled"; log(db, `Faktura ${inv.number} stornována`, "warn"); }
  });
}

/** Smaže doklad. Vygenerované PDF odstraní, importované ponechá. */
export async function deleteInvoice(id: string) {
  const inv = getDb().invoices.find((i) => i.id === id);
  if (!inv) return;
  if (inv.pdfPath && !inv.imported) await backend.remove(inv.pdfPath).catch(() => {});
  update((db) => {
    db.invoices = db.invoices.filter((i) => i.id !== id);
    for (const m of db.movements) if (m.matchedInvoiceId === id) m.matchedInvoiceId = null;
  });
}
