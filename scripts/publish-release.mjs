// Založí GitHub Release a nahraje soubory:
//   Freekturoid-<verze>-mac.dmg            první instalace na Macu
//   Freekturoid-<verze>-mac.zip            aktualizace na Macu (appka si ho stáhne sama)
//   Freekturoid-<verze>-windows-setup.exe  instalace i aktualizace na Windows
// Poznámky k verzi = sekce této verze z CHANGELOG.md (appka je ukáže v okně aktualizace).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const repo = process.env.GITHUB_REPOSITORY;
const version = (process.env.VERSION || "").replace(/^v/, "");
const tag = `v${version}`;
const gh = (...args) => execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });

const files = [];
(function walk(dir) {
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name);
    if (f.isDirectory()) walk(p);
    else files.push(p);
  }
})("artifacts");

const pick = (re) => files.find((f) => re.test(path.basename(f)));
const dmg = pick(/\.dmg$/);
const zip = pick(/-mac\.zip$/);
const winExe = pick(/-setup\.exe$/);
if (!winExe || !dmg || !zip) {
  console.error("Chybí soubor k vydání:", { dmg, zip, winExe });
  process.exit(1);
}

const staged = "staged";
fs.mkdirSync(staged, { recursive: true });
const stage = (src, name) => {
  const dst = path.join(staged, name);
  fs.copyFileSync(src, dst);
  return dst;
};
const upload = [
  stage(winExe, `Freekturoid-${version}-windows-setup.exe`),
  stage(dmg, `Freekturoid-${version}-mac.dmg`),
  stage(zip, `Freekturoid-${version}-mac.zip`),
];

// sekce verze z CHANGELOG.md
const lines = fs.readFileSync("CHANGELOG.md", "utf8").split(/\r?\n/);
const notes = [];
let on = false;
for (const l of lines) {
  const h = l.match(/^## +(\S+)/);
  if (h) { on = h[1] === version; continue; }
  if (on) notes.push(l);
}
const body = notes.join("\n").trim() || `Verze ${version}`;
fs.writeFileSync(path.join(staged, "notes.md"), body + "\n");

let exists = true;
try {
  gh("release", "view", tag, "--repo", repo);
} catch {
  exists = false;
}
// nejdřív koncept, zveřejní se až s nahranými soubory, aby appka nenašla verzi bez nich
if (!exists) {
  const create = ["release", "create", tag, "--repo", repo, "--title", `Freekturoid ${version}`, "--notes-file", path.join(staged, "notes.md"), "--draft"];
  try {
    gh(...create, "--target", process.env.GITHUB_SHA);
  } catch {
    // token z Actions nesmí označit commit, který proti výchozí větvi mění workflow
    console.warn("Značku nejde dát na sestavený commit, dostane ji výchozí větev.");
    gh(...create);
  }
}
gh("release", "upload", tag, ...upload, "--repo", repo, "--clobber");
gh("release", "edit", tag, "--repo", repo, "--notes-file", path.join(staged, "notes.md"), "--draft=false", "--latest");
console.log(`Release ${tag} je venku.`);
