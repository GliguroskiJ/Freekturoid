import { useRef, useState } from "react";
import type { Entity, VatMode } from "../lib/types";
import { aresOwn } from "../lib/lookup";
import { applyAres, entityOf, legalFormFromName, legalFormName, PERSON_REGISTRATION, registrationMissing, setEntity } from "../lib/entity";
import { validIco } from "../lib/importer";
import { czIban, parseCzAccount } from "../lib/bank";
import { bandLimit, monthlyPayment } from "../lib/pausal";
import { backend } from "../lib/backend";
import { money, uid } from "../lib/format";
import { addSubject, emptyDb, useLocal } from "../lib/store";
import { Button, Field, Icon, Input, Seg, Select, Setting, Switch, useAction, useToast } from "../ui";

export const ENTITY_OPTIONS: { value: Entity; label: string }[] = [{ value: "person", label: "OSVČ" }, { value: "company", label: "Firma" }];

/** První spuštění a přidání další firmy. Podle IČO pozná, jestli jde o OSVČ, nebo firmu. */
export default function Onboarding({ onClose }: { onClose?: () => void }) {
  const local = useLocal();
  const toast = useToast();
  const [step, setStep] = useState(0);
  const [c, setC] = useState(() => emptyDb().company);
  const [found, setFound] = useState<string | null>(null);
  const [account, setAccount] = useState("");
  const [band, setBand] = useState<1 | 2 | 3>(1);
  const [rate, setRate] = useState<80 | 60 | 40>(60);
  const [pausal, setPausal] = useState(true);
  const [vatPeriod, setVatPeriod] = useState<"month" | "quarter">("month");
  const [employees, setEmployees] = useState(false);
  const [dir, setDir] = useState<string | null>(onClose ? null : local.dataDir);
  const asked = useRef("");
  const { busy, run } = useAction();
  const set = (k: keyof typeof c) => (v: string) => setC((p) => ({ ...p, [k]: v }));
  const year = new Date().getFullYear();
  const company = c.entity === "company";

  const lookup = (ico: string) => {
    asked.current = ico;
    return run("ares", async () => {
      const a = await aresOwn(ico);
      if (asked.current !== ico) return; // mezitím přepsané IČO
      if (!a) throw new Error("Tohle IČO v ARES není. Zkontroluj ho, nebo vyplň údaje ručně.");
      setC((p) => applyAres({ ...p, vatMode: "none" }, a));
      setFound(a.ico);
    });
  };

  const typeIco = (v: string) => {
    const ico = v.replace(/\D/g, "").slice(0, 8);
    asked.current = "";
    setFound(null);
    set("ico")(ico);
    if (validIco(ico)) lookup(ico);
  };

  const pickEntity = (entity: Entity) => {
    const db = { ...emptyDb(), company: { ...c } };
    setEntity(db, entity);
    setC(db.company);
  };

  // bez ARES napoví aspoň název: „Něco s.r.o.“ je firma
  const typeName = (name: string) => {
    const form = found ? "" : legalFormFromName(name);
    if (form && entityOf(form) === "company" && !company) setC((p) => ({ ...p, name, entity: "company", legalForm: form, registration: p.registration === PERSON_REGISTRATION ? "" : p.registration }));
    else set("name")(name);
  };

  const finish = () =>
    run("finish", async () => {
      if (!dir) throw new Error("Vyber hlavní složku.");
      const existed = await addSubject(dir, (db) => {
        db.company = c;
        setEntity(db, c.entity);
        db.pausal = { ...db.pausal, enabled: !company && pausal, band, expenseRate: rate };
        db.taxes = { ...db.taxes, vatPeriod, employees };
        if (account && parseCzAccount(account))
          db.bankAccounts = [{ id: uid(), name: "Hlavní účet", number: account.replace(/\s/g, ""), iban: czIban(account), swift: "", currency: "CZK", isDefault: true }];
      });
      if (existed) toast("Ve složce už byla data, appka je otevřela");
      onClose?.();
    });

  const facts = [legalFormName(c.legalForm) || (company ? "firma" : "OSVČ"), c.vatMode === "payer" ? "plátce DPH" : "", [c.street, c.city].filter(Boolean).join(", ")].filter(Boolean);

  return (
    <div className="onb" data-tauri-drag-region>
      <div className="onb-card card">
        <div className="row" style={{ marginBottom: 20 }}>
          <div className="brand-mark" style={{ width: 38, height: 38, borderRadius: 11, fontSize: 18 }}>F</div>
          <div className="grow">
            <h1 style={{ fontSize: 21 }}>{onClose ? "Přidat firmu nebo živnost" : "Vítej ve Freekturoidu"}</h1>
            <div className="muted">{onClose ? "Bude mít vlastní složku, faktury i nastavení pošty." : "Tři krátké kroky a můžeš fakturovat."}</div>
          </div>
          {onClose && <Button variant="ghost" iconOnly icon="x" onClick={onClose} aria-label="Zavřít" />}
        </div>
        <div className="steps" role="progressbar" aria-valuemin={1} aria-valuemax={3} aria-valuenow={step + 1}>{[0, 1, 2].map((i) => <i key={i} className={i <= step ? "on" : ""} />)}</div>

        {step === 0 && (
          <div className="col step" style={{ gap: 14 }}>
            <h2>Kdo fakturuje</h2>
            <Field label="IČO" hint={c.ico.length === 8 && !validIco(c.ico) ? "V čísle je překlep, kontrolní číslice nesedí." : "Údaje se doplní z ARES a appka pozná, jestli jsi OSVČ, nebo firma."}>
              <div className="ico-input">
                <Input className="num" value={c.ico} onChange={typeIco} inputMode="numeric" placeholder="12345678" autoFocus onKeyDown={(e) => e.key === "Enter" && validIco(c.ico) && lookup(c.ico)} />
                {busy === "ares" && <span className="spinner" />}
                {found && busy !== "ares" && <Icon name="check" style={{ color: "var(--green)" }} />}
              </div>
            </Field>
            <div className={`who ${found ? "found" : ""}`}>
              <div className="who-icon" key={c.entity}><Icon name={company ? "building" : "user"} size={20} /></div>
              <div className="grow">
                <b className="ellipsis">{found ? c.name : company ? "Fakturuje firma" : "Fakturuje OSVČ"}</b>
                <div className="small muted">{found ? facts.join(", ") : company ? "s.r.o., a.s., družstvo, spolek…" : "živnostník nebo svobodné povolání"}</div>
              </div>
              <Seg value={c.entity} onChange={pickEntity} options={ENTITY_OPTIONS} />
            </div>
            <Field label={company ? "Název firmy" : "Jméno"}><Input value={c.name} onChange={typeName} /></Field>
            <div className="grid g4">
              <Field label={company ? "Sídlo" : "Ulice a číslo"} className="span2"><Input value={c.street} onChange={set("street")} /></Field>
              <Field label="PSČ"><Input value={c.zip} onChange={set("zip")} /></Field>
              <Field label="Město"><Input value={c.city} onChange={set("city")} /></Field>
            </div>
            <div className="grid g2">
              <Field label="E-mail"><Input value={c.email} onChange={set("email")} /></Field>
              <Field label="Telefon"><Input value={c.phone} onChange={set("phone")} /></Field>
            </div>
            {company && (
              <Field label="Zápis v rejstříku" hint={registrationMissing(c) ? "Firma ho musí mít na faktuře. Najdeš ho na justice.cz jako oddíl a vložku." : "Tiskne se dole na faktuře."}>
                <Input value={c.registration} onChange={set("registration")} placeholder="Zapsáno v obchodním rejstříku vedeném…, oddíl C, vložka…" />
              </Field>
            )}
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <Button variant="primary" disabled={!c.name.trim() || busy === "ares"} onClick={() => setStep(1)}>Pokračovat</Button>
            </div>
          </div>
        )}

        {step === 1 && (
          <div className="col step" style={{ gap: 14 }}>
            <h2>Účet a daně</h2>
            <Field label="Číslo bankovního účtu" hint={account && !parseCzAccount(account) ? "Zadej ve tvaru 123456789/0100" : account ? `IBAN ${czIban(account)}` : "Vytiskne se na faktuře včetně QR platby."}>
              <Input value={account} onChange={setAccount} placeholder="123456789/0100" autoFocus />
            </Field>
            <div className="grid g2">
              <Field label="DPH" hint={found && c.vatMode === "payer" ? "Podle ARES. Identifikovaná osoba si to tu přepne." : undefined}>
                <Select<VatMode> value={c.vatMode} onChange={(v) => setC({ ...c, vatMode: v })} options={VAT_OPTIONS} />
              </Field>
              {c.vatMode === "payer" && <Field label="Přiznání k DPH"><Select value={vatPeriod} onChange={setVatPeriod} options={[{ value: "month", label: "Každý měsíc" }, { value: "quarter", label: "Každé čtvrtletí" }]} /></Field>}
            </div>
            {company ? (
              <Setting title="Firma má zaměstnance" desc="Počítá se i jednatel s odměnou. Appka pohlídá měsíční odvody."><Switch on={employees} onChange={setEmployees} /></Setting>
            ) : (
              <Field label="Paušální daň">
                <Select value={pausal ? "yes" : "no"} onChange={(v) => setPausal(v === "yes")} options={[{ value: "yes", label: "Jsem v paušálním režimu" }, { value: "no", label: "Nejsem v paušálním režimu" }]} />
              </Field>
            )}
            {!company && pausal && (
              <>
                <Field label="Převažující výdajový paušál tvé činnosti" hint="Podle něj se určuje limit příjmů v pásmu (rozhoduje 75 % příjmů).">
                  <Select value={rate} onChange={setRate} options={[{ value: 80, label: "80 % (řemeslné živnosti, zemědělství)" }, { value: 60, label: "60 % (volné, vázané a koncesované živnosti)" }, { value: 40, label: "40 % nebo 30 % (svobodná povolání, pronájem)" }]} />
                </Field>
                <div className="band-pick">
                  {([1, 2, 3] as const).map((b) => (
                    <button key={b} className={band === b ? "on" : ""} aria-pressed={band === b} onClick={() => setBand(b)}>
                      <b>{b}. pásmo</b>
                      <span>do {money(bandLimit(b, rate), "CZK", { whole: true })}<br />{money(monthlyPayment(year, b), "CZK", { whole: true })} měsíčně</span>
                    </button>
                  ))}
                </div>
              </>
            )}
            <div className="row between">
              <Button variant="ghost" onClick={() => setStep(0)}>Zpět</Button>
              <Button variant="primary" onClick={() => setStep(2)}>Pokračovat</Button>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="col step" style={{ gap: 14 }}>
            <h2>Hlavní složka</h2>
            <div className="muted">Složka s fakturami rozdělená po rocích (2025, 2026…). Ukládají se do ní nová PDF i data appky a načte se z ní historie.{onClose && " Každá firma potřebuje svoji."}</div>
            <button className="card pad row click" style={{ textAlign: "left", width: "100%" }} onClick={async () => { const d = await backend.pickFolder("Vyber hlavní složku s fakturami"); if (d) setDir(d); }}>
              <div className="empty-icon" style={{ margin: 0 }}><Icon name="folder" size={22} /></div>
              <div className="grow">
                <b>{dir ? "Vybraná složka" : "Vybrat složku…"}</b>
                <div className="muted ellipsis small selectable">{dir || `Například Dokumenty / ${company ? c.name : "OSVČ"} / Faktury`}</div>
              </div>
              <span className="link">{dir ? "Změnit" : "Procházet"}</span>
            </button>
            <div className="row between">
              <Button variant="ghost" onClick={() => setStep(1)}>Zpět</Button>
              <Button variant="accent" loading={busy === "finish"} disabled={!dir || busy === "finish"} onClick={finish}>{onClose ? (company ? "Přidat firmu" : "Přidat živnost") : "Hotovo, jdeme na to"}</Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export const VAT_OPTIONS: { value: VatMode; label: string }[] = [{ value: "none", label: "Neplátce DPH" }, { value: "payer", label: "Plátce DPH" }, { value: "identified", label: "Identifikovaná osoba" }];
