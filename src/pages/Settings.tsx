import { useEffect, useState } from "react";
import type { BankAccount } from "../lib/types";
import { flush, forgetSubject, saveLocal, switchSubject, update, useDb, useLocal } from "../lib/store";
import { applyAres, legalFormFromName, legalFormName, registrationMissing, setEntity } from "../lib/entity";
import { czIban, isValidIban, parseCzAccount } from "../lib/bank";
import { aresOwn } from "../lib/lookup";
import { formatNumber } from "../lib/calc";
import { backend, isTauri, join } from "../lib/backend";
import { today, uid } from "../lib/format";
import { checkUpdates, useUpdates } from "../lib/updates";
import { Button, Field, Icon, Input, NumInput, Page, Seg, Select, Setting, Switch, Textarea, useAction, useNav, useToast } from "../ui";
import { ENTITY_OPTIONS, VAT_OPTIONS } from "./Onboarding";

type Tab = "company" | "invoices" | "email" | "app";

export default function Settings() {
  const [tab, setTab] = useState<Tab>("company");
  return (
    <Page narrow title="Nastavení" actions={<Seg value={tab} onChange={setTab} options={[{ value: "company", label: "Údaje a účty" }, { value: "invoices", label: "Faktury" }, { value: "email", label: "E-mail a upomínky" }, { value: "app", label: "Appka a aktualizace" }]} />}>
      {tab === "company" && <Company />}
      {tab === "invoices" && <InvoiceSettings />}
      {tab === "email" && <Email />}
      {tab === "app" && <AppSettings />}
    </Page>
  );
}

function Company() {
  const db = useDb();
  const { busy, run } = useAction();
  const toast = useToast();
  const c = db.company;
  const company = c.entity === "company";
  const set = (k: keyof typeof c) => (v: string) => update((d) => { (d.company as any)[k] = v; });
  const pickLogo = () => run("logo", async () => {
    const [f] = await backend.pickFiles("Vyber logo", ["png", "jpg", "jpeg"]);
    if (!f) return;
    const b64 = await backend.readB64(f);
    if (b64.length > 700000) throw new Error("Logo je moc velké. Použij obrázek do 500 kB.");
    update((d) => { d.company.logo = `data:image/${/png$/i.test(f) ? "png" : "jpeg"};base64,${b64}`; });
  });
  return (
    <>
      <div className="card">
        <div className="card-head">
          <h2>Fakturační údaje</h2>
          <div className="row">
            {company && <span className="small muted">{legalFormName(c.legalForm)}</span>}
            <Seg value={c.entity} onChange={(v) => update((d) => { setEntity(d, v); })} options={ENTITY_OPTIONS} />
          </div>
        </div>
        <div className="card-body col" style={{ gap: 14 }}>
          <div className="row" style={{ alignItems: "flex-end" }}>
            <Field label="IČO" className="grow"><Input value={c.ico} onChange={set("ico")} /></Field>
            <Button icon="search" loading={busy === "ares"} disabled={busy === "ares"} onClick={() => run("ares", async () => { const a = await aresOwn(c.ico); if (!a) throw new Error("Tohle IČO v ARES není."); const next = applyAres(c, a); update((d) => { const was = d.company.entity; d.company = { ...next, entity: was }; if (next.entity !== was) setEntity(d, next.entity); }); toast(`Načteno z ARES: ${legalFormName(next.legalForm) || (next.entity === "company" ? "firma" : "OSVČ")}`); })}>Načíst z ARES</Button>
            <Field label="DIČ" className="grow"><Input value={c.dic} onChange={set("dic")} /></Field>
          </div>
          <Field label={company ? "Název firmy" : "Jméno"}><Input value={c.name} onChange={(v) => update((d) => { d.company.name = v; if (company) d.company.legalForm = legalFormFromName(v) || d.company.legalForm; })} /></Field>
          <div className="grid g4">
            <Field label={company ? "Sídlo" : "Ulice a číslo"} className="span2"><Input value={c.street} onChange={set("street")} /></Field>
            <Field label="PSČ"><Input value={c.zip} onChange={set("zip")} /></Field>
            <Field label="Město"><Input value={c.city} onChange={set("city")} /></Field>
          </div>
          <div className="grid g3">
            <Field label="E-mail"><Input value={c.email} onChange={set("email")} /></Field>
            <Field label="Telefon"><Input value={c.phone} onChange={set("phone")} /></Field>
            <Field label="Web"><Input value={c.web} onChange={set("web")} /></Field>
          </div>
          <Field label="Zápis v rejstříku" hint={registrationMissing(c) ? <span style={{ color: "var(--red)" }}>Firma ho musí mít na faktuře. Doplní se přes Načíst z ARES, nebo ho najdeš na justice.cz.</span> : "Tiskne se dole na faktuře."}><Input value={c.registration} onChange={set("registration")} /></Field>
          <Field label="DPH" style={{ maxWidth: 300 }}>
            <Select value={c.vatMode} onChange={(v) => update((d) => { d.company.vatMode = v; })} options={VAT_OPTIONS} />
          </Field>
        </div>
      </div>
      <div className="card">
        <div className="card-head"><h2>Vzhled faktury</h2></div>
        <div className="card-body" style={{ paddingTop: 6, paddingBottom: 6 }}>
          <Setting title="Logo" desc="PNG nebo JPG, tiskne se vlevo nahoře.">
            {c.logo && <img src={c.logo} alt="" style={{ height: 30, maxWidth: 120, objectFit: "contain" }} />}
            {c.logo && <Button sm variant="ghost" onClick={() => update((d) => { d.company.logo = ""; })}>Odebrat</Button>}
            <Button sm onClick={pickLogo}>Vybrat…</Button>
          </Setting>
          <Setting title="Barva dokladu" desc="Linky na faktuře v náhledu i v PDF.">
            {["#1A1A1A", "#F0461E", "#2C63D6", "#17864A", "#8B5CF6", "#DB2777", "#0E9AA7", "#B7791F"].map((col) => (
              <button key={col} aria-label={`Barva ${col}`} aria-pressed={c.docColor === col} className="swatch" onClick={() => update((d) => { d.company.docColor = col; })} style={{ width: 22, height: 22, borderRadius: "50%", background: col, border: 0, outline: c.docColor === col ? "2px solid var(--ink)" : "none", outlineOffset: 2 }} />
            ))}
          </Setting>
        </div>
      </div>
      <Accounts />
    </>
  );
}

