import { useMemo, useState } from "react";
import { useDb } from "../lib/store";
import { invTotals, TYPE_LABEL, viewStatus, years, type ViewStatus } from "../lib/calc";
import { count, fmtDate, money, round2, yearOf } from "../lib/format";
import { deleteInvoice, markPaid, markUnpaid } from "../lib/actions";
import { savePdf } from "../lib/docs";
import { backend } from "../lib/backend";
import { Avatar, Button, Confirm, Empty, Icon, Input, Menu, Page, Seg, Select, StatusBadge, useAction, useNav, useToast } from "../ui";

const doklady = (n: number) => count(n, "doklad", "doklady", "dokladů");
type Tab = "all" | "draft" | "open" | "overdue" | "paid";

export default function Invoices() {
  const db = useDb();
  const nav = useNav();
  const { run } = useAction();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>("all");
  const [year, setYear] = useState<number | 0>(new Date().getFullYear());
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [del, setDel] = useState<string[] | null>(null);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return db.invoices
      .filter((i) => !year || yearOf(i.issueDate) === year)
      .filter((i) => !needle || `${i.number} ${i.client.name} ${i.vs} ${i.tags.join(" ")} ${i.lines.map((l) => l.name).join(" ")}`.toLowerCase().includes(needle))
      .map((i) => ({ i, st: viewStatus(db, i), t: invTotals(db, i) }))
      .sort((a, b) => (a.i.issueDate === b.i.issueDate ? (a.i.number < b.i.number ? 1 : -1) : a.i.issueDate < b.i.issueDate ? 1 : -1));
  }, [db, year, q]);

  const inTab = (st: ViewStatus, t: Tab) =>
    t === "all" ? true : t === "open" ? st === "open" || st === "partial" || st === "overdue" : st === t;
  const inTabs = (t: Tab) => rows.filter((r) => inTab(r.st, t)).length;
  const shown = rows.filter((r) => inTab(r.st, tab));
  const sum = round2(shown.filter((r) => r.st !== "cancelled" && r.st !== "draft" && r.i.type !== "proforma").reduce((s, r) => s + r.t.total * r.i.exchangeRate, 0));
  const allSel = shown.length > 0 && shown.every((r) => sel.has(r.i.id));
  const toggle = (id: string) => { const n = new Set(sel); n.has(id) ? n.delete(id) : n.add(id); setSel(n); };
  const selected = shown.filter((r) => sel.has(r.i.id));

  return (
    <Page
      title="Faktury"
      actions={
        <>
          <div className="search"><Icon name="search" /><Input placeholder="Hledat číslo, klienta, položku…" value={q} onChange={setQ} /></div>
          <Menu items={[
            { label: "Zálohová faktura", icon: "file", onClick: () => nav({ page: "invoice-edit", id: null, from: { type: "proforma" } }) },
            { label: "Načíst PDF ze složky", icon: "folder", onClick: () => nav({ page: "folder" }) },
          ]}><Button iconOnly icon="more" aria-label="Další" /></Menu>
          <Button variant="accent" icon="plus" onClick={() => nav({ page: "invoice-edit", id: null })}>Nová faktura</Button>
        </>
      }
    >
      <div className="row between wrap">
        <Seg value={tab} onChange={(t) => { setTab(t); setSel(new Set()); }} options={[
          { value: "all", label: "Vše", count: inTabs("all") },
          { value: "draft", label: "Koncepty", count: inTabs("draft") },
          { value: "open", label: "Nezaplacené", count: inTabs("open") },
          { value: "overdue", label: "Po splatnosti", count: inTabs("overdue") },
          { value: "paid", label: "Zaplacené", count: inTabs("paid") },
        ]} />
        <Select style={{ width: 130 }} value={year} onChange={setYear} options={[{ value: 0, label: "Všechny roky" }, ...years(db).map((y) => ({ value: y, label: String(y) }))]} />
      </div>

      {selected.length > 0 && (
        <div className="card row selbar">
          <b>{selected.length} vybráno</b>
          <div className="grow" />
          <Button sm icon="check" onClick={() => { const open = selected.filter((r) => r.i.status === "open"); open.forEach((r) => markPaid(r.i.id)); setSel(new Set()); toast(open.length ? `Zaplaceno: ${doklady(open.length)}` : "Ve výběru není žádný nezaplacený doklad"); }}>Označit jako zaplacené</Button>
          <Button sm icon="download" onClick={() => run("pdf", async () => { for (const r of selected) if (r.i.status !== "draft") await savePdf(r.i.id); }, "PDF uložena do složky")}>Uložit PDF</Button>
          <Button sm variant="danger" icon="trash" onClick={() => setDel(selected.map((r) => r.i.id))}>Smazat</Button>
        </div>
      )}

      <div className="card">
        {shown.length === 0 ? (
          db.invoices.length === 0 ? (
            <Empty icon="invoice" title="Zatím tu není žádná faktura" text="Vystav první fakturu, nebo načti stávající PDF ze své složky.">
              <Button variant="accent" icon="plus" onClick={() => nav({ page: "invoice-edit", id: null })}>Nová faktura</Button>
              <Button icon="folder" onClick={() => nav({ page: "folder" })}>Načíst ze složky</Button>
            </Empty>
          ) : (
            <Empty icon="search" title="Nic neodpovídá" text="Zkus jiný filtr, rok nebo hledaný výraz." />
          )
        ) : (
          <table className="tbl">
            <thead>
              <tr>
                <th style={{ width: 34 }}><input type="checkbox" className="check" checked={allSel} onChange={() => setSel(allSel ? new Set() : new Set(shown.map((r) => r.i.id)))} /></th>
                <th>Číslo</th>
                <th>Odběratel</th>
                <th>Vystaveno</th>
                <th>Splatnost</th>
                <th>Stav</th>
                <th className="right">Částka</th>
                <th style={{ width: 40 }} />
              </tr>
            </thead>
            <tbody>
              {shown.map(({ i, st, t }) => (
                <tr key={i.id} className="click" onClick={() => nav(i.status === "draft" ? { page: "invoice-edit", id: i.id } : { page: "invoice", id: i.id })}>
                  <td onClick={(e) => e.stopPropagation()}><input type="checkbox" className="check" checked={sel.has(i.id)} onChange={() => toggle(i.id)} /></td>
                  <td className="strong num">
                    {i.number || "—"}
                    {i.type !== "invoice" && <div className="small muted" style={{ fontWeight: 500 }}>{TYPE_LABEL[i.type]}</div>}
                  </td>
                  <td>
                    <div className="row"><Avatar name={i.client.name} /><div className="grow"><div className="ellipsis" style={{ maxWidth: 300 }}>{i.client.name || "Bez odběratele"}</div>
                      {i.tags.length > 0 && <div className="row" style={{ gap: 4, marginTop: 2 }}>{i.tags.map((t2) => <span className="tag" key={t2}>{t2}</span>)}</div>}</div></div>
                  </td>
                  <td className="num muted">{fmtDate(i.issueDate)}</td>
                  <td className="num muted">{fmtDate(i.dueDate)}</td>
                  <td><StatusBadge status={st} /></td>
                  <td className="right num strong">{money(t.total, i.currency)}</td>
                  <td>
                    <Menu items={[
                      { label: "Označit jako zaplacenou", icon: "check", onClick: () => markPaid(i.id), hidden: i.status !== "open" },
                      { label: "Zrušit úhradu", icon: "undo", onClick: () => markUnpaid(i.id), hidden: i.status !== "paid" },
                      { label: "Upravit", icon: "edit", onClick: () => nav({ page: "invoice-edit", id: i.id }), hidden: !!i.imported },
                      { label: "Duplikovat", icon: "copy", onClick: () => nav({ page: "invoice-edit", id: null, from: { duplicate: i.id } }) },
                      { label: "Otevřít PDF", icon: "eye", onClick: () => run("open", async () => backend.openPath(await savePdf(i.id))), hidden: i.status === "draft" },
                      { label: "Smazat", icon: "trash", danger: true, divider: true, onClick: () => setDel([i.id]) },
                    ]} />
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td />
                <td colSpan={5} className="muted">{doklady(shown.length)}</td>
                <td className="right num">{money(sum)}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        )}
      </div>
      {del && (
        <Confirm title={del.length === 1 ? "Smazat doklad?" : `Smazat ${doklady(del.length)}?`} text="Doklad zmizí z appky i ze statistik. Původní PDF načtená ze složky zůstanou na disku." confirm="Smazat" danger
          onConfirm={() => { del.forEach((id) => deleteInvoice(id)); setSel(new Set()); }} onClose={() => setDel(null)} />
      )}
    </Page>
  );
}
