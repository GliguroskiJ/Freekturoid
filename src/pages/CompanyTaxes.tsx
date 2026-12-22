import { useMemo, useState } from "react";
import { update, useDb } from "../lib/store";
import { years, usesVat } from "../lib/calc";
import { ADVANCE_FREE, DIVIDEND_TAX, profitState, taxAdvances } from "../lib/taxes";
import { legalFormName, paysDividends } from "../lib/entity";
import { money } from "../lib/format";
import { Field, Money, NumInput, Page, Select, Setting, Switch } from "../ui";
import { Deadlines, VatCard } from "../ui/tax";

const kc = (n: number) => money(n, "CZK", { whole: true });

export default function CompanyTaxes() {
  const db = useDb();
  const [year, setYear] = useState(new Date().getFullYear());
  const p = useMemo(() => profitState(db, year), [db, year]);
  const t = db.taxes;
  const set = (patch: Partial<typeof t>) => update((d) => { Object.assign(d.taxes, patch); });
  const adv = taxAdvances(t.lastTax);
  const partnersTaxed = db.company.legalForm === "111";

  return (
    <Page title="Daně firmy" actions={<Select aria-label="Rok" style={{ width: 100 }} value={year} onChange={setYear} options={years(db).map((y) => ({ value: y, label: String(y) }))} />}>
      <div className="card">
        <div className="card-head"><h2>Zisk a daň {year}</h2><span className="muted small">{legalFormName(db.company.legalForm)}</span></div>
        <div className="card-body">
          <ProfitFlow p={p} />
        </div>
        <div className="card-note">
          Odhad z dokladů v appce{usesVat(db) ? ", všechny částky jsou bez DPH" : ""}. Nezná odpisy a mzdy počítá, jen když je zapíšeš jako náklad.
          {p.nonDeductible > 0 && ` Z nákladů je ${kc(p.nonDeductible)} daňově neuznatelných.`}
          {partnersTaxed && " Zisk veřejné obchodní společnosti daní její společníci."}
        </div>
      </div>

      <div className="grid g2" style={{ alignItems: "start" }}>
        <div className="card">
          <div className="card-head"><h2>Nejbližší termíny</h2></div>
          <Deadlines limit={7} />
          <div className="card-note">Tři dny předem přijde upozornění. Odškrtni, co máš podané.</div>
        </div>
        <div className="card">
          <div className="card-head"><h2>Podle čeho se počítá</h2></div>
          <div className="card-body" style={{ paddingTop: 6, paddingBottom: 6 }}>
            <Setting title="Poslední známá daň" desc={t.lastTax > ADVANCE_FREE ? `Zálohy: ${adv.months.length}× ${kc(adv.amount)} ročně.` : `Z posledního přiznání. Do ${kc(ADVANCE_FREE)} se zálohy neplatí.`}>
              <NumInput style={{ width: 130 }} value={t.lastTax} onChange={(n) => set({ lastTax: Math.max(0, n) })} placeholder="0" />
            </Setting>
            <Setting title="Ztráta z minulých let" desc="Kolik ze základu daně chceš odečíst.">
              <NumInput style={{ width: 130 }} value={t.lossCarry} onChange={(n) => set({ lossCarry: Math.max(0, n) })} placeholder="0" />
            </Setting>
            <Setting title="Přiznání podává" desc="Určuje termín daně z příjmů.">
              <Select style={{ width: 190 }} value={t.filing} onChange={(v) => set({ filing: v })} options={[{ value: "electronic", label: "Firma elektronicky" }, { value: "advisor", label: "Daňový poradce" }, { value: "paper", label: "Firma na papíře" }]} />
            </Setting>
            <Setting title="Firma má zaměstnance" desc="I jednatele s odměnou. Přidá měsíční odvody do 20. dne."><Switch on={t.employees} onChange={(v) => set({ employees: v })} /></Setting>
          </div>
        </div>
      </div>

      <VatCard year={year} />

      <div className="card">
        <div className="card-head"><h2>Roky vedle sebe</h2></div>
        <table className="tbl">
          <thead><tr><th>Rok</th><th className="right">Výnosy</th><th className="right">Náklady</th><th className="right">Zisk</th><th className="right">Odhad daně</th></tr></thead>
          <tbody>{years(db).map((y) => {
            const r = profitState(db, y);
            return <tr key={y}><td className="strong">{y}</td><td className="right num">{kc(r.revenue)}</td><td className="right num muted">{kc(r.costs + r.nonDeductible)}</td><td className="right num strong">{kc(r.profit)}</td><td className="right num muted">{kc(r.tax)}</td></tr>;
          })}</tbody>
        </table>
      </div>
    </Page>
  );
}

/** Cesta peněz: z výnosů ubývají náklady a daň, zbytek zůstává firmě nebo jde společníkům. */
function ProfitFlow({ p }: { p: ReturnType<typeof profitState> }) {
  const db = useDb();
  const costs = p.costs + p.nonDeductible;
  const all = Math.max(p.revenue, costs + p.tax, 1);
  const kept = Math.max(0, p.revenue - costs - p.tax);
  const pct = (n: number) => `${(Math.max(0, n) / all) * 100}%`;
  return (
    <div className="col" style={{ gap: 18 }}>
      <div className="flow-figures">
        <Figure label="Výnosy" value={p.revenue} />
        <Figure label="Náklady" value={-costs} mark="cost" />
        <Figure label={`Daň z příjmů ${p.rate} %`} value={-p.tax} mark="tax" />
        <Figure label={p.afterTax < 0 ? "Ztráta" : "Čistý zisk"} value={p.afterTax} mark="kept" strong />
      </div>
      <div className="flow" role="img" aria-label={`Z výnosů ${kc(p.revenue)} jde ${kc(costs)} na náklady a ${kc(p.tax)} na daň, zbývá ${kc(p.afterTax)}.`}>
        <i className="cost" style={{ width: pct(costs) }} /><i className="tax" style={{ width: pct(p.tax) }} /><i className="kept" style={{ width: pct(kept) }} />
      </div>
      {paysDividends(db.company) && p.payout > 0 && (
        <div className="muted">Kdyby si společníci vyplatili celý čistý zisk, dostanou <b className="ink num">{kc(p.payout)}</b> po {DIVIDEND_TAX}% srážkové dani ({kc(p.dividendTax)}).</div>
      )}
    </div>
  );
}

function Figure({ label, value, mark, strong }: { label: string; value: number; mark?: string; strong?: boolean }) {
  return (
    <div>
      <div className="stat-label">{mark && <i className={`key ${mark}`} />}{label}</div>
      <div className="stat-value" style={strong ? undefined : { fontWeight: 560 }}><Money value={value} whole /></div>
    </div>
  );
}
