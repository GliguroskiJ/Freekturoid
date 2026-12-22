import { backend } from "./backend";
import { toISO, parseISO } from "./format";

export interface AresSubject {
  name: string;
  ico: string;
  dic: string;
  street: string;
  city: string;
  zip: string;
  country: string;
  /** Kód právní formy (101 = živnostník, 112 = s.r.o.…) */
  legalForm: string;
  /** Spisová značka z obchodního rejstříku, např. „C 12345/MSPH“. */
  fileMark: string;
  vatPayer: boolean;
}

const ARES = "https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/ekonomicke-subjekty";

const fileMarkOf = (x: any): string => {
  const f = Array.isArray(x) ? x.find((i) => !i?.datumVymazu) ?? x[0] : x;
  if (!f) return "";
  if (typeof f === "string") return f;
  return f.oddil && f.vlozka ? `${f.oddil} ${f.vlozka}${f.soud ? `/${f.soud}` : ""}` : "";
};

export function mapAres(j: any): AresSubject {
  const s = j.sidlo || {};
  const house = [s.cisloDomovni, s.cisloOrientacni ? `${s.cisloOrientacni}${s.cisloOrientacniPismeno || ""}` : null]
    .filter(Boolean)
    .join("/");
  const street = [s.nazevUlice || s.nazevCastiObce || s.nazevObce, house].filter(Boolean).join(" ");
  return {
    name: j.obchodniJmeno || "",
    ico: j.ico || "",
    dic: j.dic || "",
    street,
    city: s.nazevObce || "",
    zip: s.psc ? String(s.psc).replace(/(\d{3})(\d{2})/, "$1 $2") : "",
    country: s.nazevStatu || "Česká republika",
    legalForm: String(j.pravniForma || ""),
    fileMark: (j.dalsiUdaje || []).map((d: any) => fileMarkOf(d?.spisovaZnacka)).find(Boolean) || "",
    vatPayer: j.seznamRegistraci?.stavZdrojeDph === "AKTIVNI",
  };
}

export async function aresByIco(ico: string): Promise<AresSubject | null> {
  const clean = ico.replace(/\D/g, "").padStart(8, "0");
  const r = await backend.http({ url: `${ARES}/${clean}`, headers: { Accept: "application/json" } });
  if (r.status === 404) return null;
  if (r.status >= 400) throw new Error(`ARES odpověděl chybou ${r.status}.`);
  return mapAres(JSON.parse(r.body));
}

/** Jen to, co patří do kontaktu. */
export const contactFields = ({ name, ico, dic, street, city, zip, country }: AresSubject) => ({ name, ico, dic, street, city, zip, country });

/** Údaje o sobě: k základu doplní zápis v obchodním rejstříku, který firma musí mít na faktuře. */
export async function aresOwn(ico: string): Promise<AresSubject | null> {
  const a = await aresByIco(ico);
  if (!a || a.fileMark) return a;
  try {
    const r = await backend.http({ url: `${ARES}-vr/${a.ico}`, headers: { Accept: "application/json" } });
    if (r.status < 400) a.fileMark = fileMarkOf(JSON.parse(r.body).zaznamy?.[0]?.spisovaZnacka);
  } catch {
    /* není v obchodním rejstříku nebo rejstřík neodpovídá */
  }
  return a;
}

export async function aresSearch(name: string): Promise<AresSubject[]> {
  const r = await backend.http({
    method: "POST",
    url: `${ARES}/vyhledat`,
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ obchodniJmeno: name, start: 0, pocet: 8 }),
  });
  if (r.status >= 400) return [];
  return (JSON.parse(r.body).ekonomickeSubjekty || []).map(mapAres);
}

const rateCache = new Map<string, Record<string, number>>();

/** Kurzy ČNB k danému dni (Kč za 1 jednotku měny). */
export async function cnbRates(date: string): Promise<Record<string, number>> {
  if (rateCache.has(date)) return rateCache.get(date)!;
  const d = parseISO(date);
  const q = `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.${d.getFullYear()}`;
  const r = await backend.http({
    url: `https://www.cnb.cz/cs/financni-trhy/devizovy-trh/kurzy-devizoveho-trhu/kurzy-devizoveho-trhu/denni_kurz.txt?date=${q}`,
  });
  if (r.status >= 400) throw new Error("Kurzy ČNB se nepodařilo načíst.");
  const out: Record<string, number> = { CZK: 1 };
  for (const line of r.body.split("\n").slice(2)) {
    const p = line.split("|");
    if (p.length >= 5) out[p[3]!] = Number(p[4]!.replace(",", ".")) / Number(p[2]);
  }
  rateCache.set(date, out);
  return out;
}

export async function cnbRate(currency: string, date: string): Promise<number> {
  if (currency === "CZK") return 1;
  const max = toISO(new Date());
  const rates = await cnbRates(date > max ? max : date);
  const r = rates[currency];
  if (!r) throw new Error(`ČNB kurz pro ${currency} nevyhlašuje.`);
  return Math.round(r * 1000) / 1000;
}

/** Ověření DIČ v evropském systému VIES. */
export async function viesCheck(dic: string): Promise<{ valid: boolean; name?: string } | null> {
  const m = /^([A-Z]{2})([A-Z0-9]+)$/.exec(dic.replace(/\s/g, "").toUpperCase());
  if (!m) return null;
  try {
    const r = await backend.http({
      url: `https://ec.europa.eu/taxation_customs/vies/rest-api/ms/${m[1]}/vat/${m[2]}`,
      headers: { Accept: "application/json" },
    });
    if (r.status >= 400) return null;
    const j = JSON.parse(r.body);
    return { valid: !!j.isValid, name: j.name };
  } catch {
    return null;
  }
}
