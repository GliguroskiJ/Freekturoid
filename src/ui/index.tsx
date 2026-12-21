import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { hue, initials, money, parseNum } from "../lib/format";
import { STATUS_LABEL, type ViewStatus } from "../lib/calc";

// ---------- ikony ----------
const P: Record<string, string> = {
  home: "M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
  invoice: "M6 3h9l4 4v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM14 3v5h5M8.5 12.5h7M8.5 16h4.5",
  users: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c.6-3.4 3.2-5.5 6.5-5.5s5.900 2.100 6.500 5.500M16 4.300a3.500 3.500 0 0 1 0 6.400M18.500 14.800c1.700.800 2.800 2.500 3 5.200",
  receipt: "M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2zM8.500 8.500h7M8.500 12.500h7",
  repeat: "M4 11V9a3 3 0 0 1 3-3h11M15 3l3 3-3 3M20 13v2a3 3 0 0 1-3 3H6M9 21l-3-3 3-3",
  chart: "M4 20V10M10 20V4M16 20v-7M21 20H3",
  shield: "M12 3l8 3v6c0 4.500-3.200 8-8 9-4.800-1-8-4.500-8-9V6z",
  bank: "M3 9.500 12 4l9 5.500M5 10v8M9.500 10v8M14.500 10v8M19 10v8M3 20h18",
  folder: "M3 7a2 2 0 0 1 2-2h4l2 2.500h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
  settings: "M12 15.200a3.200 3.200 0 1 0 0-6.400 3.200 3.200 0 0 0 0 6.400zM19.400 13.500l1.600 1.200-1.800 3.200-1.900-.700a7 7 0 0 1-1.700 1l-.300 2h-3.600l-.300-2a7 7 0 0 1-1.700-1l-1.900.700L4 14.700l1.600-1.200a7 7 0 0 1 0-2L4 10.300l1.800-3.200 1.900.700a7 7 0 0 1 1.700-1l.300-2h3.600l.300 2a7 7 0 0 1 1.700 1l1.900-.700 1.800 3.200-1.600 1.200a7 7 0 0 1 0 2z",
  plus: "M12 5v14M5 12h14",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4",
  check: "M5 12.500l4.500 4.500L19 7.500",
  x: "M6 6l12 12M18 6 6 18",
  more: "M5 12h.010M12 12h.010M19 12h.010",
  mail: "M3 6.500A1.500 1.500 0 0 1 4.500 5h15A1.500 1.500 0 0 1 21 6.500v11a1.500 1.500 0 0 1-1.500 1.500h-15A1.500 1.500 0 0 1 3 17.500zM3.500 7l8.500 6 8.500-6",
  download: "M12 4v11M7.500 11l4.500 4.500 4.500-4.500M4 20h16",
  copy: "M9 9h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V10a1 1 0 0 1 1-1zM5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1",
  trash: "M4 7h16M9.500 7V4.500h5V7M6.500 7l.800 12.500a1 1 0 0 0 1 .900h7.400a1 1 0 0 0 1-.900L17.500 7",
  edit: "M4 20h4L19.500 8.500l-4-4L4 16zM13.500 6.500l4 4",
  back: "M15 5l-7 7 7 7",
  alert: "M12 4 2.500 20h19zM12 10v4.500M12 17.500h.010",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7.500V12l3 2",
  refresh: "M20 5v5h-5M4 19v-5h5M19.500 10A8 8 0 0 0 5.200 8M4.500 14a8 8 0 0 0 14.300 2",
  eye: "M2 12s3.600-6.500 10-6.500S22 12 22 12s-3.600 6.500-10 6.500S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  tag: "M3 12V4h8l10 10-8 8zM7.500 8.500h.010",
  box: "M3.500 7.500 12 3l8.500 4.500v9L12 21l-8.500-4.500zM3.500 7.500 12 12l8.500-4.500M12 12v9",
  bolt: "M13 3 5 13.500h6L10 21l8-10.500h-6z",
  link: "M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700l1-1",
  sparkle: "M12 3l1.800 5.200L19 10l-5.200 1.800L12 17l-1.800-5.200L5 10l5.200-1.800zM19 16l.700 2.300L22 19l-2.300.700L19 22l-.700-2.300L16 19l2.300-.700z",
  undo: "M9 7 4 12l5 5M4 12h10a6 6 0 0 1 0 12h-1",
  file: "M6 3h8l5 5v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM14 3v5h5",
  send: "M21 3 10 14M21 3l-7 18-4-7-7-4z",
  info: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5.500M12 7.500h.010",
};

export function Icon({ name, size = 16, style }: { name: keyof typeof P | string; size?: number; style?: CSSProperties }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" style={style} aria-hidden>
      <path d={(P[name] || P.file)!.replace(/(\.\d)00/g, "$1")} />
    </svg>
  );
}

