import { useState } from "react";
import type { BankMovement } from "../lib/types";
import { saveLocal, update, useDb, useLocal, log } from "../lib/store";
import { runBankCheck } from "../lib/automation";
import { applyMovements, candidates, payInvoice } from "../lib/bank";
import { parseBankMail } from "../lib/bankmail";
import { invTotals } from "../lib/calc";
import { fmtDate, money } from "../lib/format";
import { backend } from "../lib/backend";
import { Button, Empty, Field, Icon, Input, Menu, Modal, NumInput, Page, Select, Setting, Switch, Textarea, useAction, useNav, useRemove, useToast } from "../ui";

export default function Bank() {
  const db = useDb();
  const local = useLocal();
  const nav = useNav();
  const toast = useToast();
  const { busy, run } = useAction();
  const remove = useRemove();
  const [pair, setPair] = useState<BankMovement | null>(null);
  const [paste, setPaste] = useState(false);
  const [mail, setMail] = useState(local.bankMail);
  const [tokens, setTokens] = useState(local.fioTokens);
  const connected = (local.bankMail.enabled && !!local.bankMail.password) || Object.values(local.fioTokens).some(Boolean);
  const unmatched = db.movements.filter((m) => m.amount > 0 && !m.matchedInvoiceId && !m.ignored);

  const check = () => run("check", async () => {
    const r = await runBankCheck(true);
    toast(r.paid ? `Spárováno plateb: ${r.paid}` : r.movements ? `Nové pohyby: ${r.movements}, žádná k faktuře` : "Žádné nové platby");
  });

  return (
    <Page title="Banka a platby" actions={<>
      <Button icon="edit" onClick={() => setPaste(true)}>Vložit avízo ručně</Button>
      <Button variant="accent" icon="refresh" loading={busy === "check"} disabled={busy === "check"} onClick={check}>{busy === "check" ? "Kontroluji…" : "Zkontrolovat platby"}</Button>
    </>}>
      <div className={`banner ${connected ? "green" : ""}`}>
        <Icon name={connected ? "check" : "info"} />
        <span>
          {connected
            ? `Automatická kontrola plateb běží${db.bank.autoCheck ? ` každých ${db.bank.intervalMinutes} minut` : " jen ručně"}. Poslední kontrola: ${db.bank.lastCheck ? new Date(db.bank.lastCheck).toLocaleString("cs-CZ") : "zatím neproběhla"}.`
            : "Kontrola plateb zatím není připojená. Nastav níže e-mailová avíza z banky a zaplacené faktury se budou označovat samy."}
        </span>
      </div>

      <div className="grid g2">
        <div className="card">
          <div className="card-head"><h2>Avíza z banky e-mailem</h2><Switch on={mail.enabled} onChange={(v) => { const m = { ...mail, enabled: v }; setMail(m); saveLocal({ bankMail: m }); }} /></div>
          <div className="card-body col" style={{ gap: 12 }}>
            <div className="muted small">
              Pro Air Bank a další banky bez API. V internetovém bankovnictví zapni <b>Možnosti → Info o dění na účtu → Informace o změně zůstatku e-mailem</b>.
              Appka si avíza přečte ve tvé poště a platbu spáruje podle variabilního symbolu a částky.
            </div>
            <div className="grid g2">
              <Field label="E-mail, kam avíza chodí"><Input value={mail.username} onChange={(v) => setMail({ ...mail, username: v })} placeholder="ty@gmail.com" /></Field>
              <Field label="Heslo aplikace" hint={<>U Gmailu si vytvoř <button className="link" onClick={() => backend.openUrl("https://myaccount.google.com/apppasswords")}>heslo aplikace</button>.</>}><Input type="password" value={mail.password} onChange={(v) => setMail({ ...mail, password: v.replace(/\s/g, "") })} /></Field>
            </div>
            <div className="grid g3">
              <Field label="IMAP server"><Input value={mail.host} onChange={(v) => setMail({ ...mail, host: v })} /></Field>
              <Field label="Port"><NumInput value={mail.port} onChange={(n) => setMail({ ...mail, port: n })} /></Field>
              <Field label="Odesílatel obsahuje"><Input value={mail.from} onChange={(v) => setMail({ ...mail, from: v })} /></Field>
            </div>
            <div className="row">
              <Button variant="primary" onClick={() => run("save", async () => { await saveLocal({ bankMail: { ...mail, enabled: true } }); setMail({ ...mail, enabled: true }); }, "Uloženo")}>Uložit</Button>
              <Button loading={busy === "test"} disabled={busy === "test" || !mail.password} onClick={() => run("test", async () => {
                const r = await backend.imapFetch({ host: mail.host, port: mail.port, username: mail.username, password: mail.password, from: mail.from, since: "1-Jan-2020" });
                toast(`Připojení funguje. Nalezeno zpráv od banky: ${r.length}`);
              })}>Vyzkoušet připojení</Button>
            </div>
          </div>
        </div>

        <div className="col" style={{ gap: 14 }}>
          <div className="card">
            <div className="card-head"><h2>Jak často kontrolovat</h2></div>
            <div className="card-body" style={{ paddingTop: 6, paddingBottom: 6 }}>
              <Setting title="Kontrolovat automaticky" desc="Když je appka spuštěná."><Switch on={db.bank.autoCheck} onChange={(v) => update((d) => { d.bank.autoCheck = v; })} /></Setting>
              <Setting title="Interval"><Select style={{ width: 150 }} value={db.bank.intervalMinutes} onChange={(v) => update((d) => { d.bank.intervalMinutes = v; })} options={[5, 15, 30, 60].map((m) => ({ value: m, label: `Každých ${m} minut` }))} /></Setting>
              <Setting title="Poděkovat za úhradu" desc="Po spárování pošle klientovi krátký e-mail."><Switch on={db.reminders.thankYou} onChange={(v) => update((d) => { d.reminders.thankYou = v; })} /></Setting>
            </div>
          </div>
          <div className="card">
            <div className="card-head"><h2>Fio banka (API token)</h2></div>
            <div className="card-body col" style={{ gap: 10 }}>
              {db.bankAccounts.length === 0 && <div className="muted">Nejdřív přidej bankovní účet v Nastavení.</div>}
              {db.bankAccounts.map((a) => (
                <Field key={a.id} label={`${a.name} · ${a.number || a.iban}`}>
                  <Input type="password" placeholder="Token pro čtení z Fio internetbankingu" value={tokens[a.id] || ""} onChange={(v) => setTokens({ ...tokens, [a.id]: v.trim() })} onBlur={() => saveLocal({ fioTokens: tokens })} />
                </Field>
              ))}
              <div className="small muted">Jen pro účty u Fio banky. Pro Air Bank použij e-mailová avíza.</div>
            </div>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-head"><h2>Pohyby na účtu</h2>{unmatched.length > 0 && <span className="badge open"><i className="dot" />{unmatched.length} nespárováno</span>}</div>
        {db.movements.length === 0 ? (
          <Empty icon="bank" title="Zatím žádné pohyby" text="Jakmile přijde platba, objeví se tady a příslušná faktura se sama označí jako zaplacená. Na Macu k tomu dostaneš oznámení." />
        ) : (
          <table className="tbl">
            <thead><tr><th>Datum</th><th>Protistrana</th><th>VS</th><th>Spárováno</th><th className="right">Částka</th><th style={{ width: 40 }} /></tr></thead>
            <tbody>
              {db.movements.slice(0, 120).map((m) => {
                const inv = db.invoices.find((i) => i.id === m.matchedInvoiceId);
                return (
                  <tr key={m.id} style={{ opacity: m.ignored ? 0.45 : 1 }}>
                    <td className="num muted">{fmtDate(m.date)}</td>
                    <td><div className="strong ellipsis" style={{ maxWidth: 280 }}>{m.counterName || m.counterAccount || "—"}</div><div className="small muted ellipsis" style={{ maxWidth: 280 }}>{m.message}</div></td>
                    <td className="num">{m.vs || "—"}</td>
                    <td>
                      {inv ? <button className="link" onClick={() => nav({ page: "invoice", id: inv.id })}>Faktura {inv.number}</button>
                        : m.matchedExpenseId ? <span className="badge blue">Náklad</span>
                        : m.amount > 0 && !m.ignored ? <Button sm icon="link" onClick={() => setPair(m)}>Spárovat</Button>
                        : <span className="muted">—</span>}
                    </td>
                    <td className="right num strong" style={{ color: m.amount > 0 ? "var(--green)" : undefined }}>{m.amount > 0 ? "+" : ""}{money(m.amount, m.currency)}</td>
                    <td><Menu items={[
                      { label: m.ignored ? "Vrátit mezi pohyby" : "Ignorovat", icon: "x", onClick: () => update((d) => { const x = d.movements.find((y) => y.id === m.id); if (x) x.ignored = !x.ignored; }) },
                      { label: "Odstranit", icon: "trash", danger: true, onClick: () => remove("movements", m.id, "Pohyb odstraněn") },
                    ]} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      {pair && <PairModal mv={pair} onClose={() => setPair(null)} />}
      {paste && <PasteModal onClose={() => setPaste(false)} />}
    </Page>
  );
}

function PairModal({ mv, onClose }: { mv: BankMovement; onClose: () => void }) {
  const db = useDb();
  const sug = candidates(db, mv);
  const open = db.invoices.filter((i) => i.status === "open");
  const list = [...sug, ...open.filter((i) => !sug.includes(i))];
  const doPair = (id: string) => {
    update((d) => {
      const inv = d.invoices.find((i) => i.id === id);
      const m = d.movements.find((x) => x.id === mv.id);
      if (!inv || !m) return;
      payInvoice(d, inv, mv.amount, mv.date, "bank", mv.id);
      m.matchedInvoiceId = id;
      log(d, `Platba ${money(mv.amount, mv.currency)} spárována s fakturou ${inv.number}`, "paid");
    });
    onClose();
  };
  return (
    <Modal title={`Spárovat platbu ${money(mv.amount, mv.currency)}`} onClose={onClose}>
      {list.length === 0 ? <Empty icon="invoice" title="Žádná nezaplacená faktura" /> : list.map((i) => (
        <button key={i.id} className="card pad row" style={{ textAlign: "left", padding: 12 }} onClick={() => doPair(i.id)}>
          <div className="grow"><b>{i.number}</b> · {i.client.name}<div className="small muted">splatnost {fmtDate(i.dueDate)}{sug.includes(i) ? " · doporučeno" : ""}</div></div>
          <b className="num">{money(invTotals(db, i).remaining, i.currency)}</b>
        </button>
      ))}
    </Modal>
  );
}

function PasteModal({ onClose }: { onClose: () => void }) {
  const db = useDb();
  const toast = useToast();
  const [text, setText] = useState("");
  const parsed = text.trim() ? parseBankMail({ id: `manual-${Date.now()}`, date: Date.now() / 1000, subject: "", body: text }, db.bankAccounts[0]?.id || "") : null;
  return (
    <Modal wide title="Vložit avízo z banky" onClose={onClose} footer={<><Button onClick={onClose}>Zrušit</Button><Button variant="primary" disabled={!parsed} onClick={() => {
      let paid = 0;
      update((d) => { paid = applyMovements(d, [parsed!]).paid.length; });
      toast(paid ? "Platba spárována s fakturou" : "Pohyb přidán, fakturu k němu vyber ručně");
      onClose();
    }}>Přidat pohyb</Button></>}>
      <div className="muted small">Zkopíruj sem text e-mailu nebo SMS z banky o příchozí platbě. Hodí se i pro ověření, že appka tvoje avíza čte správně.</div>
      <Textarea rows={8} value={text} onChange={setText} placeholder="Např.: Příchozí úhrada 12 500,00 CZK, variabilní symbol 202627…" />
      {text.trim() && (parsed
        ? <div className="banner green"><Icon name="check" /><span>Rozpoznáno: {parsed.amount > 0 ? "příchozí" : "odchozí"} platba {money(Math.abs(parsed.amount), parsed.currency)}{parsed.vs ? `, VS ${parsed.vs}` : ", bez variabilního symbolu"}.</span></div>
        : <div className="banner red"><Icon name="alert" /><span>V textu jsem nenašel částku ani směr platby.</span></div>)}
    </Modal>
  );
}
