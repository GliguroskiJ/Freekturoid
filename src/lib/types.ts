export type VatMode = "none" | "payer" | "identified";
export type DocType = "invoice" | "proforma" | "credit";
export type InvoiceStatus = "draft" | "open" | "paid" | "cancelled";
export type Lang = "cs" | "en";

/** Kdo fakturuje: podnikající fyzická osoba, nebo právnická osoba. */
export type Entity = "person" | "company";

export interface Company {
  entity: Entity;
  /** Kód právní formy z ARES, např. 101 = živnostník, 112 = s.r.o. Prázdné = neznámá. */
  legalForm: string;
  name: string;
  ico: string;
  dic: string;
  street: string;
  city: string;
  zip: string;
  country: string;
  email: string;
  phone: string;
  web: string;
  registration: string;
  vatMode: VatMode;
  logo: string; // data URL
  accent: string; // staré nastavení, na doklad se nikdy nepromítalo
  /** Barva linek a celkové částky na dokladu. */
  docColor: string;
}

export interface BankAccount {
  id: string;
  name: string;
  number: string; // 123-4567890/0100
  iban: string;
  swift: string;
  currency: string;
  isDefault: boolean;
}

export interface Contact {
  id: string;
  name: string;
  ico: string;
  dic: string;
  street: string;
  city: string;
  zip: string;
  country: string;
  email: string;
  phone: string;
  web: string;
  contactPerson: string;
  note: string;
  dueDays: number | null;
  currency: string | null;
  language: Lang | null;
  type: "customer" | "supplier" | "both";
  remindersEnabled: boolean;
  createdAt: string;
}

export interface Line {
  id: string;
  name: string;
  qty: number;
  unit: string;
  unitPrice: number;
  vatRate: number;
}

export interface Payment {
  id: string;
  date: string;
  amount: number;
  source: "manual" | "bank";
  bankRef?: string;
}

export interface ClientSnapshot {
  name: string;
  ico: string;
  dic: string;
  street: string;
  city: string;
  zip: string;
  country: string;
  email: string;
}

