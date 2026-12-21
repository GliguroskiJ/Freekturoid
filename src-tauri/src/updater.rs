// Aktualizace z GitHub Releases, stejný postup jako u T212 Widgetu:
// appka se zeptá GitHubu na vydané verze, nabídne novější, po souhlasu stáhne
// soubor pro tuto platformu, ověří velikost a SHA-256 a nainstaluje ho.
//   Windows: spustí stažený instalátor, ten appku zavře, přepíše a znovu otevře.
//   macOS:   rozbalí zip, po ukončení appky vymění .app (stará zůstane, dokud nová není na místě) a otevře ji.
// Bez souhlasu se nic nestahuje. Token je potřeba jen u soukromého repozitáře.

use crate::{client, e, R, REPO};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use tauri::Emitter;

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ReleaseNotes {
    version: String,
    body: String,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    version: String,
    current_version: String,
    /// poznámky ke všem verzím novějším než nainstalovaná, od nejnovější
    releases: Vec<ReleaseNotes>,
    size: u64,
    /// proč nejde nainstalovat automaticky: "noasset" | "translocated" | "readonly"
    blocker: Option<String>,
    page_url: String,
}

struct Asset {
    name: String,
    url: String,
    size: u64,
    digest: Option<String>,
}

struct Found {
    info: UpdateInfo,
    asset: Option<Asset>,
}

fn parse_version(s: &str) -> Option<(u64, u64, u64)> {
    let s = s.trim().trim_start_matches('v');
    let mut it = s.split('.');
    let a = it.next()?.parse().ok()?;
    let b = it.next()?.parse().ok()?;
    let c = it.next()?.parse().ok()?;
    if it.next().is_some() {
        return None;
    }
    Some((a, b, c))
}

fn asset_name(version: &str) -> Option<String> {
    if cfg!(target_os = "windows") {
        Some(format!("Freekturoid-{version}-windows-setup.exe"))
    } else if cfg!(all(target_os = "macos", target_arch = "aarch64")) {
        Some(format!("Freekturoid-{version}-mac.zip"))
    } else {
        None
    }
}

async fn find(app: &tauri::AppHandle, token: &str) -> R<Option<Found>> {
    let current_s = app.package_info().version.to_string();
    let current = parse_version(&current_s).ok_or("Neznámá verze appky.")?;

    let mut rb = client()?
        .get(format!("https://api.github.com/repos/{REPO}/releases?per_page=30"))
        .header("Accept", "application/vnd.github+json");
    if !token.is_empty() {
        rb = rb.header("Authorization", format!("Bearer {token}"));
    }
    let res = rb.send().await.map_err(|_| "Nepodařilo se spojit s GitHubem. Zkontroluj připojení k internetu.".to_string())?;
    let status = res.status().as_u16();
    if status == 404 {
        return Err(if token.is_empty() {
            "Repozitář s aktualizacemi je soukromý. Zveřejni ho na GitHubu, nebo vlož token v Nastavení → Aplikace.".into()
        } else {
            "Token nemá přístup k repozitáři s aktualizacemi.".into()
        });
    }
    if status == 401 {
        return Err("GitHub token není platný.".into());
    }
    if status == 403 || status == 429 {
        return Err("GitHub teď dotaz odmítl (příliš mnoho dotazů). Zkus to za chvíli.".into());
    }
    if status >= 400 {
        return Err(format!("GitHub odpověděl chybou {status}."));
    }
    let list: Vec<serde_json::Value> = res.json().await.map_err(e)?;

    let mut newer: Vec<((u64, u64, u64), &serde_json::Value)> = list
        .iter()
        .filter(|r| r["draft"] != true && r["prerelease"] != true)
        .filter_map(|r| parse_version(r["tag_name"].as_str()?).map(|v| (v, r)))
        .filter(|(v, _)| *v > current)
        .collect();
    newer.sort_by(|a, b| b.0.cmp(&a.0));
    let Some((latest, rel)) = newer.first().copied() else {
        return Ok(None);
    };
    let version = format!("{}.{}.{}", latest.0, latest.1, latest.2);

    let asset = asset_name(&version).and_then(|want| {
        rel["assets"].as_array()?.iter().find(|a| a["name"] == want.as_str()).and_then(|a| {
            Some(Asset {
                name: want.clone(),
                url: a["url"].as_str()?.to_string(),
                size: a["size"].as_u64()?,
                digest: a["digest"].as_str().map(|s| s.to_string()),
            })
        })
    });
    let blocker = if asset.is_none() {
        Some("noasset".to_string())
    } else {
        platform_blocker().map(|s| s.to_string())
    };
    Ok(Some(Found {
        info: UpdateInfo {
            version,
            current_version: current_s,
            releases: newer
                .iter()
                .map(|(v, r)| ReleaseNotes {
                    version: format!("{}.{}.{}", v.0, v.1, v.2),
                    body: r["body"].as_str().unwrap_or("").to_string(),
                })
                .collect(),
            size: asset.as_ref().map(|a| a.size).unwrap_or(0),
            blocker,
            page_url: rel["html_url"].as_str().unwrap_or("").to_string(),
        },
        asset,
    }))
}

