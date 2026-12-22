import { useMemo } from "react";
import { useDb } from "../lib/store";
import { incomePaid, invTotals, monthly, outstanding, usesVat, viewStatus } from "../lib/calc";
import { pausalState } from "../lib/pausal";
import { hasDeadlines, profitState } from "../lib/taxes";
import { isCompany } from "../lib/entity";
import { count, days, daysBetween, fmtDate, money, today } from "../lib/format";
import { Avatar, Bar, Button, Empty, Icon, Money, Page, StatusBadge, useNav } from "../ui";
import { MonthChart, Legend } from "../ui/Chart";
import { Deadlines, VatCard } from "../ui/tax";

export default function Dashboard() {
  const db = useDb();
  const nav = useNav();
  const year = new Date().getFullYear();
  const month = new Date().getMonth();
  const o = useMemo(() => outstanding(db), [db]);
  const ps = useMemo(() => pausalState(db, year), [db, year]);
  const company = isCompany(db);
  const profit = useMemo(() => (company ? profitState(db, year) : null), [db, year, company]);
  const paid = useMemo(() => incomePaid(db, year), [db, year]);
  const m = useMemo(() => monthly(db, year, "issued"), [db, year]);
  const t = today();
  const attention = db.invoices
    .filter((i) => i.status === "open" || i.status === "draft")
    .sort((a, b) => (a.dueDate < b.dueDate ? -1 : 1))
    .slice(0, 6);
  const hour = new Date().getHours();
  const hello = hour < 10 ? "Dobré ráno" : hour < 18 ? "Dobrý den" : "Dobrý večer";
  const first = db.company.name.replace(/^(Ing\.|Bc\.|Mgr\.|MUDr\.|JUDr\.)\s*/i, "").split(" ")[0];

  return (
    <Page
      title={company ? hello : `${hello}, ${first}`}
      actions={
        <>
          <Button icon="receipt" onClick={() => nav({ page: "expenses" })}>Náklad</Button>
          <Button variant="accent" icon="plus" onClick={() => nav({ page: "invoice-edit", id: null })}>Nová faktura</Button>
        </>
      }
    >
      {db.invoices.length === 0 && (
        <div className="card pad row">
          <div className="empty-icon" style={{ margin: 0 }}><Icon name="folder" size={22} /></div>
          <div className="grow">
            <b>Začni načtením svých dosavadních faktur</b>
            <div className="muted small">Appka přečte PDF ve složkách roků, doplní odběratele z ARES a {company ? "dopočítá výnosy firmy" : db.pausal.enabled ? "spočítá, kolik ti letos zbývá do limitu paušálu" : "dopočítá příjmy"}.</div>
          </div>
          <Button variant="primary" icon="refresh" onClick={() => nav({ page: "folder" })}>Načíst ze složky</Button>
        </div>
      )}
      <div className="card stats">
        {profit ? (
          <>
            <Stat label={`Výnosy ${year}`} sub={usesVat(db) ? "vystavené faktury bez DPH" : "vystavené faktury"} value={profit.revenue} />
            <Stat label={profit.afterTax < 0 ? "Ztráta" : "Čistý zisk"} sub={profit.tax ? `po odhadu daně ${money(profit.tax, "CZK", { whole: true })}` : "po odečtení nákladů"} value={profit.afterTax} tone={profit.afterTax < 0 ? "red" : undefined} />
          </>
        ) : (
          <>
            <Stat label={`Přijato v roce ${year}`} sub="podle data úhrady" value={paid} />
            <Stat label="Vystaveno tento měsíc" sub={month > 0 ? `minulý měsíc ${money(m.income[month - 1]!, "CZK", { whole: true })}` : "první měsíc roku"} value={m.income[month]!} />
          </>
        )}
        <Stat label="Čeká na platbu" sub={`${count(o.openCount, "faktura", "faktury", "faktur")} ve splatnosti`} value={o.open} />
        <Stat label="Po splatnosti" sub={o.overdueCount ? `${count(o.overdueCount, "faktura", "faktury", "faktur")} k připomenutí` : "všechno v pořádku"} value={o.overdue} tone={o.overdue > 0 ? "red" : undefined} />
      </div>

      <div className="grid" style={{ gridTemplateColumns: "minmax(0,1.55fr) minmax(0,1fr)" }}>
        <div className="card">
          <div className="card-head">
            <h2>{company ? "Výnosy a náklady" : "Fakturace"} {year}</h2>
            <div className="row" style={{ gap: 16 }}>{company && <Legend income="Výnosy" expense="Náklady" />}<button className="link" onClick={() => nav({ page: "stats" })}>Statistiky</button></div>
          </div>
          <div className="card-body"><MonthChart income={m.income} expense={company ? m.expense : undefined} year={year} height={214} /></div>
        </div>
        {hasDeadlines(db) && !db.pausal.enabled ? (
          <div className="card">
            <div className="card-head"><h2>Nejbližší termíny</h2><button className="link" onClick={() => nav({ page: "taxes" })}>{company ? "Daně firmy" : "Daně"}</button></div>
            <Deadlines limit={4} />
          </div>
        ) : db.pausal.enabled ? (
          <div className="card">
            <div className="card-head">
              <h2>Paušální režim</h2>
              <span className={`badge ${ps.level === "ok" ? "paid" : ps.level === "watch" ? "open" : "overdue"}`}><i className="dot" />{ps.band}. pásmo</span>
            </div>
            <div className="card-body col" style={{ gap: 12 }}>
              <div>
                <div className="stat-value" style={{ marginTop: 0 }}>
                  <Money value={ps.income} whole /> <small>z {money(ps.limit, "CZK", { whole: true })}</small>
                </div>
              </div>
              <Bar ratio={ps.ratio} pending={ps.pending / ps.limit} level={ps.level} thick />
              <div className="row between small muted">
                <span>{Math.round(ps.ratio * 100)} % limitu</span>
                {ps.pending > 0 && <span>+ {money(ps.pending, "CZK", { whole: true })} čeká na úhradu</span>}
              </div>
              <div className={`banner ${ps.level === "ok" ? "green" : ps.level === "watch" ? "" : "red"}`}>
                <Icon name={ps.level === "ok" ? "check" : "alert"} />
                <span>{ps.message}</span>
              </div>
              <button className="link" style={{ alignSelf: "flex-start" }} onClick={() => nav({ page: "taxes" })}>Podrobnosti a měsíční platby</button>
            </div>
          </div>
        ) : (
          <VatCard year={year} />
        )}
      </div>

      <div className="grid" style={{ gridTemplateColumns: "minmax(0,1.55fr) minmax(0,1fr)" }}>
        <div className="card">
          <div className="card-head">
            <h2>Co čeká na vyřízení</h2>
            <button className="link" onClick={() => nav({ page: "invoices" })}>Všechny faktury</button>
          </div>
          {attention.length === 0 ? (
            <Empty icon="check" title="Nic nehoří" text="Všechny vystavené faktury jsou zaplacené." />
          ) : (
            attention.map((i) => {
              const d = daysBetween(t, i.dueDate);
              return (
                <div key={i.id} className="list-row click" onClick={() => nav({ page: "invoice", id: i.id })}>
                  <Avatar name={i.client.name} />
                  <div className="grow">
                    <div className="ellipsis" style={{ fontWeight: 600 }}>{i.client.name || "Bez odběratele"}</div>
                    <div className="small muted">{i.number || "koncept"} · {i.status === "draft" ? "rozpracováno" : d < 0 ? `${days(-d)} po splatnosti` : d === 0 ? "splatná dnes" : `splatná za ${days(d)}`}</div>
                  </div>
                  <StatusBadge status={viewStatus(db, i)} />
                  <div className="num right" style={{ width: 110, fontWeight: 620 }}>{money(invTotals(db, i).remaining, i.currency)}</div>
                </div>
              );
            })
          )}
        </div>
        <div className="card">
          <div className="card-head"><h2>Poslední aktivita</h2></div>
          <Activity />
        </div>
      </div>
    </Page>
  );
}

