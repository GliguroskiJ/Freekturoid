use base64::Engine;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;
use tauri::Manager;
use tauri_plugin_updater::UpdaterExt;

const REPO: &str = "GliguroskiJ/Freekturoid";
const UA: &str = "Freekturoid-Desktop";

type R<T> = Result<T, String>;

fn e<E: std::fmt::Display>(err: E) -> String {
    err.to_string()
}

// ---------- soubory ----------

#[tauri::command]
fn config_dir(app: tauri::AppHandle) -> R<String> {
    let dir = app.path().app_config_dir().map_err(e)?;
    fs::create_dir_all(&dir).map_err(e)?;
    Ok(dir.to_string_lossy().to_string())
}

#[tauri::command]
fn fs_read_text(path: String) -> R<Option<String>> {
    let p = Path::new(&path);
    if !p.exists() {
        return Ok(None);
    }
    fs::read_to_string(p).map(Some).map_err(e)
}

fn write_atomic(path: &Path, data: &[u8]) -> R<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(e)?;
    }
    let mut tmp = path.as_os_str().to_owned();
    tmp.push(".tmp");
    let tmp = PathBuf::from(tmp);
    fs::write(&tmp, data).map_err(e)?;
    fs::rename(&tmp, path).map_err(e)
}

#[tauri::command]
fn fs_write_text(path: String, content: String) -> R<()> {
    write_atomic(Path::new(&path), content.as_bytes())
}

#[tauri::command]
fn fs_write_b64(path: String, data: String) -> R<()> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data.as_bytes())
        .map_err(e)?;
    write_atomic(Path::new(&path), &bytes)
}

#[tauri::command]
fn fs_read_b64(path: String) -> R<String> {
    let bytes = fs::read(&path).map_err(e)?;
    Ok(base64::engine::general_purpose::STANDARD.encode(bytes))
}

#[tauri::command]
fn fs_exists(path: String) -> bool {
    Path::new(&path).exists()
}

#[tauri::command]
fn fs_mkdir(path: String) -> R<()> {
    fs::create_dir_all(&path).map_err(e)
}

#[tauri::command]
fn fs_copy(from: String, to: String) -> R<()> {
    if let Some(parent) = Path::new(&to).parent() {
        fs::create_dir_all(parent).map_err(e)?;
    }
    fs::copy(&from, &to).map(|_| ()).map_err(e)
}

#[tauri::command]
fn fs_rename(from: String, to: String) -> R<()> {
    if let Some(parent) = Path::new(&to).parent() {
        fs::create_dir_all(parent).map_err(e)?;
    }
    fs::rename(&from, &to).map_err(e)
}