#[tauri::command]
pub async fn update_check(app: tauri::AppHandle, token: String) -> R<Option<UpdateInfo>> {
    Ok(find(&app, token.trim()).await?.map(|f| f.info))
}

async fn download(app: &tauri::AppHandle, asset: &Asset, token: &str) -> R<PathBuf> {
    let dir = std::env::temp_dir().join("freekturoid-update");
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).map_err(e)?;
    let path = dir.join(&asset.name);

    let mut rb = reqwest::Client::builder()
        .user_agent(crate::UA)
        .connect_timeout(std::time::Duration::from_secs(30))
        .build()
        .map_err(e)?
        .get(&asset.url)
        .header("Accept", "application/octet-stream");
    if !token.is_empty() {
        rb = rb.header("Authorization", format!("Bearer {token}"));
    }
    let mut res = rb.send().await.map_err(|_| "Stahování se nepodařilo spustit.".to_string())?;
    if !res.status().is_success() {
        return Err(format!("Stahování selhalo (chyba {}).", res.status().as_u16()));
    }
    let mut file = fs::File::create(&path).map_err(e)?;
    let mut hasher = Sha256::new();
    let mut got: u64 = 0;
    let mut last = 0u64;
    while let Some(chunk) = res.chunk().await.map_err(|_| "Stahování se přerušilo.".to_string())? {
        got += chunk.len() as u64;
        if got > asset.size {
            return Err("Stažený soubor je větší, než má být.".into());
        }
        hasher.update(&chunk);
        file.write_all(&chunk).map_err(e)?;
        if got - last > 128 * 1024 || got == asset.size {
            last = got;
            let _ = app.emit("update-progress", got as f64 / asset.size.max(1) as f64);
        }
    }
    file.flush().map_err(e)?;
    drop(file);
    if got != asset.size {
        return Err("Stažený soubor není úplný.".into());
    }
    if let Some(d) = &asset.digest {
        let want = d.strip_prefix("sha256:").unwrap_or(d).to_lowercase();
        let have: String = hasher.finalize().iter().map(|b| format!("{b:02x}")).collect();
        if want != have {
            let _ = fs::remove_file(&path);
            return Err("Stažený soubor neprošel kontrolou (SHA-256 nesedí).".into());
        }
    }
    Ok(path)
}

#[tauri::command]
pub async fn update_install(app: tauri::AppHandle, token: String) -> R<()> {
    let token = token.trim();
    let Some(found) = find(&app, token).await? else {
        return Err("Žádná aktualizace není k dispozici.".into());
    };
    if let Some(b) = &found.info.blocker {
        return Err(match b.as_str() {
            "translocated" => "Appku nejdřív přesuň do složky Aplikace, pak půjde aktualizovat.".into(),
            "readonly" => "Do složky s appkou nejde zapisovat. Stáhni si novou verzi ručně.".into(),
            _ => "Pro tento počítač není v této verzi soubor ke stažení.".into(),
        });
    }
    let asset = found.asset.ok_or("Soubor s aktualizací chybí.")?;
    let file = download(&app, &asset, token).await?;
    install(&file)?;
    app.exit(0);
    Ok(())
}

// ---------- Windows ----------

#[cfg(target_os = "windows")]
fn platform_blocker() -> Option<&'static str> {
    None
}

/// Instalátor (NSIS od Tauri): /P ukáže jen průběh, /R po instalaci appku znovu spustí,
/// /UPDATE zachová zástupce a nastavení. Běžící appku si zavře sám.
#[cfg(target_os = "windows")]
fn install(file: &Path) -> R<()> {
    std::process::Command::new(file)
        .args(["/P", "/R", "/UPDATE"])
        .spawn()
        .map_err(|err| format!("Instalátor se nepodařilo spustit: {err}"))?;
    Ok(())
}

