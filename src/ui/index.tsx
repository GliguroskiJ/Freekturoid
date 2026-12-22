import { createContext, useCallback, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { hue, initials, money, parseNum } from "../lib/format";
import { STATUS_LABEL, type ViewStatus } from "../lib/calc";
import { getDb, update } from "../lib/store";
import type { Db } from "../lib/types";
import { useLeave, useThumb, useTween } from "./motion";

// ---------- ikony ----------
const P: Record<string, string> = {
  home: "M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
  invoice: "M6 3h9l4 4v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM14 3v5h5M8.5 12.5h7M8.5 16h4.5",
  users: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c.6-3.4 3.2-5.5 6.5-5.5s5.9 2.1 6.5 5.5M16 4.3a3.5 3.5 0 0 1 0 6.4M18.5 14.8c1.7.8 2.8 2.5 3 5.2",
  receipt: "M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2zM8.5 8.5h7M8.5 12.5h7",
  repeat: "M4 11V9a3 3 0 0 1 3-3h11M15 3l3 3-3 3M20 13v2a3 3 0 0 1-3 3H6M9 21l-3-3 3-3",
  chart: "M4 20V10M10 20V4M16 20v-7M21 20H3",
  shield: "M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6z",
  bank: "M3 9.5 12 4l9 5.5M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18",
  folder: "M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
  settings: "M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4zM19.4 13.5l1.6 1.2-1.8 3.2-1.9-.7a7 7 0 0 1-1.7 1l-.3 2h-3.6l-.3-2a7 7 0 0 1-1.7-1l-1.9.7L4 14.7l1.6-1.2a7 7 0 0 1 0-2L4 10.3l1.8-3.2 1.9.7a7 7 0 0 1 1.7-1l.3-2h3.6l.3 2a7 7 0 0 1 1.7 1l1.9-.7 1.8 3.2-1.6 1.2a7 7 0 0 1 0 2z",
  plus: "M12 5v14M5 12h14",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4",
  check: "M5 12.5l4.5 4.5L19 7.5",
  x: "M6 6l12 12M18 6 6 18",
  more: "M5 12h.010M12 12h.010M19 12h.010",
  mail: "M3 6.5A1.5 1.5 0 0 1 4.5 5h15A1.5 1.5 0 0 1 21 6.5v11a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5zM3.5 7l8.5 6 8.5-6",
  download: "M12 4v11M7.5 11l4.5 4.5 4.5-4.5M4 20h16",
  copy: "M9 9h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V10a1 1 0 0 1 1-1zM5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1",
  trash: "M4 7h16M9.5 7V4.5h5V7M6.5 7l.8 12.5a1 1 0 0 0 1 .9h7.4a1 1 0 0 0 1-.9L17.5 7",
  edit: "M4 20h4L19.5 8.5l-4-4L4 16zM13.5 6.5l4 4",
  back: "M15 5l-7 7 7 7",
  alert: "M12 4 2.5 20h19zM12 10v4.5M12 17.5h.010",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7.5V12l3 2",
  refresh: "M20 5v5h-5M4 19v-5h5M19.5 10A8 8 0 0 0 5.2 8M4.5 14a8 8 0 0 0 14.3 2",
  eye: "M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  tag: "M3 12V4h8l10 10-8 8zM7.5 8.5h.010",
  box: "M3.5 7.5 12 3l8.5 4.5v9L12 21l-8.5-4.5zM3.5 7.5 12 12l8.5-4.5M12 12v9",
  bolt: "M13 3 5 13.5h6L10 21l8-10.5h-6z",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  sparkle: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.7 2.3L22 19l-2.3.7L19 22l-.7-2.3L16 19l2.3-.7z",
  undo: "M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11",
  file: "M6 3h8l5 5v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM14 3v5h5",
  send: "M21 3 10 14M21 3l-7 18-4-7-7-4z",
  building: "M4 21V5a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v16M14 10h5a1 1 0 0 1 1 1v10M2.5 21h19M7.5 8h3M7.5 12h3M7.5 16h3M17 14v0M17 17.5v0",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5c.8-3.8 3.7-6 7.5-6s6.7 2.2 7.5 6",
  calendar: "M4 6.5A1.5 1.5 0 0 1 5.5 5h13A1.5 1.5 0 0 1 20 6.5v12a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5zM4 10h16M8 3v4M16 3v4",
  chevrons: "M8 9.5 12 5.5l4 4M8 14.5l4 4 4-4",
  info: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5.5M12 7.5h.010",
};

export function Icon({ name, size = 16, style }: { name: keyof typeof P | string; size?: number; style?: CSSProperties }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" style={style} aria-hidden>
      <path d={P[name] || P.file} />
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

export function Select<T extends string | number>({ value, onChange, options, className = "", style, "aria-label": label }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; className?: string; style?: CSSProperties; "aria-label"?: string }) {
  return (
    <select
      aria-label={label}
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
  const ref = useThumb<HTMLDivElement>(`${value}|${options.map((o) => `${o.label}${o.count ?? ""}`).join()}`);
  return (
    <div className="seg" ref={ref} role="group">
      <i className="thumb" aria-hidden />
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} data-on={o.value === value} className={o.value === value ? "on" : ""} onClick={() => onChange(o.value)}>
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
    <div className={`avatar ${lg ? "lg" : ""}`} style={{ "--h": h } as CSSProperties}>
      {initials(name) || "?"}
    </div>
  );
}

/** Částka v kartě. Při změně roku nebo filtru dojede na novou hodnotu. */
export function Money({ value, currency = "CZK", whole }: { value: number; currency?: string; whole?: boolean }) {
  const shown = useTween(value);
  return <span className="num">{money(shown, currency, { whole })}</span>;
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
  const ref = useLeave<HTMLDivElement>();
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    if (!box.current?.contains(before)) box.current?.focus();
    const h = (e: KeyboardEvent) => {
      if (e.key === "Escape") close.current();
      if (e.key !== "Tab" || !box.current) return;
      // tabulátor zůstává v okně
      const f = [...box.current.querySelectorAll<HTMLElement>("button, input, select, textarea, summary")].filter((x) => !x.hasAttribute("disabled") && x.offsetParent);
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === box.current)) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    };
    window.addEventListener("keydown", h);
    return () => {
      window.removeEventListener("keydown", h);
      before?.focus?.();
    };
  }, []);
  return (
    <div className="overlay" ref={ref} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? "wide" : ""}`} ref={box} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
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
  /** Právě vybraná položka (zobrazí se s fajfkou). */
  current?: boolean;
}
export function Menu({ items, children, left }: { items: MenuItem[]; children?: ReactNode; left?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("mousedown", h);
    window.addEventListener("keydown", k);
    return () => { window.removeEventListener("mousedown", h); window.removeEventListener("keydown", k); };
  }, [open]);
  return (
    <div className="menu-wrap" ref={ref} onClick={(e) => e.stopPropagation()}>
      {children ? <span onClick={() => setOpen(!open)}>{children}</span> : <Button variant="ghost" iconOnly sm icon="more" onClick={() => setOpen(!open)} aria-label="Další akce" />}
      {open && <MenuList items={items} left={left} close={() => setOpen(false)} />}
    </div>
  );
}

function MenuList({ items, left, close }: { items: MenuItem[]; left?: boolean; close: () => void }) {
  const ref = useLeave<HTMLDivElement>(110);
  return (
    <div className={`menu ${left ? "left" : ""}`} ref={ref} role="menu">
      {items.filter((i) => !i.hidden).map((i, k) => (
        <div key={k}>
          {i.divider && <hr />}
          <button role="menuitem" className={i.danger ? "danger" : ""} onClick={() => { close(); i.onClick(); }}>
            {i.icon && <Icon name={i.icon} size={15} />}
            <span className="grow ellipsis">{i.label}</span>
            {i.current && <Icon name="check" size={14} style={{ color: "var(--accent)" }} />}
          </button>
        </div>
      ))}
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
interface ToastAction { label: string; run: () => void }
interface Toast { id: number; text: string; kind: "ok" | "error"; action?: ToastAction }
const ToastCtx = createContext<(text: string, kind?: "ok" | "error", action?: ToastAction) => void>(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastHost({ children }: { children: ReactNode }) {
  const [list, setList] = useState<Toast[]>([]);
  const drop = useCallback((id: number) => setList((l) => l.filter((t) => t.id !== id)), []);
  const push = useCallback((text: string, kind: "ok" | "error" = "ok", action?: ToastAction) => {
    const id = Date.now() + Math.random();
    setList((l) => [...l.slice(-3), { id, text, kind, action }]);
    setTimeout(() => drop(id), kind === "error" || action ? 7000 : 3200);
  }, [drop]);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status">
        {list.map((t) => <ToastItem key={t.id} t={t} close={() => drop(t.id)} />)}
      </div>
    </ToastCtx.Provider>
  );
}
function ToastItem({ t, close }: { t: Toast; close: () => void }) {
  const ref = useLeave<HTMLDivElement>(180);
  return (
    <div className={`toast ${t.kind}`} ref={ref}>
      <Icon name={t.kind === "ok" ? "check" : "alert"} />
      <span className="grow">{t.text}</span>
      {t.action && <button onClick={() => { t.action!.run(); close(); }}>{t.action.label}</button>}
    </div>
  );
}

type Lists = "expenses" | "items" | "recurring" | "movements";
/** Smaže záznam hned a na pár vteřin nabídne vrácení zpět. */
export function useRemove() {
  const toast = useToast();
  return <K extends Lists>(list: K, id: string, text: string) => {
    const rows = getDb()[list] as { id: string }[];
    const at = rows.findIndex((x) => x.id === id);
    if (at < 0) return;
    const row = rows[at]!;
    const owner = getDb().company.ico + getDb().company.name;
    update((d: Db) => { (d[list] as { id: string }[]).splice(at, 1); });
    toast(text, "ok", { label: "Vrátit", run: () => {
      // mezitím mohl uživatel přepnout na jinou firmu
      if (getDb().company.ico + getDb().company.name !== owner) return;
      update((d: Db) => { const l = d[list] as { id: string }[]; if (!l.some((x) => x.id === id)) l.splice(Math.min(at, l.length), 0, row); });
    } });
  };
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
  | { page: "add-subject" }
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