#[tauri::command]
fn fs_remove(path: String) -> R<()> {
    let p = Path::new(&path);
    if p.is_file() {
        fs::remove_file(p).map_err(e)?;
    }
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Entry {
    path: String,
    name: String,
    is_dir: bool,
    size: u64,
    modified: u64,
}

fn walk(dir: &Path, depth: u32, out: &mut Vec<Entry>) {
    let Ok(rd) = fs::read_dir(dir) else { return };
    for item in rd.flatten() {
        let path = item.path();
        let name = item.file_name().to_string_lossy().to_string();
        if name.starts_with('.') {
            continue;
        }
        let Ok(meta) = item.metadata() else { continue };
        let modified = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        out.push(Entry {
            path: path.to_string_lossy().to_string(),
            name,
            is_dir: meta.is_dir(),
            size: meta.len(),
            modified,
        });
        if meta.is_dir() && depth > 0 && out.len() < 20000 {
            walk(&path, depth - 1, out);
        }
    }
}

#[tauri::command]
fn fs_list(path: String, depth: Option<u32>) -> Vec<Entry> {
    let mut out = Vec::new();
    walk(Path::new(&path), depth.unwrap_or(0), &mut out);
    out
}

// ---------- text z PDF (import historie) ----------

#[tauri::command]
async fn pdf_text(path: String) -> R<String> {
    tauri::async_runtime::spawn_blocking(move || {
        let bytes = fs::read(&path).map_err(e)?;
        match std::panic::catch_unwind(|| pdf_extract::extract_text_from_mem(&bytes)) {
            Ok(Ok(text)) => Ok(text),
            Ok(Err(err)) => Err(err.to_string()),
            Err(_) => Err("PDF se nepodařilo přečíst".to_string()),
        }
    })
    .await
    .map_err(e)?
}

// ---------- e-mailová avíza z banky (IMAP) ----------

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ImapReq {
    host: String,
    port: u16,
    username: String,
    password: String,
    from: String,
    since: String, // 21-Dec-2026
}

#[derive(Serialize)]
struct BankMail {
    id: String,
    date: i64,
    subject: String,
    body: String,
}

fn mail_body(parsed: &mailparse::ParsedMail) -> String {
    fn find(p: &mailparse::ParsedMail, mime: &str) -> Option<String> {
        if p.subparts.is_empty() {
            if p.ctype.mimetype.eq_ignore_ascii_case(mime) {
                return p.get_body().ok();
            }
            return None;
        }
        p.subparts.iter().find_map(|s| find(s, mime))
    }
    find(parsed, "text/plain")
        .or_else(|| find(parsed, "text/html"))
        .unwrap_or_default()
}

#[tauri::command]
async fn imap_fetch(req: ImapReq) -> R<Vec<BankMail>> {
    tauri::async_runtime::spawn_blocking(move || -> R<Vec<BankMail>> {
        use mailparse::MailHeaderMap;
        let tls = native_tls::TlsConnector::builder().build().map_err(e)?;
        let client = imap::connect((req.host.as_str(), req.port), req.host.as_str(), &tls)
            .map_err(|err| format!("Připojení k poště selhalo: {err}"))?;
        let mut session = client
            .login(&req.username, &req.password)
            .map_err(|(err, _)| format!("Přihlášení k poště selhalo: {err}"))?;
        session.select("INBOX").map_err(e)?;
        let from = req.from.replace('"', "");
        let since = req.since.replace('"', "");
        let ids = session
            .uid_search(format!("FROM \"{from}\" SINCE {since}"))
            .map_err(e)?;
        let mut out = Vec::new();
        if !ids.is_empty() {
            let mut list: Vec<u32> = ids.into_iter().collect();
            list.sort_unstable();
            let list: Vec<String> = list.iter().rev().take(200).map(|u| u.to_string()).collect();
            let fetched = session
                .uid_fetch(list.join(","), "(UID BODY.PEEK[])")
                .map_err(e)?;
            for m in fetched.iter() {
                let Some(raw) = m.body() else { continue };
                let Ok(parsed) = mailparse::parse_mail(raw) else { continue };
                let id = parsed
                    .headers
                    .get_first_value("Message-ID")
                    .unwrap_or_else(|| format!("uid-{}", m.uid.unwrap_or(0)));
                let date = parsed
                    .headers
                    .get_first_value("Date")
                    .and_then(|d| mailparse::dateparse(&d).ok())
                    .unwrap_or(0);
                out.push(BankMail {
                    id,
                    date,
                    subject: parsed.headers.get_first_value("Subject").unwrap_or_default(),
                    body: mail_body(&parsed),
                });
            }
        }
        let _ = session.logout();
        Ok(out)
    })
    .await
    .map_err(e)?
}

// ---------- HTTP (bez CORS) ----------

#[derive(Deserialize)]
struct HttpReq {
    method: Option<String>,
    url: String,
    headers: Option<HashMap<String, String>>,
    body: Option<String>,
}

#[derive(Serialize)]
struct HttpRes {
    status: u16,
    body: String,
}

fn client() -> R<reqwest::Client> {
    reqwest::Client::builder()
        .user_agent(UA)
        .timeout(std::time::Duration::from_secs(40))
        .build()
        .map_err(e)
}

#[tauri::command]
async fn http_request(req: HttpReq) -> R<HttpRes> {
    if !req.url.starts_with("https://") {
        return Err("Povolené jsou jen adresy https://".into());
    }
    let method = reqwest::Method::from_bytes(req.method.unwrap_or_else(|| "GET".into()).as_bytes())
        .map_err(e)?;
    let mut rb = client()?.request(method, &req.url);
    if let Some(h) = req.headers {
        for (k, v) in h {
            rb = rb.header(k, v);
        }
    }
    if let Some(b) = req.body {
        rb = rb.body(b);
    }
    let res = rb.send().await.map_err(e)?;
    let status = res.status().as_u16();
    let body = res.text().await.map_err(e)?;
    Ok(HttpRes { status, body })
}

// ---------- e-mail ----------

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Attachment {
    path: String,
    name: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Mail {
    host: String,
    port: u16,
    username: String,
    password: String,
    security: String, // "tls" | "starttls" | "none"
    from_name: String,
    from_email: String,
    to: Vec<String>,
    bcc: Option<Vec<String>>,
    subject: String,
    body: String,
    attachments: Option<Vec<Attachment>>,
}

#[tauri::command]
async fn send_email(mail: Mail) -> R<()> {
    use lettre::message::{header::ContentType, Attachment as LAttachment, Mailbox, MultiPart, SinglePart};
    use lettre::transport::smtp::authentication::Credentials;
    use lettre::{AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor};

    let from = Mailbox::new(
        Some(mail.from_name.clone()),
        mail.from_email.parse().map_err(|_| "Neplatná adresa odesílatele".to_string())?,
    );
    let mut builder = Message::builder().from(from).subject(mail.subject.clone());
    for t in &mail.to {
        builder = builder.to(t.trim().parse().map_err(|_| format!("Neplatná adresa: {t}"))?);
    }
    for t in mail.bcc.clone().unwrap_or_default() {
        if !t.trim().is_empty() {
            builder = builder.bcc(t.trim().parse().map_err(|_| format!("Neplatná adresa: {t}"))?);
        }
    }
    let mut multi = MultiPart::mixed().singlepart(SinglePart::plain(mail.body.clone()));
    for a in mail.attachments.unwrap_or_default() {
        let bytes = fs::read(&a.path).map_err(|err| format!("Příloha {}: {err}", a.name))?;
        let ct = if a.name.to_lowercase().ends_with(".pdf") {
            "application/pdf"
        } else if a.name.to_lowercase().ends_with(".isdoc") {
            "application/xml"
        } else {
            "application/octet-stream"
        };
        multi = multi.singlepart(
            LAttachment::new(a.name.clone()).body(bytes, ContentType::parse(ct).map_err(e)?),
        );
    }
    let message = builder.multipart(multi).map_err(e)?;

    let mut tb = match mail.security.as_str() {
        "tls" => AsyncSmtpTransport::<Tokio1Executor>::relay(&mail.host).map_err(e)?,
        "starttls" => AsyncSmtpTransport::<Tokio1Executor>::starttls_relay(&mail.host).map_err(e)?,
        _ => AsyncSmtpTransport::<Tokio1Executor>::builder_dangerous(&mail.host),
    }
    .port(mail.port)
    .timeout(Some(std::time::Duration::from_secs(40)));
    if !mail.username.is_empty() {
        tb = tb.credentials(Credentials::new(mail.username, mail.password));
    }
    tb.build().send(message).await.map_err(e)?;
    Ok(())
}

// ---------- aktualizace z GitHub Releases ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateInfo {
    version: String,
    current_version: String,
    notes: Option<String>,
}

async fn find_manifest_url(token: &str) -> R<Option<String>> {
    let mut rb = client()?
        .get(format!("https://api.github.com/repos/{REPO}/releases/latest"))
        .header("Accept", "application/vnd.github+json");
    if !token.is_empty() {
        rb = rb.header("Authorization", format!("Bearer {token}"));
    }
    let res = rb.send().await.map_err(e)?;
    let status = res.status().as_u16();
    if status == 404 {
        return if token.is_empty() {
            Err("Repozitář je soukromý. Vlož GitHub token v Nastavení → Aktualizace.".into())
        } else {
            Ok(None)
        };
    }
    if status == 401 || status == 403 {
        return Err("GitHub token není platný nebo nemá přístup k repozitáři.".into());
    }
    if status >= 400 {
        return Err(format!("GitHub odpověděl chybou {status}."));
    }
    let json: serde_json::Value = res.json().await.map_err(e)?;
    let url = json["assets"].as_array().and_then(|assets| {
        assets
            .iter()
            .find(|a| a["name"] == "latest.json")
            .and_then(|a| a["url"].as_str().map(|s| s.to_string()))
    });
    Ok(url)
}

async fn build_updater(app: &tauri::AppHandle, token: &str) -> R<Option<tauri_plugin_updater::Updater>> {
    let Some(manifest) = find_manifest_url(token).await? else {
        return Ok(None);
    };
    let mut b = app
        .updater_builder()
        .endpoints(vec![manifest.parse().map_err(e)?])
        .map_err(e)?
        .header("Accept", "application/octet-stream")
        .map_err(e)?;
    if !token.is_empty() {
        b = b.header("Authorization", format!("Bearer {token}")).map_err(e)?;
    }
    Ok(Some(b.build().map_err(e)?))
}

#[tauri::command]
async fn update_check(app: tauri::AppHandle, token: String) -> R<Option<UpdateInfo>> {
    let Some(updater) = build_updater(&app, token.trim()).await? else {
        return Ok(None);
    };
    let found = updater.check().await.map_err(e)?;
    Ok(found.map(|u| UpdateInfo {
        version: u.version.clone(),
        current_version: u.current_version.clone(),
        notes: u.body.clone(),
    }))
}

#[tauri::command]
async fn update_install(app: tauri::AppHandle, token: String) -> R<()> {
    let Some(updater) = build_updater(&app, token.trim()).await? else {
        return Err("Žádná aktualizace není k dispozici.".into());
    };
    let Some(update) = updater.check().await.map_err(e)? else {
        return Err("Žádná aktualizace není k dispozici.".into());
    };
    update
        .download_and_install(|_, _| {}, || {})
        .await
        .map_err(e)?;
    app.restart();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            config_dir,
            fs_read_text,
            fs_write_text,
            fs_write_b64,
            fs_read_b64,
            fs_exists,
            fs_mkdir,
            fs_copy,
            fs_rename,
            fs_remove,
            fs_list,
            http_request,
            pdf_text,
            imap_fetch,
            send_email,
            update_check,
            update_install
        ])
        .run(tauri::generate_context!())
        .expect("Freekturoid se nepodařilo spustit");
}