// ---------- macOS ----------

#[cfg(target_os = "macos")]
fn bundle_path() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let bundle = exe.parent()?.parent()?.parent()?.to_path_buf();
    (bundle.extension().and_then(|x| x.to_str()) == Some("app")).then_some(bundle)
}

#[cfg(target_os = "macos")]
fn platform_blocker() -> Option<&'static str> {
    let Some(bundle) = bundle_path() else {
        return Some("readonly");
    };
    if bundle.to_string_lossy().contains("/AppTranslocation/") {
        return Some("translocated");
    }
    let Some(parent) = bundle.parent() else {
        return Some("readonly");
    };
    let probe = parent.join(format!(".freekturoid-zapis-{}", std::process::id()));
    match fs::File::create(&probe) {
        Ok(_) => {
            let _ = fs::remove_file(&probe);
            None
        }
        Err(_) => Some("readonly"),
    }
}

#[cfg(target_os = "macos")]
fn sh_quote(p: &Path) -> String {
    format!("'{}'", p.to_string_lossy().replace('\'', "'\\''"))
}

#[cfg(target_os = "macos")]
fn install(zip: &Path) -> R<()> {
    use std::os::unix::process::CommandExt;
    use std::process::{Command, Stdio};

    let bundle = bundle_path().ok_or("Appka neběží z balíčku .app.")?;
    let dir = zip.parent().ok_or("Chybí pracovní složka.")?;
    let out = dir.join("nova");
    let ok = Command::new("/usr/bin/ditto").arg("-x").arg("-k").arg(zip).arg(&out).status().map_err(e)?.success();
    if !ok {
        return Err("Aktualizaci se nepodařilo rozbalit.".into());
    }
    let fresh = fs::read_dir(&out)
        .map_err(e)?
        .filter_map(|x| x.ok())
        .map(|x| x.path())
        .find(|p| p.extension().and_then(|x| x.to_str()) == Some("app"))
        .ok_or("V aktualizaci chybí appka.")?;
    let plist = fs::read_to_string(fresh.join("Contents/Info.plist")).unwrap_or_default();
    if !plist.contains("cz.gliguroski.freekturoid") {
        return Err("Stažený balíček není Freekturoid.".into());
    }
    let _ = Command::new("/usr/bin/xattr").args(["-dr", "com.apple.quarantine"]).arg(&fresh).status();
    let signed = Command::new("/usr/bin/codesign")
        .args(["--verify", "--deep", "--strict"])
        .arg(&fresh)
        .status()
        .map(|s| s.success())
        .unwrap_or(false);
    if !signed {
        return Err("Stažená appka má poškozený podpis.".into());
    }

    let script = dir.join("swap.sh");
    let body = format!(
        "#!/bin/sh\n\
         PID={pid}; OLD={old}; NEW={new}; BAK=\"$OLD.update-old\"\n\
         i=0; while kill -0 $PID 2>/dev/null && [ $i -lt 150 ]; do sleep 0.2; i=$((i+1)); done\n\
         rm -rf \"$BAK\"\n\
         if mv \"$OLD\" \"$BAK\"; then\n\
         \x20 if /usr/bin/ditto \"$NEW\" \"$OLD\"; then rm -rf \"$BAK\"; else rm -rf \"$OLD\"; mv \"$BAK\" \"$OLD\"; fi\n\
         fi\n\
         /usr/bin/xattr -dr com.apple.quarantine \"$OLD\" 2>/dev/null\n\
         /usr/bin/open \"$OLD\"\n",
        pid = std::process::id(),
        old = sh_quote(&bundle),
        new = sh_quote(&fresh),
    );
    fs::write(&script, body).map_err(e)?;
    Command::new("/bin/sh")
        .arg(&script)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .process_group(0)
        .spawn()
        .map_err(|err| format!("Výměnu appky se nepodařilo spustit: {err}"))?;
    Ok(())
}

// ---------- ostatní systémy ----------

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
fn platform_blocker() -> Option<&'static str> {
    Some("noasset")
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
fn install(_file: &Path) -> R<()> {
    Err("Na tomto systému se appka sama aktualizovat neumí.".into())
}
