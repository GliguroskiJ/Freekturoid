import { useEffect, useMemo, useState } from "react";
import { clearError, flush, init, switchSubject, useDb, useLocal, useStore } from "./lib/store";
import { startAutomation } from "./lib/automation";
import { outstanding } from "./lib/calc";
import { pausalState } from "./lib/pausal";
import { hasDeadlines, upcoming } from "./lib/taxes";
import { isCompany } from "./lib/entity";
import { openUpdateDialog, startUpdateSchedule, useUpdates } from "./lib/updates";
import UpdateDialog from "./UpdateDialog";
import { fmtDate, money } from "./lib/format";
import { Bar, Button, Icon, Menu, NavCtx, ToastHost, useAction, useToast, type Route } from "./ui";
import { fadeTheme, useThumb } from "./ui/motion";
import { inDays } from "./ui/tax";
import Onboarding from "./pages/Onboarding";
import Dashboard from "./pages/Dashboard";
import Invoices from "./pages/Invoices";
import InvoiceDetail from "./pages/InvoiceDetail";
import InvoiceEditor from "./pages/InvoiceEditor";
import Contacts, { ContactDetail } from "./pages/Contacts";
import Expenses from "./pages/Expenses";
import Recurring from "./pages/Recurring";
import Items from "./pages/Items";
import Stats from "./pages/Stats";
import Taxes from "./pages/Taxes";
import CompanyTaxes from "./pages/CompanyTaxes";
import Bank from "./pages/Bank";
import Folder from "./pages/Folder";
import Settings from "./pages/Settings";

const isMac = navigator.userAgent.includes("Mac");

const NAV: { label?: string; items: { page: Route["page"]; label: string; icon: string }[] }[] = [
  { items: [
    { page: "dashboard", label: "Přehled", icon: "home" },
    { page: "invoices", label: "Faktury", icon: "invoice" },
    { page: "expenses", label: "Náklady", icon: "receipt" },
    { page: "contacts", label: "Kontakty", icon: "users" },
  ] },
  { label: "Automatizace", items: [
    { page: "recurring", label: "Pravidelné", icon: "repeat" },
    { page: "bank", label: "Banka a platby", icon: "bank" },
    { page: "items", label: "Ceník", icon: "box" },
  ] },
  { label: "Přehledy", items: [
    { page: "stats", label: "Statistiky", icon: "chart" },
    { page: "taxes", label: "Paušál a daně", icon: "shield" },
    { page: "folder", label: "Složka a historie", icon: "folder" },
  ] },
];

