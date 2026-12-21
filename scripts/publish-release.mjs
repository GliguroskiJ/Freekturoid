// Založí GitHub Release, nahraje instalátory a vytvoří latest.json pro aktualizace v appce.
// Odkazy v latest.json míří na API adresy souborů, aby šly stáhnout i ze soukromého repozitáře.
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
const macArchive = pick(/\.app\.tar\.gz$/);
const macSig = pick(/\.app\.tar\.gz\.sig$/);
const dmg = pick(/\.dmg$/);
const winExe = pick(/-setup\.exe$/);
const winSig = pick(/-setup\.exe\.sig$/);
if (!winExe || !dmg) {
  console.error("Chybí instalátor:", { dmg, winExe });
  process.exit(1);
}
// bez podpisového klíče vzniknou jen instalátory, aktualizace v appce se pro tuto verzi nenabídne
const signed = !!(macArchive && macSig && winSig);

// přehledné názvy souborů ke stažení
const staged = "staged";
fs.mkdirSync(staged, { recursive: true });
const stage = (src, name) => {
  const dst = path.join(staged, name);
  fs.copyFileSync(src, dst);
  return dst;
};
const upload = [stage(winExe, `Freekturoid-${version}-windows-setup.exe`), stage(dmg, `Freekturoid-${version}-mac.dmg`)];
if (macArchive) upload.push(stage(macArchive, "Freekturoid-mac.app.tar.gz"));

try {
  gh("release", "view", tag, "--repo", repo);
} catch {
  gh("release", "create", tag, "--repo", repo, "--title", `Freekturoid ${version}`, "--generate-notes");
}
gh("release", "upload", tag, ...upload, "--repo", repo, "--clobber");

if (!signed) {
  console.log(`Release ${tag} je venku bez latest.json (chybí podpisový klíč).`);
  process.exit(0);
}

const release = JSON.parse(gh("api", `repos/${repo}/releases/tags/${tag}`));
const assetUrl = (name) => {
  const a = release.assets.find((x) => x.name === name);
  if (!a) throw new Error(`Soubor ${name} v release chybí`);
  return a.url;
};
const latest = {
  version,
  notes: release.body || "",
  pub_date: new Date().toISOString(),
  platforms: {
    "darwin-aarch64": { signature: fs.readFileSync(macSig, "utf8"), url: assetUrl("Freekturoid-mac.app.tar.gz") },
    "windows-x86_64": { signature: fs.readFileSync(winSig, "utf8"), url: assetUrl(`Freekturoid-${version}-windows-setup.exe`) },
  },
};
fs.writeFileSync(path.join(staged, "latest.json"), JSON.stringify(latest, null, 2));
gh("release", "upload", tag, path.join(staged, "latest.json"), "--repo", repo, "--clobber");
console.log(`Release ${tag} je venku.`);
