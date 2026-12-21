import { useState } from "react";
import { aresByIco } from "../lib/lookup";
import { czIban, parseCzAccount } from "../lib/bank";
import { bandLimit, monthlyPayment } from "../lib/pausal";
import { backend } from "../lib/backend";
import { money, uid } from "../lib/format";
import { emptyDb, getDb, setDataDir, update, useLocal } from "../lib/store";
import { Button, Field, Icon, Input, Select, useAction } from "../ui";

export default function Onboarding() {
  const local = useLocal();
  const base = emptyDb();
  const [step, setStep] = useState(0);
  const [c, setC] = useState(base.company);
  const [account, setAccount] = useState("");
  const [band, setBand] = useState<1 | 2 | 3>(1);
  const [rate, setRate] = useState<80 | 60 | 40>(60);
  const [pausal, setPausal] = useState(true);
  const [dir, setDir] = useState<string | null>(local.dataDir);
  const { busy, run } = useAction();
  const set = (k: keyof typeof c) => (v: string) => setC({ ...c, [k]: v });
  const year = new Date().getFullYear();

  const lookup = () =>
    run("ares", async () => {
      const a = await aresByIco(c.ico);
      if (!a) throw new Error("Tohle IČO v ARES není.");
      setC({ ...c, ...a });
    });

  const finish = () =>
    run("finish", async () => {
      if (!dir) throw new Error("Vyber hlavní složku.");
      const existed = await setDataDir(dir);
      if (existed && getDb().company.name) return; // složka už data obsahuje
      update((db) => {
        db.company = c;
        db.pausal.enabled = pausal;
        db.pausal.band = band;
        db.pausal.expenseRate = rate;
        if (account && parseCzAccount(account))
          db.bankAccounts = [{ id: uid(), name: "Hlavní účet", number: account.replace(/\s/g, ""), iban: czIban(account), swift: "", currency: "CZK", isDefault: true }];
      });
    });

  return (
    <div className="onb" data-tauri-drag-region>
      <div className="onb-card card pad" style={{ padding: 30 }}>
        <div className="row" style={{ marginBottom: 20 }}>
          <div className="brand-mark" style={{ width: 38, height: 38, borderRadius: 11, fontSize: 18 }}>F</div>
          <div>
            <h1 style={{ fontSize: 21 }}>Vítej ve Freekturoidu</h1>
            <div className="muted">Tři krátké kroky a můžeš fakturovat.</div>
          </div>
        </div>
        <div className="steps">{[0, 1, 2].map((i) => <i key={i} className={i <= step ? "on" : ""} />)}</div>

        {step === 0 && (
          <div className="col" style={{ gap: 14 }}>
            <h2>Kdo fakturuje</h2>
            <div className="row" style={{ alignItems: "flex-end" }}>
              <Field label="IČO" className="grow"><Input value={c.ico} onChange={set("ico")} placeholder="12345678" autoFocus onKeyDown={(e) => e.key === "Enter" && lookup()} /></Field>
              <Button icon="search" onClick={lookup} loading={busy === "ares"} disabled={busy === "ares" || c.ico.length < 6}>{busy === "ares" ? "Hledám…" : "Načíst z ARES"}</Button>
            </div>
            <Field label="Jméno nebo název"><Input value={c.name} onChange={set("name")} /></Field>
            <Field label="Ulice a číslo"><Input value={c.street} onChange={set("street")} /></Field>
            <div className="grid g3">
              <Field label="PSČ"><Input value={c.zip} onChange={set("zip")} /></Field>
              <Field label="Město" className="span2"><Input value={c.city} onChange={set("city")} /></Field>
            </div>
            <div className="grid g2">
              <Field label="E-mail"><Input value={c.email} onChange={set("email")} /></Field>
              <Field label="Telefon"><Input value={c.phone} onChange={set("phone")} /></Field>
            </div>
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <Button variant="primary" disabled={!c.name.trim()} onClick={() => setStep(1)}>Pokračovat</Button>
            </div>
          </div>
        )}

        {step === 1 && (
          <div className="col" style={{ gap: 14 }}>
            <h2>Účet a daně</h2>
            <Field label="Číslo bankovního účtu" hint={account && !parseCzAccount(account) ? "Zadej ve tvaru 123456789/0100" : account ? `IBAN ${czIban(account)}` : "Vytiskne se na faktuře včetně QR platby."}>
              <Input value={account} onChange={setAccount} placeholder="123456789/0100" autoFocus />
            </Field>
            <Field label="DPH">
              <Select value={c.vatMode} onChange={(v) => setC({ ...c, vatMode: v })} options={[{ value: "none", label: "Nejsem plátce DPH" }, { value: "payer", label: "Jsem plátce DPH" }, { value: "identified", label: "Identifikovaná osoba" }]} />
            </Field>
            <Field label="Paušální režim (paušální daň)">
              <Select value={pausal ? "yes" : "no"} onChange={(v) => setPausal(v === "yes")} options={[{ value: "yes", label: "Jsem v paušálním režimu" }, { value: "no", label: "Nejsem v paušálním režimu" }]} />
            </Field>
            {pausal && (
              <>
                <Field label="Převažující výdajový paušál tvé činnosti" hint="Podle něj se určuje limit příjmů v pásmu (rozhoduje 75 % příjmů).">
                  <Select value={rate} onChange={setRate} options={[{ value: 80, label: "80 % (řemeslné živnosti, zemědělství)" }, { value: 60, label: "60 % (volné, vázané a koncesované živnosti)" }, { value: 40, label: "40 % nebo 30 % (svobodná povolání, pronájem)" }]} />
                </Field>
                <div className="band-pick">
                  {([1, 2, 3] as const).map((b) => (
                    <button key={b} className={band === b ? "on" : ""} onClick={() => setBand(b)}>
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
          <div className="col" style={{ gap: 14 }}>
            <h2>Hlavní složka</h2>
            <div className="muted">Složka s fakturami rozdělená po rocích (2025, 2026…). Ukládají se do ní nová PDF i data appky a načte se z ní historie.</div>
            <button className="card pad row" style={{ textAlign: "left", width: "100%" }} onClick={async () => { const d = await backend.pickFolder("Vyber hlavní složku s fakturami"); if (d) setDir(d); }}>
              <div className="empty-icon" style={{ margin: 0 }}><Icon name="folder" size={22} /></div>
              <div className="grow">
                <b>{dir ? "Vybraná složka" : "Vybrat složku…"}</b>
                <div className="muted ellipsis small selectable">{dir || "Například Dokumenty / OSVČ / Faktury"}</div>
              </div>
              <span className="link">{dir ? "Změnit" : "Procházet"}</span>
            </button>
            <div className="row between">
              <Button variant="ghost" onClick={() => setStep(1)}>Zpět</Button>
              <Button variant="accent" disabled={!dir || busy === "finish"} onClick={finish}>Hotovo, jdeme na to</Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
