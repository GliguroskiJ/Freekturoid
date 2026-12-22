import type { Company, Db, EmailTemplates, Entity } from "./types";
import type { AresSubject } from "./lookup";

/** Právní formy z číselníku ČSÚ, které ARES vrací jako kód. */
const LEGAL_FORMS: Record<string, string> = {
  "101": "živnostník", "105": "podnikatel podle zvláštního zákona", "107": "zemědělský podnikatel", "424": "zahraniční podnikatel", "425": "zahraniční podnikatel",
  "111": "veřejná obchodní společnost", "112": "společnost s ručením omezeným", "113": "komanditní společnost", "117": "nadace", "118": "nadační fond",
  "121": "akciová společnost", "141": "obecně prospěšná společnost", "145": "společenství vlastníků jednotek", "161": "ústav", "205": "družstvo",
  "301": "státní podnik", "331": "příspěvková organizace", "421": "odštěpný závod zahraniční firmy", "501": "odštěpný závod", "641": "školská právnická osoba", "706": "spolek",
  "736": "pobočný spolek", "751": "zájmové sdružení", "801": "obec", "932": "evropská společnost", "933": "evropská družstevní společnost",
};

/** Kódy fyzických osob. Všechno ostatní je právnická osoba. */
const PERSON_FORMS = new Set(["100", "101", "102", "103", "104", "105", "106", "107", "108", "424", "425"]);
const PROFIT_FORMS = new Set(["111", "112", "113", "121", "205", "932", "933"]);

const ending = (forms: string, flags = "i") => new RegExp(`(?:^|[\\s,])(?:${forms})$`, flags);
const SUFFIXES: [RegExp, string][] = [
  [ending("s\\.?\\s?r\\.?\\s?o\\.?|spol\\.\\s*s\\s*r\\.?\\s*o\\.?|společnost s ručením omezeným"), "112"],
  [ending("a\\.\\s?s\\.?|akciová společnost"), "121"],
  [ending("v\\.\\s?o\\.\\s?s\\.?|veřejná obchodní společnost"), "111"],
  [ending("k\\.\\s?s\\.?|kom\\.\\s?spol\\.?|komanditní společnost"), "113"],
  [ending("družstvo"), "205"],
  [ending("z\\.\\s?s\\.?|spolek"), "706"],
  [ending("z\\.\\s?ú\\.?"), "161"],
  [ending("o\\.\\s?p\\.\\s?s\\.?"), "141"],
  [ending("SE", ""), "932"],
];

/** Právní forma podle názvu, když ji ARES neřekne. Prázdné = nepoznáno. */
export function legalFormFromName(name: string): string {
  const n = name.trim().replace(/\s*(v likvidaci)$/i, "").replace(/,$/, "");
  return SUFFIXES.find(([re]) => re.test(n))?.[1] ?? "";
}

export const legalFormName = (code: string) => LEGAL_FORMS[code] ?? "";
export const entityOf = (legalForm: string): Entity => (!legalForm || PERSON_FORMS.has(legalForm) ? "person" : "company");
/** Firma založená za účelem zisku, která si ho může vyplatit společníkům. */
export const paysDividends = (c: Company) => c.entity === "company" && (!c.legalForm || PROFIT_FORMS.has(c.legalForm));
export const isCompany = (db: Db) => db.company.entity === "company";

const COURTS: Record<string, string> = {
  MSPH: "Městským soudem v Praze", KSCB: "Krajským soudem v Českých Budějovicích", KSPL: "Krajským soudem v Plzni", KSUL: "Krajským soudem v Ústí nad Labem",
  KSHK: "Krajským soudem v Hradci Králové", KSBR: "Krajským soudem v Brně", KSOS: "Krajským soudem v Ostravě",
};

export const PERSON_REGISTRATION = "Fyzická osoba zapsaná v živnostenském rejstříku.";

/** Věta o zápisu v obchodním rejstříku, kterou musí mít firma na faktuře (§ 435 občanského zákoníku). */
export function registrationText(fileMark: string): string {
  const m = /^\s*([A-Z][A-Za-z]{0,3})\s+(\d+)\s*(?:\/\s*([A-Z]+))?\s*$/.exec(fileMark);
  if (!m) return "";
  const [, section, insert, code] = m;
  // nadace, spolky a ústavy mají vlastní rejstříky, obecné pojmenování platí pro všechny
  const register = /^(A|B|C|Dr|H|AF|Pr)$/.test(section!) ? "obchodním rejstříku" : "veřejném rejstříku";
  const court = code && COURTS[code];
  return court
    ? `Zapsáno v ${register} vedeném ${court}, oddíl ${section}, vložka ${insert}.`
    : `Zapsáno v ${register}, oddíl ${section}, vložka ${insert}${code ? `, spisová značka ${section} ${insert}/${code}` : ""}.`;
}

