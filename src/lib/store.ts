import { useSyncExternalStore } from "react";
import type { Contact, Db, Invoice, Line, LocalSettings } from "./types";
import { backend, join } from "./backend";
import { today, uid } from "./format";

export const DATA_FOLDER = ".freekturoid";

export function emptyDb(): Db {
  return {
    version: 1,
    company: {
      name: "", ico: "", dic: "", street: "", city: "", zip: "", country: "Česká republika",
      email: "", phone: "", web: "", registration: "Fyzická osoba zapsaná v živnostenském rejstříku.",
      vatMode: "none", logo: "", accent: "#F0461E",
    },
    bankAccounts: [],
    numbering: { invoice: "YYYYNN", proforma: "ZYYYYNN", credit: "DYYYYNN", expense: "NYYYYNNN" },
    defaults: {
      dueDays: 14, note: "", footerNote: "", currency: "CZK", language: "cs", unit: "ks", vatRate: 21,
      pdfNamePattern: "{cislo}", invoiceSubfolder: "", expenseSubfolder: "Náklady",
    },
    pausal: { enabled: true, band: 1, expenseRate: 60, eetOff: false, countBy: "paid" },
    reminders: { enabled: false, firstAfterDays: 3, repeatDays: 7, max: 3, thankYou: false },
    bank: { autoCheck: true, intervalMinutes: 15, lastCheck: null, tolerance: 0.5 },
    templates: {
      invoiceSubject: "Faktura {cislo}",
      invoiceBody:
        "Dobrý den,\n\nv příloze posílám fakturu {cislo} na částku {castka} se splatností {splatnost}.\n\nDěkuji a přeji hezký den\n{ja}",
      reminderSubject: "Upomínka: faktura {cislo} je po splatnosti",
      reminderBody:
        "Dobrý den,\n\ndovoluji si připomenout fakturu {cislo} na částku {castka}, která byla splatná {splatnost} a zatím u ní neeviduji úhradu. Fakturu posílám znovu v příloze.\n\nPokud jste ji mezitím uhradili, berte prosím tento e-mail jako bezpředmětný.\n\nDěkuji\n{ja}",
      thanksSubject: "Děkuji za úhradu faktury {cislo}",
      thanksBody: "Dobrý den,\n\npotvrzuji přijetí platby {castka} za fakturu {cislo}. Děkuji.\n\n{ja}",
    },
    contacts: [], invoices: [], expenses: [], items: [], recurring: [], movements: [], history: [],
    categories: ["Software a služby", "Kancelář", "Cestovné", "Telefon a internet", "Marketing", "Vybavení", "Ostatní"],
    activity: [],
  };
}

export function defaultLocal(): LocalSettings {
  return {
    dataDir: null, theme: "system", githubToken: "", fioTokens: {},
    smtp: { host: "", port: 465, username: "", password: "", security: "tls", fromName: "", fromEmail: "", bccSelf: true },
    bankMail: { enabled: false, host: "imap.gmail.com", port: 993, username: "", password: "", from: "airbank.cz", accountId: "" },
    autoUpdateCheck: true, skipUpdateVersion: "",
  };
}

interface State {
  ready: boolean;
  local: LocalSettings;
  db: Db;
  error: string | null;
}

let state: State = { ready: false, local: defaultLocal(), db: emptyDb(), error: null };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const set = (patch: Partial<State>) => {
  state = { ...state, ...patch };
  emit();
};

export const getState = () => state;
export const getDb = () => state.db;
export function useStore<T>(sel: (s: State) => T): T {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => sel(state),
  );
}
export const useDb = () => useStore((s) => s.db);
export const useLocal = () => useStore((s) => s.local);

let configPath = "";
const dbPath = (dir: string) => join(dir, DATA_FOLDER, "db.json");

function merge<T>(base: T, over: any): T {
  if (over === null || over === undefined) return base;
  if (Array.isArray(base) || typeof base !== "object" || base === null) return over as T;
  const out: any = { ...base };
  for (const k of Object.keys(over)) out[k] = k in (base as any) ? merge((base as any)[k], over[k]) : over[k];
  return out;
}

export async function init() {
  try {
    configPath = join(await backend.configDir(), "settings.json");
    const raw = await backend.readText(configPath);
    const local = raw ? merge(defaultLocal(), JSON.parse(raw)) : defaultLocal();
    let db = emptyDb();
    if (local.dataDir) {
      const d = await backend.readText(dbPath(local.dataDir));
      if (d) {
        db = merge(emptyDb(), JSON.parse(d));
        // jedna záloha denně
        const b = join(local.dataDir, DATA_FOLDER, "zalohy", `db-${today()}.json`);
        if (!(await backend.exists(b))) await backend.writeText(b, d).catch(() => {});
      }
    }
    set({ ready: true, local, db });
  } catch (err) {
    set({ ready: true, error: String(err) });
  }
}

export async function saveLocal(patch: Partial<LocalSettings>) {
  const local = { ...state.local, ...patch };
  set({ local });
  await backend.writeText(configPath, JSON.stringify(local, null, 2));
}

/** Nastaví datovou složku. Pokud v ní už data jsou, načte je. */
export async function setDataDir(dir: string) {
  const existing = await backend.readText(dbPath(dir));
  const db = existing ? merge(emptyDb(), JSON.parse(existing)) : state.db;
  await saveLocal({ dataDir: dir });
  set({ db });
  if (!existing) await flush();
  return !!existing;
}

let timer: ReturnType<typeof setTimeout> | null = null;
let saving: Promise<void> = Promise.resolve();

export async function flush() {
  if (timer) clearTimeout(timer);
  timer = null;
  const dir = state.local.dataDir;
  if (!dir) return;
  const snapshot = JSON.stringify(state.db, null, 1);
  saving = saving
    .then(() => backend.writeText(dbPath(dir), snapshot))
    .catch((err) => set({ error: `Data se nepodařilo uložit: ${err}` }));
  await saving;
}

/** Změní data. Funkce dostane kopii, kterou může libovolně upravit. */
export function update(fn: (db: Db) => void) {
  const db = structuredClone(state.db);
  fn(db);
  set({ db });
  if (timer) clearTimeout(timer);
  timer = setTimeout(flush, 400);
}

export function log(db: Db, text: string, kind: Db["activity"][number]["kind"] = "info") {
  db.activity.unshift({ at: new Date().toISOString(), text, kind });
  if (db.activity.length > 200) db.activity.length = 200;
}

export const clearError = () => set({ error: null });

// ---------- továrny ----------

export const newLine = (db: Db): Line => ({
  id: uid(), name: "", qty: 1, unit: db.defaults.unit, unitPrice: 0, vatRate: db.company.vatMode === "payer" ? db.defaults.vatRate : 0,
});

export function newContact(): Contact {
  return {
    id: uid(), name: "", ico: "", dic: "", street: "", city: "", zip: "", country: "Česká republika", email: "", phone: "",
    web: "", contactPerson: "", note: "", dueDays: null, currency: null, language: null, type: "customer",
    remindersEnabled: true, createdAt: new Date().toISOString(),
  };
}

export const snapshot = (c: Contact): Invoice["client"] => ({
  name: c.name, ico: c.ico, dic: c.dic, street: c.street, city: c.city, zip: c.zip, country: c.country, email: c.email,
});
