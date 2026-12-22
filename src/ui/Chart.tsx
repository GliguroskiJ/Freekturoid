import { useState } from "react";
import { money, MONTHS, MONTHS_FULL, num } from "../lib/format";

/** Horní mez osy a krok mřížky zaokrouhlené na hezká čísla. */
export function scale(max: number, steps = 4): { top: number; step: number } {
  if (max <= 0) return { top: 1, step: 1 };
  const raw = max / steps, p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 1.5, 2, 2.5, 3, 4, 5, 10].map((k) => k * p).find((s) => s >= raw)!;
  return { top: Math.ceil(max / step) * step, step };
}

const short = (n: number) => (n >= 1e6 ? `${num(n / 1e6)} mil.` : n >= 1000 ? `${num(n / 1000)} tis.` : num(n));

export const Legend = ({ income, expense }: { income: string; expense: string }) => (
  <div className="legend small muted"><i className="key inc" />{income}<i className="key exp" />{expense}</div>
);

/** Sloupce po měsících. Přesná čísla ukáže bublina nad sloupcem a tabulka ve Statistikách. */
export function MonthChart({ income, expense, year, height = 190 }: { income: number[]; expense?: number[]; year: number; height?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const { top, step } = scale(Math.max(0, ...income, ...(expense || [])));
  const lines = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const now = new Date();
  const cur = now.getFullYear() === year ? now.getMonth() : -1;
  const kc = (n: number) => money(n, "CZK", { whole: true });
  const h = (n: number) => `${(Math.max(0, n) / top) * 100}%`;
  return (
    <div className="chart" style={{ height }} onMouseLeave={() => setHover(null)}>
      <div className="chart-grid" aria-hidden>
        {top > 1 && lines.map((l) => <div key={l} className="num" style={{ bottom: h(l) }}><span>{short(l)}</span></div>)}
      </div>
      <div className={`chart-cols ${hover !== null ? "hovering" : ""}`}>
        {income.map((v, i) => (
          <div className={`chart-col ${hover === i ? "on" : ""}`} key={i} onMouseEnter={() => setHover(i)}>
            <div className="chart-bars" style={{ "--i": i } as React.CSSProperties}>
              <i className={`chart-bar ${i === cur && !expense ? "cur" : ""}`} style={{ height: h(v) }} />
              {expense && <i className="chart-bar exp" style={{ height: h(expense[i]!) }} />}
            </div>
            <div className="chart-x">{MONTHS[i]}</div>
            {hover === i && (
              <div className={`chart-tip num ${i > 8 ? "end" : i < 3 ? "start" : ""}`} style={{ bottom: `calc(24px + (100% - 24px) * ${Math.max(v, expense?.[i] ?? 0, 0) / top} + 8px)` }}>
                <b className="cap">{MONTHS_FULL[i]}</b>
                <span>{expense && <i className="key inc" />}{kc(v)}</span>
                {expense && <span><i className="key exp" />{kc(expense[i]!)}</span>}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