/** Firma musí mít na dokladech zápis v rejstříku. Vrací true, když chybí. */
export const registrationMissing = (c: Company) => c.entity === "company" && !/vložka\s*\d+/i.test(c.registration);

/** Doplní údaje z ARES a podle právní formy pozná, jestli jde o firmu, nebo OSVČ. */
export function applyAres(c: Company, a: AresSubject): Company {
  const legalForm = a.legalForm || legalFormFromName(a.name);
  const entity = legalForm ? entityOf(legalForm) : c.entity;
  const sameSubject = c.ico.replace(/\D/g, "").padStart(8, "0") === a.ico && c.entity === entity;
  const generated = !c.registration.trim() || c.registration === PERSON_REGISTRATION || !sameSubject;
  const registration = a.fileMark ? registrationText(a.fileMark) || c.registration : generated ? (entity === "person" ? PERSON_REGISTRATION : "") : c.registration;
  return {
    ...c, name: a.name, ico: a.ico, dic: a.dic, street: a.street, city: a.city, zip: a.zip, country: a.country, entity, legalForm, registration,
    vatMode: a.vatPayer && c.vatMode === "none" ? "payer" : c.vatMode,
  };
}

/** Firma o sobě píše v množném čísle, živnostník v jednotném. */
const PERSON_TEMPLATES: EmailTemplates = {
  invoiceSubject: "Faktura {cislo}",
  invoiceBody:
    "Dobrý den,\n\nv příloze posílám fakturu {cislo} na částku {castka} se splatností {splatnost}.\n\nDěkuji a přeji hezký den\n{ja}",
  reminderSubject: "Upomínka: faktura {cislo} je po splatnosti",
  reminderBody:
    "Dobrý den,\n\ndovoluji si připomenout fakturu {cislo} na částku {castka}, která byla splatná {splatnost} a zatím u ní neeviduji úhradu. Fakturu posílám znovu v příloze.\n\nPokud jste ji mezitím uhradili, berte prosím tento e-mail jako bezpředmětný.\n\nDěkuji\n{ja}",
  thanksSubject: "Děkuji za úhradu faktury {cislo}",
  thanksBody: "Dobrý den,\n\npotvrzuji přijetí platby {castka} za fakturu {cislo}. Děkuji.\n\n{ja}",
};
const COMPANY_TEMPLATES: EmailTemplates = {
  invoiceSubject: "Faktura {cislo}",
  invoiceBody:
    "Dobrý den,\n\nv příloze posíláme fakturu {cislo} na částku {castka} se splatností {splatnost}.\n\nDěkujeme a přejeme hezký den\n{ja}",
  reminderSubject: "Upomínka: faktura {cislo} je po splatnosti",
  reminderBody:
    "Dobrý den,\n\ndovolujeme si připomenout fakturu {cislo} na částku {castka}, která byla splatná {splatnost} a zatím u ní neevidujeme úhradu. Fakturu posíláme znovu v příloze.\n\nPokud jste ji mezitím uhradili, berte prosím tento e-mail jako bezpředmětný.\n\nDěkujeme\n{ja}",
  thanksSubject: "Děkujeme za úhradu faktury {cislo}",
  thanksBody: "Dobrý den,\n\npotvrzujeme přijetí platby {castka} za fakturu {cislo}. Děkujeme.\n\n{ja}",
};
export const defaultTemplates = (e: Entity): EmailTemplates => ({ ...(e === "company" ? COMPANY_TEMPLATES : PERSON_TEMPLATES) });

/** Přepne data na OSVČ nebo firmu. Texty e-mailů mění jen tam, kde je uživatel neupravil. Mění db. */
export function setEntity(db: Db, entity: Entity) {
  const old = defaultTemplates(entity === "company" ? "person" : "company");
  const next = defaultTemplates(entity);
  for (const k of Object.keys(next) as (keyof EmailTemplates)[]) if (db.templates[k] === old[k]) db.templates[k] = next[k];
  db.company.entity = entity;
  if (entity === "company") {
    db.pausal.enabled = false; // paušální daň je jen pro fyzické osoby
    if (db.company.registration === PERSON_REGISTRATION) db.company.registration = "";
    if (entityOf(db.company.legalForm) === "person") db.company.legalForm = legalFormFromName(db.company.name);
  } else {
    if (!db.company.registration.trim()) db.company.registration = PERSON_REGISTRATION;
    if (entityOf(db.company.legalForm) === "company") db.company.legalForm = "";
  }
}
