import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import qrcode from "qrcode-generator";
import type { Invoice } from "../lib/types";
import { useDb } from "../lib/store";
import { invoiceView, type KV, type PartyView } from "../lib/pdf";

function Qr({ text }: { text: string }) {
  const svg = useMemo(() => {
    try {
      const q = qrcode(0, "M");
      q.addData(text);
      q.make();
      const n = q.getModuleCount();
      let d = "";
      for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
      return { n, d };
    } catch {
      return null;
    }
  }, [text]);
  if (!svg) return null;
  return <svg viewBox={`0 0 ${svg.n} ${svg.n}`} width={122} height={122} shapeRendering="crispEdges"><path d={svg.d} fill="#000" /></svg>;
}

const Rows = ({ rows }: { rows: KV[] }) =>
  rows.length ? <div className="p-kv">{rows.map(([k, v]) => <div key={k}><span>{k}</span><b>{v}</b></div>)}</div> : null;

const Party = ({ p }: { p: PartyView }) => (
  <div className="p-party">
    <i className="p-dash" />
    <div className="p-label">{p.title}</div>
    <div className="p-name">{p.name || "—"}</div>
    <div className="p-muted">{p.address.map((a) => <div key={a}>{a}</div>)}</div>
    <Rows rows={p.ids} />
    {p.flag && <div style={{ marginTop: p.ids.length ? 2 : 16 }}>{p.flag}</div>}
    <Rows rows={p.rows} />
  </div>
);

/** Náhled dokladu v HTML. Kreslí se ze stejného modelu jako PDF, takže si odpovídají. */
export function Paper({ inv, stamp }: { inv: Invoice; stamp?: ReactNode }) {
  const db = useDb();
  const v = invoiceView(db, inv);
  return (
    <div className="paper" style={{ "--doc": v.color } as CSSProperties}>
      <div className="p-top">
        <div className="p-logo">{v.logo && <img src={v.logo} alt="" />}</div>
        <div className="p-title"><b>{v.title}</b> <span>{v.number}</span></div>
      </div>
      <div className="p-cols"><Party p={v.supplier} /><Party p={v.customer} /></div>
      {v.note && <div className="p-note">{v.note}</div>}
      <table className={`p-items ${v.simple ? "simple" : ""}`} style={{ marginTop: v.note ? 21 : 45 }}>
        <thead><tr>{v.head.map((h, i) => <th key={i}>{v.simple && i === 0 ? "" : h}</th>)}</tr></thead>
        <tbody>
          {v.rows.length
            ? v.rows.map((r, ri) => <tr key={ri}>{r.map((c, i) => <td key={i} className={i > 0 && i < r.length - 1 ? "p-muted" : ""}>{c}</td>)}</tr>)
            : <tr><td className="p-muted" colSpan={v.head.length}>—</td></tr>}
        </tbody>
      </table>
      <div className="p-bottom">
        <div className="p-qr">{v.qr ? <><Qr text={v.qr} /><span>{v.qrLabel}</span></> : <span className="p-muted">{v.paidNote}</span>}{stamp}</div>
        <div className="p-sum">
          {v.sums.map(([k, val]) => <div key={k} className="p-sumrow"><span>{k}</span><span>{val}</span></div>)}
          <div className="p-total"><span>{v.totalLabel}</span><b>{v.total}</b></div>
        </div>
      </div>
      {v.footerNote && <div style={{ marginTop: 34, whiteSpace: "pre-wrap" }}>{v.footerNote}</div>}
      <div className="p-foot"><div>{v.legal}</div><div>{v.contact}</div></div>
    </div>
  );
}

/** Papír zmenšený na šířku místa, které má k dispozici. */
export function PaperFit({ inv, max = 1, stamp }: { inv: Invoice; max?: number; stamp?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => setScale(Math.min(max, el.clientWidth / 794));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [max]);
  return (
    <div ref={ref} className="paper-fit" style={{ height: scale ? 1123 * scale : undefined }}>
      {scale > 0 && <div style={{ width: 794, transform: `scale(${scale})`, transformOrigin: "top left" }}><Paper inv={inv} stamp={stamp} /></div>}
    </div>
  );
}
