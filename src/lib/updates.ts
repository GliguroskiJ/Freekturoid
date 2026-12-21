// Aktualizace z GitHub Releases: kdy se hledají, co se nabídne a jak se instalují.
// Hledá se po spuštění, po probuzení počítače, každý den ve 12:00 a na vyžádání.
// Bez souhlasu se nic nestahuje.
import { useSyncExternalStore } from "react";
import { backend, isTauri } from "./backend";
import { flush, getState, saveLocal } from "./store";

export interface UpdateInfo {
  version: string;
  currentVersion: string;
  releases: { version: string; body: string }[];
  size: number;
  blocker: "noasset" | "translocated" | "readonly" | null;
  pageUrl: string;
}

export interface UpdateState {
  info: UpdateInfo | null;
  dialog: null | "available" | "uptodate" | "error";
  phase: "idle" | "checking" | "downloading";
  progress: number;
  error: string;
  checkedAt: number;
}

/** Řádky změn z poznámek k verzi: odrážky, u dvojjazyčných poznámek jen česká část (### cs). */
export function notesLines(body: string): string[] {
  const out: string[] = [];
  let section = "";
  for (const raw of (body || "").split(/\r?\n/)) {
    const line = raw.trim();
    const h = line.match(/^#{1,6}\s*(.+)$/);
    if (h) { section = h[1]!.trim().toLowerCase(); continue; }
    if (section === "en") continue;
    const b = line.match(/^[-*•]\s+(.+)$/);
    if (b) out.push(b[1]!.replace(/\*\*(.+?)\*\*/g, "$1").replace(/`(.+?)`/g, "$1"));
  }
  return out;
}

/** Změny po verzích; verze bez odrážek se vynechají. */
export const changeList = (info: UpdateInfo) =>
  info.releases.map((r) => ({ version: r.version, lines: notesLines(r.body) })).filter((r) => r.lines.length);

/** Kolik ms zbývá do nejbližšího `hour`:00 místního času. */
export function msUntilHour(now: Date, hour: number): number {
  const next = new Date(now);
  next.setHours(hour, 0, 0, 0);
  if (next.getTime() <= now.getTime()) next.setDate(next.getDate() + 1);
  return next.getTime() - now.getTime();
}

export type CheckReason = "start" | "resume" | "daily" | "manual";

/** Má se po automatické kontrole ukázat okno s nabídkou? */
export function shouldPrompt(reason: CheckReason, version: string, skipped: string, last: { version: string | null; at: number }, now: number): boolean {
  if (reason === "manual") return true;
  if (version === skipped) return false;
  if (reason === "resume" && last.version === version && now - last.at < 4 * 3600e3) return false;
  return true;
}

const DAILY_HOUR = 12;

let state: UpdateState = { info: null, dialog: null, phase: "idle", progress: 0, error: "", checkedAt: 0 };
const listeners = new Set<() => void>();
const set = (patch: Partial<UpdateState>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};
export const useUpdates = () =>
  useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => state);

let lastPrompt: { version: string | null; at: number } = { version: null, at: 0 };

export async function checkUpdates(reason: CheckReason): Promise<void> {
  if (!isTauri || state.phase !== "idle") return;
  const local = getState().local;
  const manual = reason === "manual";
  if (!manual) {
    if (!local.autoUpdateCheck || state.dialog) return;
    if (reason === "resume" && Date.now() - state.checkedAt < 3600e3) return;
  }
  set({ phase: "checking" });
  try {
    const info = (await backend.updateCheck(local.githubToken)) as UpdateInfo | null;
    set({ phase: "idle", info, checkedAt: Date.now(), error: "" });
    if (!info) {
      if (manual) set({ dialog: "uptodate" });
      return;
    }
    if (shouldPrompt(reason, info.version, local.skipUpdateVersion, lastPrompt, Date.now())) openUpdateDialog();
  } catch (err) {
    set({ phase: "idle", checkedAt: Date.now() });
    if (manual) set({ dialog: "error", error: String(err) });
  }
}

export function openUpdateDialog() {
  if (!state.info) return;
  lastPrompt = { version: state.info.version, at: Date.now() };
  set({ dialog: "available", error: "" });
}

export function closeUpdateDialog() {
  if (state.phase === "downloading") return;
  set({ dialog: null });
}

export async function skipUpdate() {
  if (state.info) await saveLocal({ skipUpdateVersion: state.info.version });
  set({ dialog: null });
}

export async function installUpdate() {
  if (state.phase !== "idle" || !state.info) return;
  set({ phase: "downloading", progress: 0, error: "" });
  const stop = await backend.onUpdateProgress((p) => set({ progress: p }));
  try {
    await flush();
    await backend.updateInstall(getState().local.githubToken);
    // appka se teď sama ukončí a po instalaci znovu otevře
  } catch (err) {
    set({ phase: "idle", dialog: "error", error: String(err) });
  } finally {
    stop();
  }
}

let started = false;
export function startUpdateSchedule() {
  if (started || !isTauri) return;
  started = true;
  setTimeout(() => checkUpdates("start"), 4000);

  let daily: ReturnType<typeof setTimeout>;
  const scheduleDaily = () => {
    clearTimeout(daily);
    daily = setTimeout(() => { checkUpdates("daily"); scheduleDaily(); }, msUntilHour(new Date(), DAILY_HOUR) + 1000);
  };
  scheduleDaily();

  // probuzení z uspání: časovač se zastaví spolu s počítačem, takže velká mezera mezi tiky znamená, že spal
  let tick = Date.now();
  setInterval(() => {
    const now = Date.now();
    if (now - tick > 3 * 60e3) {
      scheduleDaily();
      setTimeout(() => checkUpdates("resume"), 20e3);
    }
    tick = now;
  }, 30e3);
}
