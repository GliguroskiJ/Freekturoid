import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

export const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Posuvný podklad vybrané položky. Prvek s data-on="true" změří a polohu předá do CSS
 * (--x, --y, --w, --h). Přechod se zapne až po prvním umístění, aby podklad nepřiletěl z rohu.
 */
export function useThumb<T extends HTMLElement>(dep: unknown): RefObject<T> {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    const place = () => {
      const on = box.querySelector<HTMLElement>('[data-on="true"]');
      box.classList.toggle("has-thumb", !!on);
      if (!on) return;
      box.style.setProperty("--x", `${on.offsetLeft}px`);
      box.style.setProperty("--y", `${on.offsetTop}px`);
      box.style.setProperty("--w", `${on.offsetWidth}px`);
      box.style.setProperty("--h", `${on.offsetHeight}px`);
    };
    place();
    const id = requestAnimationFrame(() => box.classList.add("thumb-live"));
    const ro = new ResizeObserver(place);
    ro.observe(box);
    return () => {
      cancelAnimationFrame(id);
      ro.disconnect();
    };
  }, [dep]);
  return ref;
}

/**
 * Odchod prvku. React ho odstraní hned, my ho na chvíli vrátíme na stejné místo a necháme doběhnout
 * animaci .leaving. Volající tak nemusí se zavřením čekat.
 */
export function useLeave<T extends HTMLElement>(ms = 150): RefObject<T> {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const node = ref.current;
    return () => {
      if (!node || calm()) return;
      const r = node.getBoundingClientRect();
      queueMicrotask(() => {
        if (node.isConnected || !r.width) return;
        Object.assign(node.style, { position: "fixed", left: `${r.left}px`, top: `${r.top}px`, right: "auto", bottom: "auto", width: `${r.width}px`, height: `${r.height}px`, margin: "0" });
        node.classList.add("leaving");
        node.setAttribute("inert", "");
        node.setAttribute("aria-hidden", "true");
        document.body.append(node);
        setTimeout(() => node.remove(), ms);
      });
    };
  }, [ms]);
  return ref;
}

/** Číslo, které při změně plynule dojede na novou hodnotu. První zobrazení je hned přesné. */
export function useTween(value: number, ms = 420): number {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const a = from.current;
    if (a === value) return;
    if (calm()) { from.current = value; setShown(value); return; }
    let id = 0;
    const t0 = performance.now();
    const step = (t: number) => {
      const p = Math.min(1, Math.max(0, (t - t0) / ms));
      const v = p === 1 ? value : a + (value - a) * (1 - (1 - p) ** 3);
      from.current = v;
      setShown(v);
      if (p < 1) id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [value, ms]);
  return shown;
}

/** Změna motivu se prolne, pokud to systém umí. */
export function fadeTheme(apply: () => void) {
  const d = document as Document & { startViewTransition?: (cb: () => void) => unknown };
  if (d.startViewTransition && !calm()) d.startViewTransition(apply); else apply();
}