function Shell() {
  const db = useDb();
  const local = useLocal();
  const error = useStore((s) => s.error);
  const toast = useToast();
  const [route, setRoute] = useState<Route>({ page: "dashboard" });
  const upd = useUpdates();
  const { busy, run } = useAction();

  useEffect(() => {
    const dark = matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const t = local.theme === "system" ? (dark.matches ? "dark" : "light") : local.theme;
      const root = document.documentElement;
      if (root.dataset.theme === t) return;
      if (root.dataset.theme) fadeTheme(() => { root.dataset.theme = t; }); else root.dataset.theme = t;
    };
    apply();
    dark.addEventListener("change", apply);
    return () => dark.removeEventListener("change", apply);
  }, [local.theme]);

  useEffect(() => {
    if (!local.dataDir) return;
    startAutomation();
    startUpdateSchedule();
  }, [local.dataDir]);

  useEffect(() => {
    if (error) { toast(error, "error"); clearError(); }
  }, [error]);

  const ready = !!local.dataDir && !!db.company.name;
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (!ready || !(e.metaKey || e.ctrlKey) || e.altKey) return;
      // rozepsané okno zkratka nesmí zavřít
      if (document.querySelector(".modal:not(.leaving *)")) return;
      const key = e.key.toLowerCase();
      if (key === "n") setRoute({ page: "invoice-edit", id: null });
      else if (key === ",") setRoute({ page: "settings" });
      else if (key === "f") {
        const box = document.querySelector<HTMLInputElement>(".search .input");
        if (!box) return;
        box.focus();
        box.select();
      } else return;
      e.preventDefault();
    };
    const save = () => { flush(); };
    window.addEventListener("keydown", h);
    window.addEventListener("beforeunload", save);
    return () => { window.removeEventListener("keydown", h); window.removeEventListener("beforeunload", save); };
  }, [ready]);

  // po přepnutí firmy začínáme na přehledu, otevřená faktura patří té předchozí
  useEffect(() => { setRoute({ page: "dashboard" }); }, [local.dataDir]);

  const year = new Date().getFullYear();
  const company = isCompany(db);
  const o = useMemo(() => outstanding(db), [db]);
  const ps = useMemo(() => pausalState(db, year), [db, year]);
  const next = useMemo(() => (hasDeadlines(db) && !db.pausal.enabled ? upcoming(db)[0] : undefined), [db]);
  const navRef = useThumb<HTMLElement>(`${route.page}${company}${ready}`);

  if (!ready) return <Onboarding />;
  if (route.page === "add-subject") return <Onboarding key="add" onClose={() => setRoute({ page: "dashboard" })} />;

  const active = route.page === "invoice" || route.page === "invoice-edit" ? "invoices" : route.page === "contact" ? "contacts" : route.page;

  return (
    <NavCtx.Provider value={(r) => { setRoute(r); document.querySelector(".content")?.scrollTo(0, 0); }}>
      <div className={`app ${isMac ? "mac" : ""}`}>
        <aside className="sidebar">
          <div className="drag" data-tauri-drag-region />
          <div className="brand">
            <Menu left items={[
              ...local.subjects.map((x) => ({ label: x.name, icon: x.entity === "company" ? "building" : "user", current: x.dir === local.dataDir, onClick: () => { run("switch", () => switchSubject(x.dir)); } })),
              { label: "Přidat firmu nebo živnost", icon: "plus", divider: true, onClick: () => setRoute({ page: "add-subject" }) },
            ]}>
              <button className="brand-btn" aria-label={`${db.company.name}, přepnout firmu`} disabled={busy === "switch"}>
                <span className="brand-mark">F</span>
                <span className="grow">
                  <span className="brand-name ellipsis">Freekturoid</span>
                  <span className="brand-sub ellipsis">{db.company.name}</span>
                </span>
                {busy === "switch" ? <span className="spinner" /> : <Icon name="chevrons" size={15} style={{ color: "var(--muted)" }} />}
              </button>
            </Menu>
          </div>
          <nav className="nav" ref={navRef}>
            <i className="thumb" aria-hidden />
            {NAV.map((g, gi) => (
              <div key={gi} className="col" style={{ gap: 1 }}>
                {g.label && <div className="nav-label">{g.label}</div>}
                {g.items.map((it) => (
                  <button key={it.page} data-on={active === it.page} aria-current={active === it.page ? "page" : undefined} className={`nav-item ${active === it.page ? "active" : ""}`} onClick={() => setRoute({ page: it.page } as Route)}>
                    <Icon name={it.icon} size={17} />
                    {it.page === "taxes" ? (company ? "Daně firmy" : db.pausal.enabled ? "Paušál a daně" : "Daně") : it.label}
                    {it.page === "invoices" && o.overdueCount > 0 && <span className="nav-count">{o.overdueCount}</span>}
                  </button>
                ))}
              </div>
            ))}
          </nav>
          {upd.info && (
            <div className="side-card">
              <div className="row between"><b>Nová verze {upd.info.version}</b><Icon name="sparkle" style={{ color: "var(--accent)" }} /></div>
              <Button sm variant="accent" style={{ width: "100%", marginTop: 8 }} onClick={openUpdateDialog}>
                {upd.phase === "downloading" ? `Stahuji… ${Math.round(upd.progress * 100)} %` : "Zobrazit aktualizaci"}
              </Button>
            </div>
          )}
          {db.pausal.enabled && (
            <button className="side-card" style={{ textAlign: "left" }} onClick={() => setRoute({ page: "taxes" })}>
              <div className="row between small"><span className="muted">{ps.band}. pásmo paušálu</span><b className="num">{Math.round(ps.ratio * 100)} %</b></div>
              <Bar ratio={ps.ratio} pending={ps.pending / ps.limit} level={ps.level} />
              <div className="small muted" style={{ marginTop: 7 }}>Zbývá {money(ps.remaining, "CZK", { whole: true })}</div>
            </button>
          )}
          {next && (
            <button className="side-card" style={{ textAlign: "left" }} onClick={() => setRoute({ page: "taxes" })}>
              <div className="small muted">Nejbližší termín {inDays(next.date)}</div>
              <b className="ellipsis" style={{ display: "block", marginTop: 2 }}>{next.title}</b>
              <div className="row between small muted num"><span>{fmtDate(next.date)}</span>{!!next.amount && next.amount > 0 && !next.running && <span>{money(next.amount, "CZK", { whole: true })}</span>}</div>
            </button>
          )}
          <button aria-current={active === "settings" ? "page" : undefined} className={`nav-item ${active === "settings" ? "active" : ""}`} style={{ marginTop: 8 }} onClick={() => setRoute({ page: "settings" })}>
            <Icon name="settings" size={17} />
            Nastavení
          </button>
        </aside>
        <main className="main" key={local.dataDir}>
          {route.page === "dashboard" && <Dashboard />}
          {route.page === "invoices" && <Invoices />}
          {route.page === "invoice" && <InvoiceDetail id={route.id} key={route.id} />}
          {route.page === "invoice-edit" && <InvoiceEditor id={route.id} from={route.from} key={route.id || "new"} />}
          {route.page === "contacts" && <Contacts />}
          {route.page === "contact" && <ContactDetail id={route.id} key={route.id} />}
          {route.page === "expenses" && <Expenses />}
          {route.page === "recurring" && <Recurring />}
          {route.page === "items" && <Items />}
          {route.page === "stats" && <Stats />}
          {route.page === "taxes" && (company ? <CompanyTaxes /> : <Taxes />)}
          {route.page === "bank" && <Bank />}
          {route.page === "folder" && <Folder />}
          {route.page === "settings" && <Settings />}
        </main>
        <UpdateDialog />
      </div>
    </NavCtx.Provider>
  );
}

export default function App() {
  const ready = useStore((s) => s.ready);
  useEffect(() => { init(); }, []);
  if (!ready) return <div className="splash"><div className="brand-mark">F</div></div>;
  return (
    <ToastHost>
      <Shell />
    </ToastHost>
  );
}
