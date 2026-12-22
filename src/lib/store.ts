import { useSyncExternalStore } from "react";
import type { Contact, Db, Invoice, Line, LocalSettings, Subject } from "./types";
import { backend, join } from "./backend";
import { today, uid } from "./format";
import { defaultTemplates, entityOf, legalFormFromName, PERSON_REGISTRATION, setEntity } from "./entity";

export const DATA_FOLDER = ".freekturoid";

export function emptyDb(): Db {
  return {
    version: 1,
    company: {
      entity: "person", legalForm: "", name: "", ico: "", dic: "", street: "", city: "", zip: "", country: "Česká republika",
      email: "", phone: "", web: "", registration: PERSON_REGISTRATION,
      vatMode: "none", logo: "", accent: "#F0461E", docColor: "#1A1A1A",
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
    taxes: { vatPeriod: "month", lastTax: 0, lossCarry: 0, filing: "electronic", employees: false, done: [], notified: [] },
    templates: defaultTemplates("person"),
    contacts: [], invoices: [], expenses: [], items: [], recurring: [], movements: [], history: [],
    categories: ["Software a služby", "Kancelář", "Cestovné", "Telefon a internet", "Marketing", "Vybavení", "Ostatní"],
    activity: [],
  };
}

const mailDefaults = (): Pick<LocalSettings, "smtp" | "bankMail"> => ({
  smtp: { host: "", port: 465, username: "", password: "", security: "tls", fromName: "", fromEmail: "", bccSelf: true },
  bankMail: { enabled: false, host: "imap.gmail.com", port: 993, username: "", password: "", from: "airbank.cz", accountId: "" },
});

export function defaultLocal(): LocalSettings {
  return { dataDir: null, subjects: [], theme: "system", githubToken: "", fioTokens: {}, ...mailDefaults(), autoUpdateCheck: true, skipUpdateVersion: "" };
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

/** Načte data a doplní, co starší verze neukládaly. */
export function readDb(raw: string): Db {
  const old = JSON.parse(raw);
  const db = merge(emptyDb(), old);
  if (!old.company?.entity) {
    const form = legalFormFromName(db.company.name);
    db.company.legalForm = form;
    if (entityOf(form) === "company") setEntity(db, "company");
  }
  return db;
}

export async function init() {
  let local = defaultLocal();
  try {
    configPath = join(await backend.configDir(), "settings.json");
    const raw = await backend.readText(configPath);
    if (raw) local = merge(local, JSON.parse(raw));
    let db = emptyDb();
    if (local.dataDir) {
      const d = await backend.readText(dbPath(local.dataDir));
      if (d) {
        db = readDb(d);
        // jedna záloha denně
        const b = join(local.dataDir, DATA_FOLDER, "zalohy", `db-${today()}.json`);
        if (!(await backend.exists(b))) await backend.writeText(b, d).catch(() => {});
      }
    }
    set({ ready: true, local: { ...local, subjects: withCurrent(local, db) }, db });
  } catch (err) {
    // poškozená data se nesmí přepsat prázdnými, složku proto necháme odpojenou
    set({ ready: true, local: { ...local, dataDir: null }, error: `Data se nepodařilo načíst: ${err}. Denní zálohy jsou ve složce .freekturoid/zalohy.` });
  }
}

export async function saveLocal(patch: Partial<LocalSettings>) {
  set({ local: { ...state.local, ...patch } });
  await writeLocal();
}

const writeLocal = () => backend.writeText(configPath, JSON.stringify(state.local, null, 2));

// ---------- více firem a živností ----------

/** Seznam subjektů s aktuálním zápisem toho, který je právě otevřený. */
function withCurrent(local: LocalSettings, db: Db): Subject[] {
  if (!local.dataDir || !db.company.name) return local.subjects;
  const cur: Subject = { dir: local.dataDir, name: db.company.name, ico: db.company.ico, entity: db.company.entity, smtp: local.smtp, bankMail: local.bankMail };
  return local.subjects.some((x) => x.dir === cur.dir) ? local.subjects.map((x) => (x.dir === cur.dir ? cur : x)) : [...local.subjects, cur];
}

let running = 0;
/** Úloha, která během běhu nesmí přijít o otevřená data (banka, pošta, PDF). */
export async function track<T>(fn: () => Promise<T>): Promise<T> {
  running++;
  try {
    return await fn();
  } finally {
    running--;
  }
}

/** Počká na rozběhnuté úlohy a uloží všechno, co se ještě nezapsalo. */
async function settle() {
  while (running > 0) await new Promise((r) => setTimeout(r, 80));
  while (timer) await flush();
  await saving;
}

/** Otevře firmu nebo živnost uloženou v dané složce. */
async function openDir(dir: string, db: Db) {
  await settle();
  const subjects = withCurrent(state.local, state.db);
  const known = subjects.find((x) => x.dir === dir);
  const mail = known ? { smtp: known.smtp, bankMail: known.bankMail } : mailDefaults();
  const local: LocalSettings = { ...state.local, ...mail, dataDir: dir, subjects };
  local.subjects = withCurrent(local, db);
  set({ local, db });
  await writeLocal();
}

export async function switchSubject(dir: string) {
  if (dir === state.local.dataDir) return;
  const raw = await backend.readText(dbPath(dir));
  if (!raw) throw new Error("Ve složce už nejsou data appky. Zkontroluj, jestli se nepřesunula.");
  await openDir(dir, readDb(raw));
}

/** Založí novou firmu nebo živnost. Když ve složce data už jsou, jen je otevře a vrátí true. */
export async function addSubject(dir: string, fill: (db: Db) => void): Promise<boolean> {
  const raw = await backend.readText(dbPath(dir));
  if (raw) {
    const db = readDb(raw);
    if (db.company.name) {
      await openDir(dir, db);
      return true;
    }
  }
  const db = emptyDb();
  fill(db);
  await openDir(dir, db);
  await flush();
  return false;
}

/** Odebere subjekt ze seznamu. Data ve složce zůstávají. */
export const forgetSubject = (dir: string) => saveLocal({ subjects: state.local.subjects.filter((x) => x.dir !== dir) });

/** Změní složku otevřeného subjektu. Pokud v ní už data jsou, otevře je místo toho. */
export async function setDataDir(dir: string) {
  const existing = await backend.readText(dbPath(dir));
  if (existing) {
    await openDir(dir, readDb(existing));
    return true;
  }
  await settle();
  const local = { ...state.local, dataDir: dir, subjects: state.local.subjects.filter((x) => x.dir !== state.local.dataDir) };
  set({ local: { ...local, subjects: withCurrent(local, state.db) } });
  await writeLocal();
  await flush();
  return false;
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
  if (state.local.dataDir !== dir) return;
  const me = state.local.subjects.find((x) => x.dir === dir);
  const c = state.db.company;
  if (c.name && (!me || me.name !== c.name || me.ico !== c.ico || me.entity !== c.entity)) await saveLocal({ subjects: withCurrent(state.local, state.db) });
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
