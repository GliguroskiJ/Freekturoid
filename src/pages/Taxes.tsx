import { useMemo, useState } from "react";
import { update, useDb } from "../lib/store";
import { bandLimit, monthlyPayment, pausalState, PAUSAL_MAX, vatState, VAT_LIMIT_IMMEDIATE } from "../lib/pausal";
import { incomeIssued, incomePaid, years } from "../lib/calc";
import { money } from "../lib/format";
import { Bar, Icon, Money, Page, Select, Setting, Switch } from "../ui";

export default function Taxes() {
  const db = useDb();
  const [year, setYear] = useState(new Date().getFullYear());
  const ps = useMemo(() => pausalState(db, year), [db, year]);
  const vs = useMemo(() => vatState(db, year), [db, year]);
  const p = db.pausal;
  const kc = (n: number) => money(n, "CZK", { whole: true });
  const setP = (patch: Partial<typeof p>) => update((d) => { Object.assign(d.pausal, patch); });

  return (
    <Page title="Paušál a daně" actions={<Select style={{ width: 100 }} value={year} onChange={setYear} options={years(db).map((y) => ({ value: y, label: String(y) }))} />}>
      {p.enabled && (
        <div className="card">
          <div className="card-head">
            <h2>Paušální režim {year}</h2>
            <span className={`badge ${ps.level === "ok" ? "paid" : ps.level === "watch" ? "open" : "overdue"}`}><i className="dot" />{ps.level === "ok" ? "V limitu" : ps.level === "watch" ? "Hlídat" : ps.level === "danger" ? "Těsně pod limitem" : "Překročeno"}</span>
          </div>
          <div className="card-body col" style={{ gap: 16 }}>
            <div className="row between" style={{ alignItems: "flex-end" }}>
              <div>
                <div className="muted small">Rozhodné příjmy ({p.countBy === "paid" ? "podle data úhrady" : "podle data vystavení"})</div>
                <div className="stat-value" style={{ fontSize: 34 }}><Money value={ps.income} whole /></div>
              </div>
              <div className="right">
                <div className="muted small">Limit {ps.band}. pásma</div>
                <div className="stat-value" style={{ fontSize: 22 }}><Money value={ps.limit} whole /></div>
              </div>
            </div>
            <Bar ratio={ps.ratio} pending={ps.pending / ps.limit} level={ps.level} thick />
            <div className="grid g4">
              <Mini label="Vyčerpáno" value={`${Math.round(ps.ratio * 100)} %`} />
              <Mini label="Zbývá do limitu" value={kc(ps.remaining)} />
              <Mini label="Čeká na úhradu" value={kc(ps.pending)} />
              <Mini label="Odhad do konce roku" value={kc(ps.projected)} warn={ps.projected > ps.limit} />
            </div>
            <div className={`banner ${ps.level === "ok" ? "green" : ps.level === "watch" ? "" : "red"}`}><Icon name={ps.level === "ok" ? "check" : "alert"} /><span>{ps.message}</span></div>
          </div>
        </div>
      )}

      <div className="grid g2">
        <div className="card">
          <div className="card-head"><h2>Nastavení paušálu</h2></div>
          <div className="card-body" style={{ paddingTop: 6, paddingBottom: 6 }}>
            <Setting title="Jsem v paušálním režimu" desc="Hlídá limit příjmů zvoleného pásma."><Switch on={p.enabled} onChange={(v) => setP({ enabled: v })} /></Setting>
            <Setting title="Převažující výdajový paušál" desc="Určuje limit pásma (aspoň 75 % příjmů).">
              <Select style={{ width: 170 }} value={p.expenseRate} onChange={(v) => setP({ expenseRate: v })} options={[{ value: 80, label: "80 % (řemeslo)" }, { value: 60, label: "60 % (živnost)" }, { value: 40, label: "40 % a méně" }]} />
            </Setting>
            <Setting title="Počítat příjmy" desc="Pro paušální daň rozhoduje den, kdy peníze přišly.">
              <Select style={{ width: 170 }} value={p.countBy} onChange={(v) => setP({ countBy: v })} options={[{ value: "paid", label: "Podle úhrady" }, { value: "issued", label: "Podle vystavení" }]} />
            </Setting>
            <Setting title="Režim EET OFF" desc="Příplatek k 1. pásmu od roku 2027."><Switch on={p.eetOff} onChange={(v) => setP({ eetOff: v })} /></Setting>
          </div>
        </div>
        <div className="card">
          <div className="card-head"><h2>Pásma pro rok {year}</h2></div>
          <div className="card-body">
            <div className="band-pick" style={{ gridTemplateColumns: "1fr" }}>
              {([1, 2, 3] as const).map((b) => {
                const lim = bandLimit(b, p.expenseRate);
                const fits = ps.income <= lim;
                return (
                  <button key={b} className={p.band === b ? "on" : ""} onClick={() => setP({ band: b })}>
                    <div className="row between">
                      <div><b>{b}. pásmo</b><span>příjmy do {kc(lim)}</span></div>
                      <div className="right"><b className="num">{kc(monthlyPayment(year, b, p.eetOff))}</b><span>měsíčně · {kc(monthlyPayment(year, b, p.eetOff) * 12)} ročně</span></div>
                    </div>
                    {!fits && <div className="small" style={{ color: "var(--red)", marginTop: 4 }}>Letošní příjmy se do tohoto pásma už nevejdou.</div>}
                  </button>
                );
              })}
            </div>
            <div className="small muted" style={{ marginTop: 10 }}>Nad {kc(PAUSAL_MAX)} paušální režim končí. Částky jsou měsíční zálohy podle Finanční správy, splatné do 20. dne měsíce.</div>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-head"><h2>Hranice obratu pro DPH</h2><span className={`badge ${vs.level === "ok" ? "paid" : vs.level === "watch" ? "open" : "overdue"}`}><i className="dot" />{Math.round(vs.ratio * 100)} %</span></div>
        <div className="card-body col" style={{ gap: 12 }}>
          <div className="row between"><div><span className="stat-value" style={{ fontSize: 24 }}><Money value={vs.turnover} whole /></span> <span className="muted">z {kc(vs.limit)} za kalendářní rok</span></div></div>
          <Bar ratio={vs.ratio} level={vs.level === "ok" ? "ok" : vs.level === "watch" ? "watch" : "over"} thick />
          <div className="muted small">
            {vs.immediate
              ? `Obrat přesáhl ${kc(VAT_LIMIT_IMMEDIATE)}. Plátcem DPH se stáváš hned následující den.`
              : vs.level === "over"
                ? "Obrat přesáhl 2 000 000 Kč. Plátcem DPH se stáváš od 1. ledna následujícího roku, přihlášku je potřeba podat do 10 pracovních dnů."
                : `Počítá se obrat vystavených faktur podle data plnění. Při překročení ${kc(VAT_LIMIT_IMMEDIATE)} vzniká plátcovství okamžitě.`}
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-head"><h2>Roky vedle sebe</h2></div>
        <table className="tbl">
          <thead><tr><th>Rok</th><th className="right">Přijato (úhrady)</th><th className="right">Vystaveno</th><th className="right">Paušál za rok ({p.band}. pásmo)</th></tr></thead>
          <tbody>{years(db).map((y) => <tr key={y}><td className="strong">{y}</td><td className="right num">{kc(incomePaid(db, y))}</td><td className="right num">{kc(incomeIssued(db, y))}</td><td className="right num muted">{kc(monthlyPayment(y, p.band, p.eetOff) * 12)}</td></tr>)}</tbody>
        </table>
      </div>
    </Page>
  );
}

function Mini({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return <div><div className="small muted">{label}</div><div className="num" style={{ fontSize: 16, fontWeight: 650, color: warn ? "var(--red)" : undefined }}>{value}</div></div>;
}