export interface Invoice {
  id: string;
  type: DocType;
  number: string;
  status: InvoiceStatus;
  contactId: string | null;
  client: ClientSnapshot;
  issueDate: string;
  taxDate: string;
  dueDate: string;
  currency: string;
  exchangeRate: number;
  language: Lang;
  lines: Line[];
  note: string;
  footerNote: string;
  privateNote: string;
  vs: string;
  orderNumber: string;
  bankAccountId: string | null;
  paymentMethod: "bank" | "cash" | "card";
  tags: string[];
  payments: Payment[];
  relatedId: string | null;
  recurringId: string | null;
  sentAt: string | null;
  reminders: string[];
  pdfPath: string | null;
  /** Doklad načtený z existujícího PDF ve složce – PDF se nepřepisuje. */
  imported?: boolean;
  /** Přenesená daňová povinnost: faktura bez DPH, daň odvede odběratel. */
  reverseCharge?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Expense {
  id: string;
  number: string;
  supplierId: string | null;
  supplierName: string;
  description: string;
  category: string;
  issueDate: string;
  dueDate: string;
  paidDate: string | null;
  amount: number;
  vatAmount: number;
  currency: string;
  exchangeRate: number;
  vs: string;
  taxDeductible: boolean;
  tags: string[];
  attachments: string[]; // absolutní cesty
  note: string;
  recurringId: string | null;
  createdAt: string;
}

export interface PriceItem {
  id: string;
  name: string;
  unit: string;
  unitPrice: number;
  vatRate: number;
  currency: string;
}

export type Interval = "weekly" | "monthly" | "quarterly" | "halfyearly" | "yearly";

export interface Recurring {
  id: string;
  kind: "invoice" | "expense";
  name: string;
  contactId: string | null;
  lines: Line[];
  note: string;
  currency: string;
  interval: Interval;
  nextDate: string;
  endDate: string | null;
  dueDays: number;
  autoSend: boolean;
  active: boolean;
  lastGenerated: string | null;
  // pro náklady
  amount: number;
  category: string;
  /** Sazba DPH nákladu (jen u plátce), v částce je už započtená. */
  vatRate?: number;
}

export interface BankMovement {
  id: string; // ID pohybu z banky
  accountId: string;
  date: string;
  amount: number;
  currency: string;
  vs: string;
  counterAccount: string;
  counterName: string;
  message: string;
  matchedInvoiceId: string | null;
  matchedExpenseId: string | null;
  ignored: boolean;
}

export interface HistoryDoc {
  id: string;
  path: string;
  name: string;
  year: number;
  date: string;
  amount: number; // v CZK, zadává uživatel nebo vytěženo
  clientName: string;
  counts: boolean; // započítat do příjmů
  kind: "income" | "expense";
}

export interface EmailTemplates {
  invoiceSubject: string;
  invoiceBody: string;
  reminderSubject: string;
  reminderBody: string;
  thanksSubject: string;
  thanksBody: string;
}

export interface Db {
  version: number;
  company: Company;
  bankAccounts: BankAccount[];
  numbering: { invoice: string; proforma: string; credit: string; expense: string };
  defaults: {
    dueDays: number;
    note: string;
    footerNote: string;
    currency: string;
    language: Lang;
    unit: string;
    vatRate: number;
    pdfNamePattern: string;
    invoiceSubfolder: string;
    expenseSubfolder: string;
  };
  pausal: {
    enabled: boolean;
    band: 1 | 2 | 3;
    expenseRate: 80 | 60 | 40;
    eetOff: boolean;
    countBy: "paid" | "issued";
  };
  /** Daně firmy a termíny. Období DPH používá i OSVČ, která je plátce. */
  taxes: {
    vatPeriod: "month" | "quarter";
    /** Daň z posledního přiznání, podle ní se počítají zálohy na daň z příjmů. */
    lastTax: number;
    /** Daňová ztráta z minulých let, kterou jde odečíst. */
    lossCarry: number;
    filing: "paper" | "electronic" | "advisor";
    employees: boolean;
    /** Odškrtnuté termíny a termíny, na které už přišlo upozornění. */
    done: string[];
    notified: string[];
  };
  reminders: { enabled: boolean; firstAfterDays: number; repeatDays: number; max: number; thankYou: boolean };
  bank: { autoCheck: boolean; intervalMinutes: number; lastCheck: string | null; tolerance: number };
  templates: EmailTemplates;
  contacts: Contact[];
  invoices: Invoice[];
  expenses: Expense[];
  items: PriceItem[];
  recurring: Recurring[];
  movements: BankMovement[];
  history: HistoryDoc[];
  categories: string[];
  activity: { at: string; text: string; kind: "info" | "paid" | "mail" | "warn" }[];
}

/** Firma nebo živnost vedená v appce. Každá má vlastní složku, poštu i data. */
export interface Subject {
  dir: string;
  name: string;
  ico: string;
  entity: Entity;
  smtp: LocalSettings["smtp"];
  bankMail: LocalSettings["bankMail"];
}

/** Lokální nastavení počítače – neleží v datové složce (tokeny, hesla). */
export interface LocalSettings {
  dataDir: string | null;
  subjects: Subject[];
  theme: "system" | "light" | "dark";
  githubToken: string;
  fioTokens: Record<string, string>; // bankAccountId -> token
  smtp: {
    host: string;
    port: number;
    username: string;
    password: string;
    security: "tls" | "starttls" | "none";
    fromName: string;
    fromEmail: string;
    bccSelf: boolean;
  };
  /** Čtení bankovních avíz z e-mailu (IMAP). */
  bankMail: { enabled: boolean; host: string; port: number; username: string; password: string; from: string; accountId: string };
  autoUpdateCheck: boolean;
  /** Verze, kterou uživatel nechce nabízet. */
  skipUpdateVersion: string;
}
