import { useMemo } from "react";
import { useDb } from "../lib/store";
import { incomePaid, invTotals, monthly, outstanding, viewStatus } from "../lib/calc";
import { pausalState } from "../lib/pausal";
import { daysBetween, fmtDate, money, today } from "../lib/format";
import { Avatar, Bar, Button, Empty, Icon, Money, Page, StatusBadge, useNav } from "../ui";
import { MonthChart } from "../ui/Chart";

export default function Dashboard() {
  const db = useDb();
  const nav = useNav();
  const year = new Date().getFullYear();
  const month = new Date().getMonth();
  const o = useMemo(() => outstanding(db), [db]);
  const ps = useMemo(() => pausalState(db, year), [db, year]);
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
      title={`${hello}, ${first}`}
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
            <div className="muted small">Appka přečte PDF ve složkách roků, doplní odběratele z ARES a spočítá, kolik ti letos zbývá do limitu paušálu.</div>
          </div>
          <Button variant="primary" icon="refresh" onClick={() => nav({ page: "folder" })}>Načíst ze složky</Button>
        </div>
      )}
      <div className="grid g4">
        <div className="card stat">
          <div className="stat-label"><i className="dot" style={{ background: "var(--green)" }} />Přijato v roce {year}</div>
          <div className="stat-value"><Money value={paid} whole /></div>
          <div className="stat-sub">podle data úhrady</div>
        </div>
        <div className="card stat">
          <div className="stat-label"><i className="dot" style={{ background: "#e3a21a" }} />Čeká na platbu</div>
          <div className="stat-value"><Money value={o.open} whole /></div>
          <div className="stat-sub">{o.openCount} {o.openCount === 1 ? "faktura" : o.openCount >= 2 && o.openCount <= 4 ? "faktury" : "faktur"} ve splatnosti</div>
        </div>
        <div className="card stat">
          <div className="stat-label"><i className="dot" style={{ background: "var(--red)" }} />Po splatnosti</div>
          <div className="stat-value" style={o.overdue > 0 ? { color: "var(--red)" } : undefined}><Money value={o.overdue} whole /></div>
          <div className="stat-sub">{o.overdueCount ? `${o.overdueCount}× je potřeba připomenout` : "všechno v pořádku"}</div>
        </div>
        <div className="card stat">
          <div className="stat-label"><i className="dot" style={{ background: "var(--accent)" }} />Vystaveno tento měsíc</div>
          <div className="stat-value"><Money value={m.income[month]!} whole /></div>
          <div className="stat-sub">{month > 0 ? `minulý měsíc ${money(m.income[month - 1]!, "CZK", { whole: true })}` : "první měsíc roku"}</div>
        </div>
      </div>

      <div className="grid" style={{ gridTemplateColumns: "minmax(0,1.55fr) minmax(0,1fr)" }}>
        <div className="card">
          <div className="card-head">
            <h2>Fakturace {year}</h2>
            <button className="link" onClick={() => nav({ page: "stats" })}>Statistiky</button>
          </div>
          <div className="card-body"><MonthChart income={m.income} year={year} /></div>
        </div>
        {db.pausal.enabled ? (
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
          <div className="card">
            <div className="card-head"><h2>Poslední aktivita</h2></div>
            <Activity />
          </div>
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
                    <div className="small muted">{i.number || "koncept"} · {i.status === "draft" ? "rozpracováno" : d < 0 ? `${-d} dní po splatnosti` : d === 0 ? "splatná dnes" : `splatná za ${d} dní`}</div>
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