// ---------- základní prvky ----------
type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "accent" | "ghost" | "danger"; sm?: boolean; icon?: string; iconOnly?: boolean; loading?: boolean };
export function Button({ variant, sm, icon, iconOnly, loading, children, className = "", ...rest }: BtnProps) {
  return (
    <button {...rest} className={`btn ${variant || ""} ${sm ? "sm" : ""} ${iconOnly ? "icon" : ""} ${loading ? "loading" : ""} ${className}`}>
      {loading ? <span className="spinner" /> : icon && <Icon name={icon} size={sm ? 14 : 16} />}
      {children}
    </button>
  );
}

export function Field({ label, hint, children, style, className = "" }: { label?: string; hint?: ReactNode; children: ReactNode; style?: CSSProperties; className?: string }) {
  return (
    <div className={`field ${className}`} style={style}>
      {label && <label>{label}</label>}
      {children}
      {hint && <div className="hint">{hint}</div>}
    </div>
  );
}

type InputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange"> & { onChange?: (v: string) => void; bare?: boolean };
export function Input({ onChange, bare, className = "", ...rest }: InputProps) {
  return <input {...rest} className={`input ${bare ? "bare" : ""} ${className}`} onChange={(e) => onChange?.(e.target.value)} spellCheck={false} autoComplete="off" />;
}

/** Číselné pole, které při psaní nepřepisuje rozpracovaný text. */
export function NumInput({ value, onChange, bare, className = "", style, placeholder }: { value: number; onChange: (n: number) => void; bare?: boolean; className?: string; style?: CSSProperties; placeholder?: string }) {
  const [text, setText] = useState<string | null>(null);
  const shown = text ?? (value === 0 && placeholder ? "" : String(value).replace(".", ","));
  return (
    <input
      className={`input num right ${bare ? "bare" : ""} ${className}`}
      style={style}
      inputMode="decimal"
      placeholder={placeholder}
      value={shown}
      onFocus={(e) => e.target.select()}
      onChange={(e) => {
        setText(e.target.value);
        onChange(parseNum(e.target.value));
      }}
      onBlur={() => setText(null)}
    />
  );
}

export function Select<T extends string | number>({ value, onChange, options, className = "", style }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; className?: string; style?: CSSProperties }) {
  return (
    <select
      className={`select ${className}`}
      style={style}
      value={String(value)}
      onChange={(e) => {
        const o = options.find((x) => String(x.value) === e.target.value);
        if (o) onChange(o.value);
      }}
    >
      {options.map((o) => (
        <option key={String(o.value)} value={String(o.value)}>{o.label}</option>
      ))}
    </select>
  );
}

export function Textarea({ value, onChange, rows = 3, placeholder }: { value: string; onChange: (v: string) => void; rows?: number; placeholder?: string }) {
  return <textarea className="textarea" rows={rows} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />;
}

