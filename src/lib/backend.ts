import { invoke } from "@tauri-apps/api/core";

export const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export interface Entry {
  path: string;
  name: string;
  isDir: boolean;
  size: number;
  modified: number;
}

// V prohlížeči (vývoj, testy) se soubory ukládají do localStorage.
const mem = {
  get: (p: string) => localStorage.getItem("fs:" + p),
  set: (p: string, v: string) => localStorage.setItem("fs:" + p, v),
};

export const sep = () => (navigator.userAgent.includes("Windows") ? "\\" : "/");
export function join(...parts: string[]): string {
  const s = sep();
  return parts
    .filter(Boolean)
    .map((p, i) => (i === 0 ? p.replace(/[\\/]+$/, "") : p.replace(/^[\\/]+|[\\/]+$/g, "")))
    .join(s);
}
export const basename = (p: string) => p.split(/[\\/]/).pop() || p;

export const backend = {
  async configDir(): Promise<string> {
    return isTauri ? invoke("config_dir") : "/config";
  },
  async readText(path: string): Promise<string | null> {
    return isTauri ? invoke("fs_read_text", { path }) : mem.get(path);
  },
  async writeText(path: string, content: string): Promise<void> {
    if (isTauri) return invoke("fs_write_text", { path, content });
    mem.set(path, content);
  },
  async writeB64(path: string, data: string): Promise<void> {
    if (isTauri) return invoke("fs_write_b64", { path, data });
    try {
      mem.set(path, data.length < 200000 ? data : "");
    } catch {
      /* plné úložiště prohlížeče */
    }
  },
  async readB64(path: string): Promise<string> {
    return isTauri ? invoke("fs_read_b64", { path }) : mem.get(path) || "";
  },
  async exists(path: string): Promise<boolean> {
    return isTauri ? invoke("fs_exists", { path }) : mem.get(path) !== null;
  },
  async mkdir(path: string): Promise<void> {
    if (isTauri) return invoke("fs_mkdir", { path });
  },
  async copy(from: string, to: string): Promise<void> {
    if (isTauri) return invoke("fs_copy", { from, to });
  },
  async rename(from: string, to: string): Promise<void> {
    if (isTauri) return invoke("fs_rename", { from, to });
  },
  async remove(path: string): Promise<void> {
    if (isTauri) return invoke("fs_remove", { path });
    localStorage.removeItem("fs:" + path);
  },
  async list(path: string, depth = 0): Promise<Entry[]> {
    return isTauri ? invoke("fs_list", { path, depth }) : [];
  },
  async http(req: { method?: string; url: string; headers?: Record<string, string>; body?: string }): Promise<{ status: number; body: string }> {
    if (isTauri) return invoke("http_request", { req });
    const r = await fetch(req.url, { method: req.method || "GET", headers: req.headers, body: req.body });
    return { status: r.status, body: await r.text() };
  },
  async pdfText(path: string): Promise<string> {
    return isTauri ? invoke("pdf_text", { path }) : "";
  },
  async imapFetch(req: { host: string; port: number; username: string; password: string; from: string; since: string }): Promise<{ id: string; date: number; subject: string; body: string }[]> {
    return isTauri ? invoke("imap_fetch", { req }) : [];
  },
  async sendEmail(mail: Record<string, unknown>): Promise<void> {
    if (isTauri) return invoke("send_email", { mail });
    console.info("E-mail (simulace):", mail);
  },
  async updateCheck(token: string): Promise<unknown> {
    return isTauri ? invoke("update_check", { token }) : null;
  },
  async updateInstall(token: string): Promise<void> {
    if (isTauri) return invoke("update_install", { token });
  },
  async onUpdateProgress(cb: (ratio: number) => void): Promise<() => void> {
    if (!isTauri) return () => {};
    const { listen } = await import("@tauri-apps/api/event");
    return listen<number>("update-progress", (ev) => cb(ev.payload));
  },
  async pickFolder(title: string): Promise<string | null> {
    if (!isTauri) return "/Faktury";
    const { open } = await import("@tauri-apps/plugin-dialog");
    const r = await open({ directory: true, multiple: false, title });
    return typeof r === "string" ? r : null;
  },
  async pickFiles(title: string, extensions?: string[]): Promise<string[]> {
    if (!isTauri) return [];
    const { open } = await import("@tauri-apps/plugin-dialog");
    const r = await open({ multiple: true, title, filters: extensions ? [{ name: "Soubory", extensions }] : undefined });
    return !r ? [] : Array.isArray(r) ? r : [r];
  },
  async saveDialog(defaultPath: string): Promise<string | null> {
    if (!isTauri) return null;
    const { save } = await import("@tauri-apps/plugin-dialog");
    return save({ defaultPath });
  },
  async openPath(path: string): Promise<void> {
    if (!isTauri) return;
    const { openPath } = await import("@tauri-apps/plugin-opener");
    await openPath(path);
  },
  async reveal(path: string): Promise<void> {
    if (!isTauri) return;
    const { revealItemInDir } = await import("@tauri-apps/plugin-opener");
    await revealItemInDir(path);
  },
  async openUrl(url: string): Promise<void> {
    if (!isTauri) {
      window.open(url, "_blank");
      return;
    }
    const { openUrl } = await import("@tauri-apps/plugin-opener");
    await openUrl(url);
  },
  async notify(title: string, body: string): Promise<void> {
    if (!isTauri) {
      console.info("Oznámení:", title, body);
      return;
    }
    const n = await import("@tauri-apps/plugin-notification");
    let ok = await n.isPermissionGranted();
    if (!ok) ok = (await n.requestPermission()) === "granted";
    if (ok) n.sendNotification({ title, body });
  },
  async version(): Promise<string> {
    if (!isTauri) return "0.1.0-dev";
    const { getVersion } = await import("@tauri-apps/api/app");
    return getVersion();
  },
};
