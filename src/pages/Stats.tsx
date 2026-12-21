import { useMemo, useState } from "react";
import { useDb } from "../lib/store";
import { monthly, topClients, years, type StatBasis } from "../lib/calc";
import { money, MONTHS_FULL, round2 } from "../lib/format";
import { Avatar, Empty, Money, Page, Seg, Select } from "../ui";
import { MonthChart } from "../ui/Chart";

export default function Stats() {
  const db = useDb();
  const [year, setYear] = useState(new Date().getFullYear());
  const [basis, setBasis] = useState<StatBasis>("issued");
  const [group, setGroup] = useState<"month" | "quarter">("month");
  const m = useMemo(() => monthly(db, year, basis), [db, year, basis]);
  const prev = useMemo(() => monthly(db, year - 1, basis), [db, year, basis]);
  const sum = (a: number[]) => round2(a.reduce((s, x) => s + x, 0));
  const inc = sum(m.income), exp = sum(m.expense), incPrev = sum(prev.income);
  const clients = useMemo(() => topClients(db, year), [db, year]);
  const suppliers = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of db.expenses) if (Number(e.issueDate.slice(0, 4)) === year) map.set(e.supplierName || "Bez dodavatele", (map.get(e.supplierName || "Bez dodavatele") || 0) + e.amount * e.exchangeRate);
    return [...map.entries()].map(([name, total]) => ({ name, total: round2(total) })).sort((a, b) => b.total - a.total);
  }, [db, year]);
  const rows = group === "month"
    ? MONTHS_FULL.map((name, i) => ({ name, inc: m.income[i]!, exp: m.expense[i]! }))
    : [0, 1, 2, 3].map((qi) => ({ name: `${qi + 1}. čtvrtletí`, inc: sum(m.income.slice(qi * 3, qi * 3 + 3)), exp: sum(m.expense.slice(qi * 3, qi * 3 + 3)) }));
  const change = incPrev ? Math.round(((inc - incPrev) / incPrev) * 100) : null;

  return (
    <Page title="Statistiky" actions={<>
      <Seg value={basis} onChange={setBasis} options={[{ value: "issued", label: "Podle vystavení" }, { value: "paid", label: "Podle úhrady" }, { value: "tax", label: "Podle plnění" }]} />
      <Select style={{ width: 100 }} value={year} onChange={setYear} options={years(db).map((y) => ({ value: y, label: String(y) }))} />
    </>}>
      <div className="grid g4">
        <div className="card stat"><div className="stat-label">Příjmy</div><div className="stat-value"><Money value={inc} whole /></div><div className="stat-sub">{change === null ? "bez srovnání s loňskem" : `${change >= 0 ? "+" : ""}${change} % proti roku ${year - 1}`}</div></div>
        <div className="card stat"><div className="stat-label">Výdaje</div><div className="stat-value"><Money value={exp} whole /></div><div className="stat-sub">evidované náklady</div></div>
        <div className="card stat"><div className="stat-label">Rozdíl</div><div className="stat-value" style={{ color: inc - exp >= 0 ? "var(--green)" : "var(--red)" }}><Money value={inc - exp} whole /></div><div className="stat-sub">příjmy minus výdaje</div></div>
        <div className="card stat"><div className="stat-label">Průměr na měsíc</div><div className="stat-value"><Money value={inc / (year === new Date().getFullYear() ? new Date().getMonth() + 1 : 12)} whole /></div><div className="stat-sub">příjmy</div></div>
      </div>
      <div className="card">
        <div className="card-head"><h2>Příjmy a výdaje {year}</h2><div className="row small muted"><i className="dot" style={{ background: "var(--ink)" }} />Příjmy<i className="dot" style={{ background: "var(--line-strong)", marginLeft: 8 }} />Výdaje</div></div>
        <div className="card-body"><MonthChart income={m.income} expense={m.expense} year={year} height={220} /></div>
      </div>
      <div className="grid g2">
        <div className="card">
          <div className="card-head"><h2>Přehled období</h2><Seg value={group} onChange={setGroup} options={[{ value: "month", label: "Měsíce" }, { value: "quarter", label: "Čtvrtletí" }]} /></div>
          <table className="tbl">
            <thead><tr><th>Období</th><th className="right">Příjmy</th><th className="right">Výdaje</th><th className="right">Rozdíl</th></tr></thead>
            <tbody>{rows.map((r) => <tr key={r.name}><td style={{ textTransform: "capitalize" }}>{r.name}</td><td className="right num">{money(r.inc, "CZK", { whole: true })}</td><td className="right num muted">{money(r.exp, "CZK", { whole: true })}</td><td className="right num strong">{money(r.inc - r.exp, "CZK", { whole: true })}</td></tr>)}</tbody>
            <tfoot><tr><td>Celkem</td><td className="right num">{money(inc, "CZK", { whole: true })}</td><td className="right num">{money(exp, "CZK", { whole: true })}</td><td className="right num">{money(inc - exp, "CZK", { whole: true })}</td></tr></tfoot>
          </table>
        </div>
        <div className="col" style={{ gap: 14 }}>
          <Ranking title="Největší odběratelé" rows={clients.map((c) => ({ name: c.name, total: c.total, sub: `${c.count}× faktura` }))} total={inc} />
          <Ranking title="Největší dodavatelé" rows={suppliers.map((s) => ({ name: s.name, total: s.total, sub: "" }))} total={exp} />
        </div>
      </div>
    </Page>
  );
}

function Ranking({ title, rows, total }: { title: string; rows: { name: string; total: number; sub: string }[]; total: number }) {
  return (
    <div className="card">
      <div className="card-head"><h2>{title}</h2></div>
      {rows.length === 0 ? <Empty icon="chart" title="Zatím žádná data" /> : rows.slice(0, 6).map((r) => (
        <div className="list-row" key={r.name}>
          <Avatar name={r.name} />
          <div className="grow">
            <div className="row between"><span className="ellipsis" style={{ fontWeight: 600 }}>{r.name}</span><span className="num" style={{ fontWeight: 620 }}>{money(r.total, "CZK", { whole: true })}</span></div>
            <div className="bar" style={{ height: 5, marginTop: 6 }}><i style={{ width: `${total ? (r.total / total) * 100 : 0}%`, background: "var(--ink)" }} /></div>
          </div>
        </div>
      ))}
    </div>
  );
}