function Accounts() {
  const db = useDb();
  const patch = (id: string, p: Partial<BankAccount>) => update((d) => { const a = d.bankAccounts.find((x) => x.id === id); if (a) Object.assign(a, p); });
  return (
    <div className="card">
      <div className="card-head"><h2>Bankovní účty</h2><Button sm icon="plus" onClick={() => update((d) => { d.bankAccounts.push({ id: uid(), name: d.bankAccounts.length ? "Další účet" : "Hlavní účet", number: "", iban: "", swift: "", currency: "CZK", isDefault: !d.bankAccounts.length }); })}>Přidat účet</Button></div>
      <div className="card-body col" style={{ gap: 16 }}>
        {db.bankAccounts.length === 0 && <div className="muted">Přidej účet, na který mají klienti platit. Objeví se na faktuře i v QR platbě.</div>}
        {db.bankAccounts.map((a) => (
          <div key={a.id} className="col" style={{ gap: 10, paddingBottom: 14, borderBottom: "1px solid var(--line)" }}>
            <div className="grid g4">
              <Field label="Název"><Input value={a.name} onChange={(v) => patch(a.id, { name: v })} /></Field>
              <Field label="Číslo účtu" hint={a.number && !parseCzAccount(a.number) ? "Tvar 123456789/0100" : undefined}><Input value={a.number} onChange={(v) => patch(a.id, { number: v.replace(/\s/g, ""), iban: czIban(v) || a.iban })} placeholder="123456789/0100" /></Field>
              <Field label="IBAN" hint={a.iban && !isValidIban(a.iban) ? "IBAN nevypadá platně" : undefined}><Input value={a.iban} onChange={(v) => patch(a.id, { iban: v.replace(/\s/g, "").toUpperCase() })} /></Field>
              <Field label="SWIFT / BIC"><Input value={a.swift} onChange={(v) => patch(a.id, { swift: v.toUpperCase() })} /></Field>
            </div>
            <div className="row">
              <Select style={{ width: 100 }} value={a.currency} onChange={(v) => patch(a.id, { currency: v })} options={["CZK", "EUR", "USD"].map((x) => ({ value: x, label: x }))} />
              <label className="row" style={{ gap: 6 }}><input type="radio" className="check" checked={a.isDefault} onChange={() => update((d) => { d.bankAccounts.forEach((x) => (x.isDefault = x.id === a.id)); })} />Výchozí účet</label>
              <div className="grow" />
              <Button sm variant="danger" icon="trash" onClick={() => update((d) => { d.bankAccounts = d.bankAccounts.filter((x) => x.id !== a.id); if (d.bankAccounts.length && !d.bankAccounts.some((x) => x.isDefault)) d.bankAccounts[0]!.isDefault = true; })}>Odebrat</Button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function InvoiceSettings() {
  const db = useDb();
  const n = db.numbering;
  const d0 = db.defaults;
  const setN = (k: keyof typeof n) => (v: string) => update((d) => { d.numbering[k] = v.toUpperCase().includes("N") ? v : d.numbering[k]; });
  const [draft, setDraft] = useState(n);
  const setD = <K extends keyof typeof d0>(k: K) => (v: (typeof d0)[K]) => update((d) => { d.defaults[k] = v; });
  const [cat, setCat] = useState("");
  return (
    <>
      <div className="card">
        <div className="card-head"><h2>Číselné řady</h2></div>
        <div className="card-body col" style={{ gap: 12 }}>
          <div className="muted small">Ve vzoru použij <span className="kbd">YYYY</span> nebo <span className="kbd">YY</span> pro rok, <span className="kbd">MM</span> pro měsíc a <span className="kbd">N</span> pro pořadí (počet N je počet číslic). Řada se s novým rokem čísluje znovu od jedné.</div>
          <div className="grid g4">
            {(["invoice", "proforma", "credit", "expense"] as const).map((k) => (
              <Field key={k} label={{ invoice: "Faktury", proforma: "Zálohové faktury", credit: "Opravné doklady", expense: "Náklady" }[k]} hint={`Např. ${formatNumber(draft[k].toUpperCase().includes("N") ? draft[k] : n[k], today(), 7)}`}>
                <Input className="num" value={draft[k]} onChange={(v) => { setDraft({ ...draft, [k]: v }); setN(k)(v); }} />
              </Field>
            ))}
          </div>
        </div>
      </div>
      <div className="card">
        <div className="card-head"><h2>Výchozí hodnoty</h2></div>
        <div className="card-body col" style={{ gap: 14 }}>
          <div className="grid g4">
            <Field label="Splatnost (dní)"><NumInput value={d0.dueDays} onChange={setD("dueDays")} /></Field>
            <Field label="Měna"><Select value={d0.currency} onChange={setD("currency")} options={["CZK", "EUR", "USD", "GBP"].map((x) => ({ value: x, label: x }))} /></Field>
            <Field label="Jazyk"><Select value={d0.language} onChange={setD("language")} options={[{ value: "cs", label: "Čeština" }, { value: "en", label: "Angličtina" }]} /></Field>
            <Field label="Měrná jednotka"><Input value={d0.unit} onChange={setD("unit")} /></Field>
          </div>
          {db.company.vatMode === "payer" && <Field label="Výchozí sazba DPH %" style={{ maxWidth: 200 }}><NumInput value={d0.vatRate} onChange={setD("vatRate")} /></Field>}
          <Field label="Text před položkami"><Textarea rows={2} value={d0.note} onChange={setD("note")} placeholder={db.company.entity === "company" ? "Fakturujeme vám za následující služby" : "Fakturuji vám za následující služby"} /></Field>
          <Field label="Poznámka pod položkami"><Textarea rows={2} value={d0.footerNote} onChange={setD("footerNote")} /></Field>
        </div>
      </div>
      <div className="card">
        <div className="card-head"><h2>Ukládání do složky</h2></div>
        <div className="card-body col" style={{ gap: 14 }}>
          <div className="grid g3">
            <Field label="Název PDF" hint="{cislo}, {klient}, {datum}"><Input value={d0.pdfNamePattern} onChange={(v) => setD("pdfNamePattern")(v || "{cislo}")} /></Field>
            <Field label="Podsložka faktur v roce" hint="Prázdné = přímo ve složce roku"><Input value={d0.invoiceSubfolder} onChange={setD("invoiceSubfolder")} /></Field>
            <Field label="Podsložka příloh nákladů"><Input value={d0.expenseSubfolder} onChange={setD("expenseSubfolder")} /></Field>
          </div>
        </div>
      </div>
      <div className="card">
        <div className="card-head"><h2>Kategorie nákladů</h2></div>
        <div className="card-body col" style={{ gap: 12 }}>
          <div className="row wrap" style={{ gap: 6 }}>
            {db.categories.map((c) => <span key={c} className="tag" style={{ height: 26, gap: 6 }}>{c}<button className="link muted" aria-label="Odebrat" onClick={() => update((d) => { d.categories = d.categories.filter((x) => x !== c); })}>×</button></span>)}
          </div>
          <div className="row"><Input style={{ maxWidth: 240 }} value={cat} onChange={setCat} placeholder="Nová kategorie" /><Button disabled={!cat.trim()} onClick={() => { update((d) => { if (!d.categories.includes(cat.trim())) d.categories.push(cat.trim()); }); setCat(""); }}>Přidat</Button></div>
        </div>
      </div>
    </>
  );
}

function Email() {
  const db = useDb();
  const local = useLocal();
  const { busy, run } = useAction();
  const [s, setS] = useState(local.smtp);
  const set = <K extends keyof typeof s>(k: K) => (v: (typeof s)[K]) => setS({ ...s, [k]: v });
  const tp = db.templates;
  const setT = (k: keyof typeof tp) => (v: string) => update((d) => { d.templates[k] = v; });
  const r = db.reminders;
  const preset = (host: string, port: number, security: typeof s.security) => setS({ ...s, host, port, security, username: s.username || s.fromEmail });
  return (
    <>
      <div className="card">
        <div className="card-head"><h2>Odesílání e-mailů</h2>
          <div className="row"><Button sm onClick={() => preset("smtp.gmail.com", 465, "tls")}>Gmail</Button><Button sm onClick={() => preset("smtp.seznam.cz", 465, "tls")}>Seznam</Button><Button sm onClick={() => preset("smtp.office365.com", 587, "starttls")}>Outlook</Button></div>
        </div>
        <div className="card-body col" style={{ gap: 14 }}>
          <div className="muted small">Faktury a upomínky odcházejí z tvé vlastní adresy přes SMTP. U Gmailu použij <button className="link" onClick={() => backend.openUrl("https://myaccount.google.com/apppasswords")}>heslo aplikace</button>, ne heslo k účtu. Heslo zůstává jen v tomto počítači.</div>
          <div className="grid g2">
            <Field label="Jméno odesílatele"><Input value={s.fromName} onChange={set("fromName")} placeholder={db.company.name} /></Field>
            <Field label="E-mail odesílatele"><Input value={s.fromEmail} onChange={set("fromEmail")} /></Field>
          </div>
          <div className="grid g4">
            <Field label="SMTP server" className="span2"><Input value={s.host} onChange={set("host")} placeholder="smtp.gmail.com" /></Field>
            <Field label="Port"><NumInput value={s.port} onChange={set("port")} /></Field>
            <Field label="Zabezpečení"><Select value={s.security} onChange={set("security")} options={[{ value: "tls", label: "SSL/TLS" }, { value: "starttls", label: "STARTTLS" }, { value: "none", label: "Žádné" }]} /></Field>
          </div>
          <div className="grid g2">
            <Field label="Uživatel"><Input value={s.username} onChange={set("username")} /></Field>
            <Field label="Heslo"><Input type="password" value={s.password} onChange={(v) => set("password")(v)} /></Field>
          </div>
          <div className="row between">
            <label className="row" style={{ gap: 8 }}><Switch on={s.bccSelf} onChange={set("bccSelf")} />Posílat mi skrytou kopii</label>
            <div className="row">
              <Button loading={busy === "test"} disabled={busy === "test" || !s.host || !s.fromEmail} onClick={() => run("test", async () => {
                await saveLocal({ smtp: s });
                await backend.sendEmail({ ...s, fromName: s.fromName || db.company.name, to: [s.fromEmail], bcc: [], subject: "Freekturoid: zkušební e-mail", body: "Odesílání e-mailů z Freekturoidu funguje.", attachments: [] });
              }, "Zkušební e-mail odeslán na tvoji adresu")}>{busy === "test" ? "Odesílám…" : "Poslat zkušební e-mail"}</Button>
              <Button variant="primary" onClick={() => run("save", () => saveLocal({ smtp: s }), "Uloženo")}>Uložit</Button>
            </div>
          </div>
        </div>
      </div>
      <div className="card">
        <div className="card-head"><h2>Automatické upomínky</h2><Switch on={r.enabled} onChange={(v) => update((d) => { d.reminders.enabled = v; })} /></div>
        <div className="card-body" style={{ paddingTop: 6, paddingBottom: 6 }}>
          <Setting title="První upomínka" desc="Kolik dní po splatnosti."><NumInput style={{ width: 80 }} value={r.firstAfterDays} onChange={(n) => update((d) => { d.reminders.firstAfterDays = n; })} /></Setting>
          <Setting title="Opakovat po" desc="Dní mezi upomínkami."><NumInput style={{ width: 80 }} value={r.repeatDays} onChange={(n) => update((d) => { d.reminders.repeatDays = n; })} /></Setting>
          <Setting title="Nejvýše upomínek" desc="Posílají se jen k fakturám, které jsi klientovi odeslal z appky."><NumInput style={{ width: 80 }} value={r.max} onChange={(n) => update((d) => { d.reminders.max = n; })} /></Setting>
        </div>
      </div>
      <div className="card">
        <div className="card-head"><h2>Texty e-mailů</h2></div>
        <div className="card-body col" style={{ gap: 14 }}>
          <div className="muted small">Proměnné: <span className="kbd">{"{cislo}"}</span> <span className="kbd">{"{castka}"}</span> <span className="kbd">{"{splatnost}"}</span> <span className="kbd">{"{klient}"}</span> <span className="kbd">{"{vs}"}</span> <span className="kbd">{"{ja}"}</span></div>
          <Field label="Faktura: předmět"><Input value={tp.invoiceSubject} onChange={setT("invoiceSubject")} /></Field>
          <Field label="Faktura: text"><Textarea rows={6} value={tp.invoiceBody} onChange={setT("invoiceBody")} /></Field>
          <Field label="Upomínka: předmět"><Input value={tp.reminderSubject} onChange={setT("reminderSubject")} /></Field>
          <Field label="Upomínka: text"><Textarea rows={6} value={tp.reminderBody} onChange={setT("reminderBody")} /></Field>
          <Field label="Poděkování za úhradu: předmět"><Input value={tp.thanksSubject} onChange={setT("thanksSubject")} /></Field>
          <Field label="Poděkování za úhradu: text"><Textarea rows={4} value={tp.thanksBody} onChange={setT("thanksBody")} /></Field>
        </div>
      </div>
    </>
  );
}

/** Firmy a živnosti vedené v appce. Každá má vlastní složku a data. */
function Subjects() {
  const local = useLocal();
  const nav = useNav();
  const { busy, run } = useAction();
  return (
    <div className="card">
      <div className="card-head"><h2>Firmy a živnosti</h2><Button sm icon="plus" onClick={() => nav({ page: "add-subject" })}>Přidat</Button></div>
      {local.subjects.map((x) => {
        const on = x.dir === local.dataDir;
        return (
          <div className="list-row" key={x.dir}>
            <div className="empty-icon" style={{ width: 34, height: 34, borderRadius: 10, margin: 0 }}><Icon name={x.entity === "company" ? "building" : "user"} size={17} /></div>
            <div className="grow">
              <b className="ellipsis">{x.name}</b>
              <div className="small muted ellipsis selectable">{x.dir}</div>
            </div>
            {on ? <span className="badge paid"><i className="dot" />Otevřená</span> : <>
              <Button sm variant="ghost" onClick={() => forgetSubject(x.dir)}>Odebrat ze seznamu</Button>
              <Button sm loading={busy === x.dir} disabled={!!busy} onClick={() => run(x.dir, () => switchSubject(x.dir))}>Otevřít</Button>
            </>}
          </div>
        );
      })}
      <div className="card-note">Odebráním se data ve složce nesmažou. Platby a termíny se hlídají vždy jen u otevřené firmy.</div>
    </div>
  );
}

function AppSettings() {
  const local = useLocal();
  const toast = useToast();
  const { busy, run } = useAction();
  const [version, setVersion] = useState("");
  const [token, setToken] = useState(local.githubToken);
  const upd = useUpdates();
  useEffect(() => { backend.version().then(setVersion); }, []);
  return (
    <>
      <Subjects />
      <div className="card">
        <div className="card-head"><h2>Aktualizace</h2><span className="badge">verze {version}</span></div>
        <div className="card-body col" style={{ gap: 14 }}>
          <div className="muted small">Nové verze se berou z GitHubu. Appka je hledá po spuštění, po probuzení počítače a každý den ve 12:00. Když nějakou najde, ukáže, co je nového, a nainstaluje ji až po tvém souhlasu.</div>
          <div className="row between">
            <label className="row" style={{ gap: 8 }}><Switch on={local.autoUpdateCheck} onChange={(v) => saveLocal({ autoUpdateCheck: v })} />Hledat aktualizace automaticky</label>
            <Button icon="refresh" loading={upd.phase === "checking"} disabled={upd.phase !== "idle" || !isTauri} onClick={async () => {
              await saveLocal({ githubToken: token, skipUpdateVersion: "" });
              checkUpdates("manual");
            }}>{upd.phase === "checking" ? "Hledám…" : "Zkontrolovat aktualizace"}</Button>
          </div>
          <details>
            <summary className="small muted" style={{ cursor: "pointer" }}>Soukromý repozitář</summary>
            <div className="col" style={{ gap: 10, marginTop: 10 }}>
              <div className="muted small">Dokud je repozitář na GitHubu soukromý, potřebuje appka token jen pro čtení (Fine-grained token, oprávnění Contents: Read-only pro tento repozitář). U veřejného repozitáře nech pole prázdné.</div>
              <div className="row" style={{ alignItems: "flex-end" }}>
                <Field label="GitHub token" className="grow"><Input type="password" value={token} onChange={(v) => setToken(v.trim())} placeholder="github_pat_…" /></Field>
                <Button onClick={() => backend.openUrl("https://github.com/settings/personal-access-tokens/new")}>Vytvořit token</Button>
                <Button variant="primary" onClick={() => run("save", () => saveLocal({ githubToken: token }), "Token uložen")}>Uložit</Button>
              </div>
            </div>
          </details>
        </div>
      </div>
      <div className="card">
        <div className="card-head"><h2>Vzhled</h2></div>
        <div className="card-body" style={{ paddingTop: 6, paddingBottom: 6 }}>
          <Setting title="Motiv"><Seg value={local.theme} onChange={(v) => saveLocal({ theme: v })} options={[{ value: "system", label: "Podle systému" }, { value: "light", label: "Světlý" }, { value: "dark", label: "Tmavý" }]} /></Setting>
        </div>
      </div>
      <div className="card">
        <div className="card-head"><h2>Data a zálohy</h2></div>
        <div className="card-body" style={{ paddingTop: 6, paddingBottom: 6 }}>
          <Setting title="Datová složka" desc={<span className="selectable">{local.dataDir}</span>}><Button sm onClick={() => run("open", async () => local.dataDir && backend.openPath(local.dataDir))}>Otevřít</Button></Setting>
          <Setting title="Denní zálohy" desc="Při prvním spuštění každý den se uloží kopie dat do .freekturoid/zalohy.">
            <Button sm onClick={() => run("open", async () => local.dataDir && backend.openPath(join(local.dataDir, ".freekturoid")))}>Zobrazit</Button>
          </Setting>
          <Setting title="Export všech dat" desc="Jeden soubor JSON se vším, co appka eviduje.">
            <Button sm icon="download" onClick={() => run("export", async () => {
              await flush();
              const p = await backend.saveDialog(`freekturoid-zaloha-${today()}.json`);
              if (!p || !local.dataDir) return;
              await backend.copy(join(local.dataDir, ".freekturoid", "db.json"), p);
              toast("Záloha uložena");
            })}>Exportovat</Button>
          </Setting>
        </div>
      </div>
      <div className="row muted small" style={{ justifyContent: "center", gap: 6 }}><Icon name="sparkle" size={13} /> Freekturoid {version}</div>
    </>
  );
}