export function Switch({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return <button type="button" role="switch" aria-checked={on} className={`switch ${on ? "on" : ""}`} onClick={() => onChange(!on)} />;
}

export function Setting({ title, desc, children }: { title: string; desc?: ReactNode; children: ReactNode }) {
  return (
    <div className="setting">
      <div>
        <b>{title}</b>
        {desc && <span>{desc}</span>}
      </div>
      <div className="row" style={{ flex: "none" }}>{children}</div>
    </div>
  );
}

export function Seg<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: string; count?: number }[] }) {
  return (
    <div className="seg">
      {options.map((o) => (
        <button key={o.value} className={o.value === value ? "on" : ""} onClick={() => onChange(o.value)}>
          {o.label}
          {o.count !== undefined && o.count > 0 && <span className="cnt">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function StatusBadge({ status }: { status: ViewStatus }) {
  return (
    <span className={`badge ${status}`}>
      <i className="dot" />
      {STATUS_LABEL[status]}
    </span>
  );
}

export function Avatar({ name, lg }: { name: string; lg?: boolean }) {
  const h = hue(name || "?");
  return (
    <div className={`avatar ${lg ? "lg" : ""}`} style={{ background: `linear-gradient(135deg, hsl(${h} 62% 56%), hsl(${(h + 40) % 360} 62% 44%))` }}>
      {initials(name) || "?"}
    </div>
  );
}

export function Money({ value, currency = "CZK", whole }: { value: number; currency?: string; whole?: boolean }) {
  return <span className="num">{money(value, currency, { whole })}</span>;
}

export function Empty({ icon, title, text, children }: { icon: string; title: string; text?: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-icon"><Icon name={icon} size={24} /></div>
      <b>{title}</b>
      {text && <div style={{ maxWidth: 380 }}>{text}</div>}
      {children && <div style={{ marginTop: 8 }} className="row">{children}</div>}
    </div>
  );
}

export function Modal({ title, onClose, children, footer, wide }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? "wide" : ""}`}>
        <div className="modal-head">
          <h2>{title}</h2>
          <Button variant="ghost" iconOnly sm icon="x" onClick={onClose} aria-label="Zavřít" />
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export interface MenuItem {
  label: string;
  icon?: string;
  danger?: boolean;
  onClick: () => void;
  divider?: boolean;
  hidden?: boolean;
}
export function Menu({ items, children }: { items: MenuItem[]; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("mousedown", h);
    return () => window.removeEventListener("mousedown", h);
  }, [open]);
  return (
    <div className="menu-wrap" ref={ref} onClick={(e) => e.stopPropagation()}>
      {children ? <span onClick={() => setOpen(!open)}>{children}</span> : <Button variant="ghost" iconOnly sm icon="more" onClick={() => setOpen(!open)} aria-label="Další akce" />}
      {open && (
        <div className="menu">
          {items.filter((i) => !i.hidden).map((i, k) => (
            <div key={k}>
              {i.divider && <hr />}
              <button className={i.danger ? "danger" : ""} onClick={() => { setOpen(false); i.onClick(); }}>
                {i.icon && <Icon name={i.icon} size={15} />}
                {i.label}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function Bar({ ratio, pending = 0, level = "ok", thick }: { ratio: number; pending?: number; level?: string; thick?: boolean }) {
  const a = Math.min(1, Math.max(0, ratio));
  const b = Math.min(1, Math.max(0, ratio + pending));
  return (
    <div className={`bar ${level} ${thick ? "thick" : ""}`}>
      {pending > 0 && <i className="pending" style={{ width: `${b * 100}%` }} />}
      <i className="fill" style={{ width: `${a * 100}%` }} />
    </div>
  );
}

// ---------- oznámení v appce ----------
interface Toast { id: number; text: string; kind: "ok" | "error" }
const ToastCtx = createContext<(text: string, kind?: "ok" | "error") => void>(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastHost({ children }: { children: ReactNode }) {
  const [list, setList] = useState<Toast[]>([]);
  const push = (text: string, kind: "ok" | "error" = "ok") => {
    const id = Date.now() + Math.random();
    setList((l) => [...l, { id, text, kind }]);
    setTimeout(() => setList((l) => l.filter((t) => t.id !== id)), kind === "error" ? 7000 : 3200);
  };
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts">
        {list.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`}>
            <Icon name={t.kind === "ok" ? "check" : "alert"} />
            {t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/** Obalí asynchronní akci: ukáže chybu jako oznámení. */
export function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (key: string, fn: () => Promise<unknown>, okText?: string) => {
    setBusy(key);
    try {
      await fn();
      if (okText) toast(okText);
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setBusy(null);
    }
  };
  return { busy, run };
}

export function Confirm({ title, text, confirm, danger, onConfirm, onClose }: { title: string; text: string; confirm: string; danger?: boolean; onConfirm: () => void; onClose: () => void }) {
  return (
    <Modal title={title} onClose={onClose} footer={<><Button onClick={onClose}>Zrušit</Button><Button variant={danger ? "danger" : "primary"} onClick={() => { onConfirm(); onClose(); }}>{confirm}</Button></>}>
      <div className="muted">{text}</div>
    </Modal>
  );
}

// ---------- navigace ----------
export type Route =
  | { page: "dashboard" | "invoices" | "contacts" | "expenses" | "recurring" | "items" | "stats" | "taxes" | "bank" | "folder" | "settings" }
  | { page: "invoice"; id: string }
  | { page: "invoice-edit"; id: string | null; from?: { duplicate?: string; credit?: string; proforma?: string; contact?: string; type?: "invoice" | "proforma" } }
  | { page: "contact"; id: string };
export const NavCtx = createContext<(r: Route) => void>(() => {});
export const useNav = () => useContext(NavCtx);

export function Page({ title, actions, children, narrow, back }: { title: ReactNode; actions?: ReactNode; children: ReactNode; narrow?: boolean; back?: () => void }) {
  return (
    <>
      <div className="topbar" data-tauri-drag-region>
        {back && <Button variant="ghost" iconOnly icon="back" onClick={back} aria-label="Zpět" />}
        <h1 className="ellipsis" data-tauri-drag-region>{title}</h1>
        <div className="grow" data-tauri-drag-region style={{ alignSelf: "stretch" }} />
        {actions}
      </div>
      <div className="content">
        <div className={`page ${narrow ? "narrow" : ""}`}>{children}</div>
      </div>
    </>
  );
}