function Stat({ label, sub, value, tone }: { label: string; sub: string; value: number; tone?: "red" }) {
  return (
    <div className="stat">
      <div className="stat-label">{label}</div>
      <div className="stat-value" style={tone ? { color: "var(--red)" } : undefined}><Money value={value} whole /></div>
      <div className="stat-sub">{sub}</div>
    </div>
  );
}

function Activity() {
  const db = useDb();
  if (!db.activity.length) return <Empty icon="clock" title="Zatím klid" text="Tady uvidíš přijaté platby, odeslané faktury a upomínky." />;
  const icon = { info: "file", paid: "check", mail: "mail", warn: "alert" } as const;
  return (
    <div>
      {db.activity.slice(0, 7).map((a, i) => (
        <div className="list-row" key={i}>
          <div className="empty-icon" style={{ width: 30, height: 30, borderRadius: 9, margin: 0, color: a.kind === "paid" ? "var(--green)" : undefined, background: a.kind === "paid" ? "var(--green-bg)" : undefined }}>
            <Icon name={icon[a.kind]} size={15} />
          </div>
          <div className="grow">
            <div style={{ lineHeight: 1.3 }}>{a.text}</div>
            <div className="small muted">{fmtDate(a.at.slice(0, 10))}</div>
          </div>
        </div>
      ))}
    </div>
  );
}
