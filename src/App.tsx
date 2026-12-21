import { useEffect, useMemo, useState } from "react";
import { clearError, flush, init, useDb, useLocal, useStore } from "./lib/store";
import { startAutomation } from "./lib/automation";
import { outstanding } from "./lib/calc";
import { pausalState } from "./lib/pausal";
import { backend, isTauri } from "./lib/backend";
import { money } from "./lib/format";
import { Bar, Button, Icon, NavCtx, ToastHost, useToast, type Route } from "./ui";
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
  const [update, setUpdate] = useState<{ version: string } | null>(null);
  const [updating, setUpdating] = useState(false);

  useEffect(() => {
    const t = local.theme === "system" ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : local.theme;
    document.documentElement.dataset.theme = t;
  }, [local.theme]);

  useEffect(() => {
    if (!local.dataDir) return;
    startAutomation();
    if (local.autoUpdateCheck && isTauri) {
      const t = setTimeout(() => backend.updateCheck(local.githubToken).then((u) => u && setUpdate(u)).catch(() => {}), 4000);
      return () => clearTimeout(t);
    }
  }, [local.dataDir]);

  useEffect(() => {
    if (error) { toast(error, "error"); clearError(); }
  }, [error]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "n") { e.preventDefault(); setRoute({ page: "invoice-edit", id: null }); }
    };
    window.addEventListener("keydown", h);
    window.addEventListener("beforeunload", () => { flush(); });
    return () => window.removeEventListener("keydown", h);
  }, []);

  const year = new Date().getFullYear();
  const o = useMemo(() => outstanding(db), [db]);
  const ps = useMemo(() => pausalState(db, year), [db, year]);

  if (!local.dataDir || !db.company.name) return <Onboarding />;

  const active = route.page === "invoice" || route.page === "invoice-edit" ? "invoices" : route.page === "contact" ? "contacts" : route.page;

  return (
    <NavCtx.Provider value={(r) => { setRoute(r); document.querySelector(".content")?.scrollTo(0, 0); }}>
      <div className={`app ${isMac ? "mac" : ""}`}>
        <aside className="sidebar">
          <div className="drag" data-tauri-drag-region />
          <div className="brand">
            <div className="brand-mark">F</div>
            <div className="grow">
              <div className="brand-name ellipsis">Freekturoid</div>
              <div className="brand-sub ellipsis">{db.company.name}</div>
            </div>
          </div>
          <nav className="nav">
            {NAV.map((g, gi) => (
              <div key={gi} className="col" style={{ gap: 1 }}>
                {g.label && <div className="nav-label">{g.label}</div>}
                {g.items.map((it) => (
                  <button key={it.page} className={`nav-item ${active === it.page ? "active" : ""}`} onClick={() => setRoute({ page: it.page } as Route)}>
                    <Icon name={it.icon} size={17} />
                    {it.label}
                    {it.page === "invoices" && o.overdueCount > 0 && <span className="nav-count">{o.overdueCount}</span>}
                  </button>
                ))}
              </div>
            ))}
          </nav>
          {update && (
            <div className="side-card">
              <div className="row between"><b>Nová verze {update.version}</b><Icon name="sparkle" style={{ color: "var(--accent)" }} /></div>
              <Button sm variant="accent" style={{ width: "100%", marginTop: 8 }} disabled={updating}
                onClick={() => { setUpdating(true); backend.updateInstall(local.githubToken).catch((e) => { setUpdating(false); toast(String(e), "error"); }); }}>
                {updating ? "Stahuji…" : "Aktualizovat a restartovat"}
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
          <button className={`nav-item ${active === "settings" ? "active" : ""}`} style={{ marginTop: 8 }} onClick={() => setRoute({ page: "settings" })}>
            <Icon name="settings" size={17} />
            Nastavení
          </button>
        </aside>
        <main className="main">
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
          {route.page === "taxes" && <Taxes />}
          {route.page === "bank" && <Bank />}
          {route.page === "folder" && <Folder />}
          {route.page === "settings" && <Settings />}
        </main>
      </div>
    </NavCtx.Provider>
  );
}

export default function App() {
  const ready = useStore((s) => s.ready);
  useEffect(() => { init(); }, []);
  if (!ready) return null;
  return (
    <ToastHost>
      <Shell />
    </ToastHost>
  );
}
