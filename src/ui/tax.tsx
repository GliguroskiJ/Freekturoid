import { useMemo } from "react";
import { update, useDb } from "../lib/store";
import { daysBetween, days, fmtDate, money, today } from "../lib/format";
import { upcoming, vatPeriods, type Deadline } from "../lib/taxes";
import { isCompany } from "../lib/entity";
import { vatState, VAT_LIMIT_IMMEDIATE } from "../lib/pausal";
import { Bar, Empty, Money, Select } from "./index";

const kc = (n: number) => money(n, "CZK", { whole: true });

/** Kolik dní zbývá do termínu, slovy. */
export const inDays = (date: string) => {
  const d = daysBetween(today(), date);
  return d <= 0 ? "dnes" : d === 1 ? "zítra" : `za ${days(d)}`;
};

/** Nejbližší daňové termíny. Odškrtnutý termín z přehledu zmizí. */
export function Deadlines({ limit, horizon = 370 }: { limit?: number; horizon?: number }) {
  const db = useDb();
  const list = useMemo(() => upcoming(db, today(), horizon), [db, horizon]);
  if (!list.length) return <Empty icon="calendar" title="Žádný termín v dohledu" text="Další se tu objeví sám, jakmile se přiblíží." />;
  return (
    <div className="deadlines">
      {list.slice(0, limit).map((d) => <DeadlineRow key={d.id} d={d} />)}
    </div>
  );
}

function DeadlineRow({ d }: { d: Deadline }) {
  const left = daysBetween(today(), d.date);
  return (
    <label className={`deadline ${left <= 3 ? "now" : left <= 10 ? "soon" : ""}`}>
      <input type="checkbox" className="check" checked={false} aria-label={`Hotovo: ${d.title}`} onChange={() => update((x) => { x.taxes.done.push(d.id); })} />
      <span className="grow">
        <b>{d.title}</b>
        <span className="small muted">{d.amount ? `${d.running ? "Zatím k" : "K"} ${d.amount > 0 ? "zaplacení" : "vrácení"} ${kc(Math.abs(d.amount))}` : d.note}</span>
      </span>
      <span className="right">
        <b className="num">{fmtDate(d.date)}</b>
        <span className="small muted when">{inDays(d.date)}</span>
      </span>
    </label>
  );
}

/** DPH po obdobích pro plátce, hlídání obratu pro neplátce. Společné pro firmu i OSVČ. */
export function VatCard({ year }: { year: number }) {
  const db = useDb();
  const payer = db.company.vatMode === "payer";
  const periods = useMemo(() => (payer ? vatPeriods(db, year) : []), [db, year, payer]);
  const vs = useMemo(() => vatState(db, year), [db, year]);
  if (!payer)
    return (
      <div className="card">
        <div className="card-head"><h2>Hranice obratu pro DPH</h2><span className={`badge ${vs.level === "ok" ? "paid" : vs.level === "watch" ? "open" : "overdue"}`}><i className="dot" />{Math.round(vs.ratio * 100)} %</span></div>
        <div className="card-body col" style={{ gap: 12 }}>
          <div><span className="stat-value" style={{ fontSize: 24 }}><Money value={vs.turnover} whole /></span> <span className="muted">z {kc(vs.limit)} za kalendářní rok</span></div>
          <Bar ratio={vs.ratio} level={vs.level === "ok" ? "ok" : vs.level === "watch" ? "watch" : "over"} thick />
          <div className="muted small">
            {vs.immediate
              ? `Obrat přesáhl ${kc(VAT_LIMIT_IMMEDIATE)}. ${isCompany(db) ? "Firma se plátcem DPH stává" : "Plátcem DPH se stáváš"} hned následující den.`
              : vs.level === "over"
                ? `Obrat přesáhl 2 000 000 Kč. ${isCompany(db) ? "Firma se plátcem DPH stává" : "Plátcem DPH se stáváš"} od 1. ledna následujícího roku, přihlášku je potřeba podat do 10 pracovních dnů.`
                : `Počítá se obrat vystavených faktur podle data plnění. Při překročení ${kc(VAT_LIMIT_IMMEDIATE)} vzniká plátcovství okamžitě.`}
          </div>
        </div>
      </div>
    );
  const shown = periods.filter((p) => p.state !== "future");
  const sum = (k: "output" | "input" | "due") => shown.reduce((s, p) => s + p[k], 0);
  return (
    <div className="card">
      <div className="card-head">
        <h2>DPH {year}</h2>
        <Select aria-label="Zdaňovací období" style={{ width: 150 }} value={db.taxes.vatPeriod} onChange={(v) => update((d) => { d.taxes.vatPeriod = v; })} options={[{ value: "month", label: "Měsíční plátce" }, { value: "quarter", label: "Čtvrtletní plátce" }]} />
      </div>
      {shown.length === 0 ? <Empty icon="calendar" title="Rok ještě nezačal" /> : (
        <table className="tbl">
          <thead><tr><th>Období</th><th className="right">Z vydaných faktur</th><th className="right">Odpočet z nákladů</th><th className="right">Výsledek</th><th className="right">Podat do</th></tr></thead>
          <tbody>
            {shown.map((p) => (
              <tr key={p.id}>
                <td className="cap strong">{p.label}{p.state === "current" && <span className="tag" style={{ marginLeft: 8 }}>běží</span>}</td>
                <td className="right num">{kc(p.output)}</td>
                <td className="right num muted">{kc(p.input)}</td>
                <td className="right num strong" style={p.due < 0 ? { color: "var(--green)" } : undefined}>{p.due < 0 ? `vrátí se ${kc(-p.due)}` : kc(p.due)}</td>
                <td className="right num muted">{fmtDate(p.deadline)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr><td>Celkem</td><td className="right num">{kc(sum("output"))}</td><td className="right num">{kc(sum("input"))}</td><td className="right num">{kc(sum("due"))}</td><td /></tr></tfoot>
        </table>
      )}
      <div className="card-note">Faktury se berou podle data plnění, náklady podle data dokladu. Odpočet má jen náklad s vyplněnou DPH.</div>
    </div>
  );
}
