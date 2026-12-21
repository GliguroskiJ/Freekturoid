import { money, MONTHS } from "../lib/format";

export function MonthChart({ income, expense, year, height = 190 }: { income: number[]; expense?: number[]; year: number; height?: number }) {
  const max = Math.max(1, ...income, ...(expense || []));
  const now = new Date();
  const cur = now.getFullYear() === year ? now.getMonth() : -1;
  return (
    <div className="chart" style={{ height }}>
      {income.map((v, i) => (
        <div className="chart-col" key={i}>
          <div className="chart-tip num">
            {money(v, "CZK", { whole: true })}
            {expense && expense[i]! > 0 ? ` · výdaje ${money(expense[i]!, "CZK", { whole: true })}` : ""}
          </div>
          <div className="chart-bars">
            <div className={`chart-bar ${i === cur ? "cur" : ""}`} style={{ height: `${(v / max) * 100}%`, opacity: v ? 1 : 0.18 }} />
            {expense && <div className="chart-bar exp" style={{ height: `${(expense[i]! / max) * 100}%`, opacity: expense[i] ? 1 : 0.18 }} />}
          </div>
          <div className="chart-x">{MONTHS[i]}</div>
        </div>
      ))}
    </div>
  );
}
