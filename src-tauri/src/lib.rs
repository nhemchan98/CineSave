// film-download/src-tauri/src/lib.rs
mod discord;

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::io::{BufReader, Read};
use std::net::TcpListener;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

struct ProxyState(Mutex<Option<Child>>);
struct ProxyPortState(u16);
struct ActiveDownloads(Mutex<HashMap<String, (u32, PathBuf)>>);

#[derive(Serialize, Deserialize, Clone)]
pub struct DownloadedItem {
    pub id: String,
    pub title: String,
    pub folder: String,
    pub poster: String,
    pub local_poster: String,
    pub local_subtitle: String,
    pub filename: String,
    pub path: String,
    pub size_bytes: u64,
}

#[derive(Serialize, Clone)]
struct DownloadProgressEvent {
    id: String,
    title: String,
    status: String, // "downloading" | "completed" | "error" | "cancelled"
    percent: f32,
    time_str: String,
    size_str: String,
    detail: String,
}

fn apply_no_window(cmd: &mut Command) {
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);
}

fn clean_win_path(p: PathBuf) -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        let s = p.to_string_lossy();
        if let Some(stripped) = s.strip_prefix(r"\\?\") {
            if !stripped.starts_with(r"UNC\") {
                return PathBuf::from(stripped);
            }
        }
    }
    p
}

fn resolve_scraper_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let cwd = std::env::current_dir().map_err(|e| e.to_string())?;
    let res_dir = app.path().resource_dir().unwrap_or_else(|_| cwd.clone());
    let candidates = if cfg!(debug_assertions) {
        [
            cwd.join("scraper"),
            cwd.join("..").join("scraper"),
            res_dir.join("scraper"),
            res_dir.join("_up_").join("scraper"),
        ]
    } else {
        [
            res_dir.join("scraper"),
            res_dir.join("_up_").join("scraper"),
            cwd.join("scraper"),
            cwd.join("..").join("scraper"),
        ]
    };
    for c in candidates {
        if c.join("index.mjs").exists() {
            return Ok(clean_win_path(c));
        }
    }
    Err("Could not locate scraper/index.mjs".into())
}

fn resolve_bin(app: &AppHandle, name: &str) -> String {
    let cwd = std::env::current_dir().unwrap_or_default();
    let res_dir = app.path().resource_dir().unwrap_or_else(|_| cwd.clone());
    let candidates = if cfg!(debug_assertions) {
        [
            cwd.join("bin").join(name),
            cwd.join("src-tauri").join("bin").join(name),
            res_dir.join("bin").join(name),
            res_dir.join(name),
        ]
    } else {
        [
            res_dir.join("bin").join(name),
            res_dir.join(name),
            cwd.join("bin").join(name),
            cwd.join("src-tauri").join("bin").join(name),
        ]
    };
    for c in candidates {
        if c.exists() {
            return clean_win_path(c).to_string_lossy().to_string();
        }
    }
    name.trim_end_matches(".exe").to_string()
}

fn get_settings_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("settings.json"))
}

fn get_downloads_dir(app: &AppHandle) -> Result<PathBuf, String> {
    if let Ok(settings_path) = get_settings_path(app) {
        if settings_path.exists() {
            if let Ok(raw) = fs::read_to_string(&settings_path) {
                if let Ok(v) = serde_json::from_str::<serde_json::Value>(&raw) {
                    if let Some(custom) = v["download_dir"].as_str() {
                        let p = PathBuf::from(custom);
                        if !custom.is_empty() && fs::create_dir_all(&p).is_ok() {
                            return Ok(p);
                        }
                    }
                }
            }
        }
    }

    let base = app
        .path()
        .download_dir()
        .or_else(|_| app.path().app_local_data_dir())
        .map_err(|e| e.to_string())?;
    let dir = base.join("Film Download");
    if !dir.exists() {
        for legacy in ["CineSave", "DocumentaryFilm"] {
            let legacy_dir = base.join(legacy);
            if legacy_dir.exists() && fs::rename(&legacy_dir, &dir).is_ok() {
                break;
            }
        }
    }
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

fn sanitize_filename(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
            _ => c,
        })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.');
    if trimmed.is_empty() {
        "video".to_string()
    } else {
        trimmed.chars().take(100).collect()
    }
}

#[tauri::command]
fn get_proxy_port(state: tauri::State<ProxyPortState>) -> u16 {
    state.0
}

#[tauri::command]
async fn fetch_home_feed(app: AppHandle) -> Result<serde_json::Value, String> {
    let scraper_dir = resolve_scraper_dir(&app)?;
    let node_bin = resolve_bin(&app, "node.exe");
    tauri::async_runtime::spawn_blocking(move || {
        let mut cmd = Command::new(&node_bin);
        cmd.arg("index.mjs").arg("home").current_dir(&scraper_dir);
        apply_no_window(&mut cmd);

        let output = cmd.output().map_err(|e| format!("Failed to run node: {}", e))?;
        if !output.status.success() {
            let err = String::from_utf8_lossy(&output.stderr);
            return Err(format!("Home feed error: {}", err));
        }
        let stdout = String::from_utf8_lossy(&output.stdout);
        serde_json::from_str(&stdout)
            .map_err(|e| format!("Invalid JSON from home feed: {} ({})", e, stdout))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn fetch_recommendations(
    app: AppHandle,
    media_type: String,
    tmdb_id: String,
) -> Result<serde_json::Value, String> {
    let scraper_dir = resolve_scraper_dir(&app)?;
    let node_bin = resolve_bin(&app, "node.exe");
    tauri::async_runtime::spawn_blocking(move || {
        let mut cmd = Command::new(&node_bin);
        cmd.arg("index.mjs")
            .arg("recommend")
            .arg(&media_type)
            .arg(&tmdb_id)
            .current_dir(&scraper_dir);
        apply_no_window(&mut cmd);

        let output = cmd.output().map_err(|e| format!("Failed to run node: {}", e))?;
        if !output.status.success() {
            let err = String::from_utf8_lossy(&output.stderr);
            return Err(format!("Recommendations error: {}", err));
        }
        let stdout = String::from_utf8_lossy(&output.stdout);
        serde_json::from_str(&stdout)
            .map_err(|e| format!("Invalid JSON from recommendations: {} ({})", e, stdout))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn get_media_details(app: AppHandle, url: String) -> Result<serde_json::Value, String> {
    let scraper_dir = resolve_scraper_dir(&app)?;
    let node_bin = resolve_bin(&app, "node.exe");
    tauri::async_runtime::spawn_blocking(move || {
        let mut cmd = Command::new(&node_bin);
        cmd.arg("index.mjs")
            .arg("details")
            .arg(&url)
            .current_dir(&scraper_dir);
        apply_no_window(&mut cmd);

        let output = cmd.output().map_err(|e| format!("Failed to run node: {}", e))?;
        if !output.status.success() {
            let err = String::from_utf8_lossy(&output.stderr);
            return Err(format!("Details error: {}", err));
        }
        let stdout = String::from_utf8_lossy(&output.stdout);
        serde_json::from_str(&stdout)
            .map_err(|e| format!("Invalid JSON from details: {} ({})", e, stdout))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn browse_catalog(app: AppHandle, url: String) -> Result<serde_json::Value, String> {
    let scraper_dir = resolve_scraper_dir(&app)?;
    let node_bin = resolve_bin(&app, "node.exe");
    tauri::async_runtime::spawn_blocking(move || {
        let mut cmd = Command::new(&node_bin);
        cmd.arg("index.mjs")
            .arg("browse")
            .arg(&url)
            .current_dir(&scraper_dir);
        apply_no_window(&mut cmd);

        let output = cmd.output().map_err(|e| format!("Failed to run node: {}", e))?;
        if !output.status.success() {
            let err = String::from_utf8_lossy(&output.stderr);
            return Err(format!("Scraper error: {}", err));
        }
        let stdout = String::from_utf8_lossy(&output.stdout);
        serde_json::from_str(&stdout).map_err(|e| format!("Invalid JSON from scraper: {} ({})", e, stdout))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn list_episodes(app: AppHandle, tv_url: String, season: u32) -> Result<serde_json::Value, String> {
    let scraper_dir = resolve_scraper_dir(&app)?;
    let node_bin = resolve_bin(&app, "node.exe");
    tauri::async_runtime::spawn_blocking(move || {
        let mut cmd = Command::new(&node_bin);
        cmd.arg("index.mjs")
            .arg("episodes")
            .arg(&tv_url)
            .arg(season.to_string())
            .current_dir(&scraper_dir);
        apply_no_window(&mut cmd);

        let output = cmd.output().map_err(|e| format!("Failed to run node: {}", e))?;
        if !output.status.success() {
            let err = String::from_utf8_lossy(&output.stderr);
            return Err(format!("Episodes error: {}", err));
        }
        let stdout = String::from_utf8_lossy(&output.stdout);
        serde_json::from_str(&stdout).map_err(|e| format!("Invalid JSON from episodes: {} ({})", e, stdout))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn extract_stream(app: AppHandle, movie_url: String) -> Result<serde_json::Value, String> {
    let scraper_dir = resolve_scraper_dir(&app)?;
    let node_bin = resolve_bin(&app, "node.exe");
    tauri::async_runtime::spawn_blocking(move || {
        let mut cmd = Command::new(&node_bin);
        cmd.arg("index.mjs")
            .arg("extract")
            .arg(&movie_url)
            .current_dir(&scraper_dir);
        apply_no_window(&mut cmd);

        let output = cmd.output().map_err(|e| format!("Failed to run node: {}", e))?;
        if !output.status.success() {
            let err = String::from_utf8_lossy(&output.stderr);
            return Err(format!("Extractor error: {}", err));
        }
        let stdout = String::from_utf8_lossy(&output.stdout);
        serde_json::from_str(&stdout).map_err(|e| format!("Invalid JSON from extractor: {} ({})", e, stdout))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn download_video(
    app: AppHandle,
    id: String,
    title: String,
    folder: Option<String>,
    poster: String,
    subtitle_url: Option<String>,
    stream_url: String,
    referer: String,
    user_agent: String,
) -> Result<String, String> {
    let base_dir = get_downloads_dir(&app)?;
    let safe_name = sanitize_filename(&title);
    let safe_folder = sanitize_filename(folder.as_deref().unwrap_or(&title));
    let downloads_dir = base_dir.join(&safe_folder);
    fs::create_dir_all(&downloads_dir).map_err(|e| e.to_string())?;
    let part_path = downloads_dir.join(format!("{}.mp4.part", safe_name));
    let mp4_path = downloads_dir.join(format!("{}.mp4", safe_name));
    let meta_path = downloads_dir.join(format!("{}.json", safe_name));
    let poster_path = downloads_dir.join(format!("{}.jpg", safe_name));
    let sub_path = downloads_dir.join(format!("{}.vtt", safe_name));

    if !poster.is_empty() {
        let mut pcmd = Command::new("curl.exe");
        pcmd.args(["-sL", &poster, "-o"])
            .arg(&poster_path);
        apply_no_window(&mut pcmd);
        let _ = pcmd.spawn();
    }

    if let Some(sub) = subtitle_url {
        if !sub.is_empty() {
            let mut scmd = Command::new("curl.exe");
            scmd.args(["-sL", "-H", &format!("Referer: {}", referer), &sub, "-o"])
                .arg(&sub_path);
            apply_no_window(&mut scmd);
            let _ = scmd.spawn();
        }
    }

    let scraper_dir = resolve_scraper_dir(&app)?;
    let node_bin = resolve_bin(&app, "node.exe");
    let ffmpeg_bin = resolve_bin(&app, "ffmpeg.exe");
    let app_handle = app.clone();
    let part_str = part_path.to_string_lossy().to_string();
    let out_str = mp4_path.to_string_lossy().to_string();
    let part_path_clone = part_path.clone();
    let id_clone = id.clone();

    tauri::async_runtime::spawn_blocking(move || {
        let mut cmd = Command::new(&node_bin);
        cmd.arg("index.mjs")
            .arg("download")
            .arg(&stream_url)
            .arg(&referer)
            .arg(&user_agent)
            .arg(&part_str)
            .env("FFMPEG_BIN", &ffmpeg_bin)
            .current_dir(&scraper_dir)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        apply_no_window(&mut cmd);

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Failed to start downloader: {}", e))?;
        let pid = child.id();

        {
            let active = app_handle.state::<ActiveDownloads>();
            if let Ok(mut map) = active.0.lock() {
                map.insert(id_clone.clone(), (pid, part_path_clone.clone()));
            }
        }

        let mut last_err_line = String::new();
        if let Some(stdout) = child.stdout.take() {
            use std::io::BufRead;
            let reader = BufReader::new(stdout);
            for line in reader.lines().map_while(Result::ok) {
                if let Ok(v) = serde_json::from_str::<serde_json::Value>(&line) {
                    if v["type"].as_str() == Some("progress") {
                        let percent = v["percent"].as_f64().unwrap_or(0.0) as f32;
                        let time_str = v["timeStr"].as_str().unwrap_or("").to_string();
                        let size_str = v["sizeStr"].as_str().unwrap_or("").to_string();
                        let _ = app_handle.emit(
                            "download-progress",
                            DownloadProgressEvent {
                                id: id_clone.clone(),
                                title: title.clone(),
                                status: "downloading".into(),
                                percent,
                                time_str,
                                size_str,
                                detail: String::new(),
                            },
                        );
                    }
                }
            }
        }
        if let Some(stderr) = child.stderr.take() {
            let mut s = String::new();
            let _ = BufReader::new(stderr).read_to_string(&mut s);
            if let Some(last) = s
                .lines()
                .map(|l| l.trim())
                .rfind(|l| !l.is_empty() && !l.starts_with("Node.js v"))
            {
                last_err_line = last.to_string();
            }
        }

        let status = child.wait().map_err(|e| e.to_string())?;
        let was_cancelled = {
            let active = app_handle.state::<ActiveDownloads>();
            let mut map = active.0.lock().unwrap();
            map.remove(&id_clone).is_none()
        };

        if was_cancelled {
            let _ = fs::remove_file(&part_path_clone);
            let _ = app_handle.emit(
                "download-progress",
                DownloadProgressEvent {
                    id: id_clone,
                    title: title.clone(),
                    status: "cancelled".into(),
                    percent: 0.0,
                    time_str: String::new(),
                    size_str: String::new(),
                    detail: "Cancelled".into(),
                },
            );
            return Err("Download cancelled".into());
        }

        if status.success() && part_path_clone.exists() {
            fs::rename(&part_path_clone, &mp4_path).map_err(|e| e.to_string())?;
            let meta = serde_json::json!({
                "id": id_clone,
                "title": title,
                "poster": poster,
                "filename": format!("{}.mp4", safe_name),
            });
            fs::write(&meta_path, serde_json::to_string_pretty(&meta).unwrap()).map_err(|e| e.to_string())?;
            let _ = app_handle.emit(
                "download-progress",
                DownloadProgressEvent {
                    id: id_clone,
                    title: title.clone(),
                    status: "completed".into(),
                    percent: 100.0,
                    time_str: String::new(),
                    size_str: String::new(),
                    detail: out_str.clone(),
                },
            );
            Ok(out_str)
        } else {
            let _ = fs::remove_file(&part_path_clone);
            let err_msg = if last_err_line.is_empty() {
                format!("Downloader exited ({:?})", status.code())
            } else {
                last_err_line
            };
            let _ = app_handle.emit(
                "download-progress",
                DownloadProgressEvent {
                    id: id_clone,
                    title: title.clone(),
                    status: "error".into(),
                    percent: 0.0,
                    time_str: String::new(),
                    size_str: String::new(),
                    detail: err_msg.clone(),
                },
            );
            Err(err_msg)
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn cancel_download(app: AppHandle, id: String) -> Result<(), String> {
    let entry = {
        let active = app.state::<ActiveDownloads>();
        let mut map = active.0.lock().map_err(|e| e.to_string())?;
        map.remove(&id)
    };

    if let Some((pid, mp4_path)) = entry {
        #[cfg(target_os = "windows")]
        {
            let mut cmd = Command::new("taskkill");
            cmd.args(["/PID", &pid.to_string(), "/F", "/T"]);
            apply_no_window(&mut cmd);
            let _ = cmd.output();
        }
        let _ = fs::remove_file(&mp4_path);
        let _ = fs::remove_file(mp4_path.with_extension("json"));
    }
    Ok(())
}

#[tauri::command]
fn get_download_location(app: AppHandle) -> Result<String, String> {
    let dir = get_downloads_dir(&app)?;
    Ok(dir.to_string_lossy().to_string())
}

#[tauri::command]
fn set_download_location(app: AppHandle, path: String) -> Result<String, String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("Download path cannot be empty.".into());
    }
    let dir = PathBuf::from(trimmed);
    fs::create_dir_all(&dir).map_err(|e| format!("Invalid folder path: {}", e))?;
    let path_str = dir.to_string_lossy().to_string();
    let settings_path = get_settings_path(&app)?;
    let data = serde_json::json!({ "download_dir": path_str });
    fs::write(&settings_path, serde_json::to_string_pretty(&data).unwrap())
        .map_err(|e| e.to_string())?;
    Ok(path_str)
}

#[tauri::command]
async fn pick_download_location(app: AppHandle, save: Option<bool>) -> Result<Option<String>, String> {
    let current = get_downloads_dir(&app).ok();
    let picked = tauri::async_runtime::spawn_blocking(move || {
        let mut dialog = rfd::FileDialog::new().set_title("Choose Download Folder");
        if let Some(dir) = current {
            dialog = dialog.set_directory(dir);
        }
        dialog.pick_folder()
    })
    .await
    .map_err(|e| e.to_string())?;

    if let Some(folder) = picked {
        let path_str = folder.to_string_lossy().to_string();
        if save.unwrap_or(true) {
            let settings_path = get_settings_path(&app)?;
            let data = serde_json::json!({ "download_dir": path_str });
            fs::write(&settings_path, serde_json::to_string_pretty(&data).unwrap())
                .map_err(|e| e.to_string())?;
        }
        return Ok(Some(path_str));
    }
    Ok(None)
}

#[tauri::command]
fn open_downloads_folder(app: AppHandle) -> Result<(), String> {
    let dir = get_downloads_dir(&app)?;
    #[cfg(target_os = "windows")]
    {
        Command::new("explorer")
            .arg(&dir)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn reveal_in_folder(app: AppHandle, path: String) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let p = PathBuf::from(&path);
        if p.exists() {
            Command::new("explorer")
                .raw_arg(format!("/select,\"{}\"", p.to_string_lossy()))
                .spawn()
                .map_err(|e| e.to_string())?;
            return Ok(());
        }
    }
    open_downloads_folder(app)
}

fn collect_mp4s_in_dir(base_dir: &PathBuf, dir: &PathBuf, items: &mut Vec<DownloadedItem>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let folder_name = if dir == base_dir {
        String::new()
    } else {
        dir.file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_string()
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            continue;
        }
        if path.extension().and_then(|s| s.to_str()) == Some("mp4") {
            let filename = path
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("video.mp4")
                .to_string();
            if filename.ends_with(".part.mp4") {
                continue;
            }
            let size_bytes = entry.metadata().map(|m| m.len()).unwrap_or(0);
            let meta_path = path.with_extension("json");
            let (id, title, poster) = if meta_path.exists() {
                let raw = fs::read_to_string(&meta_path).unwrap_or_default();
                let v: serde_json::Value = serde_json::from_str(&raw).unwrap_or_default();
                (
                    v["id"].as_str().unwrap_or(&filename).to_string(),
                    v["title"].as_str().unwrap_or(&filename).to_string(),
                    v["poster"].as_str().unwrap_or("").to_string(),
                )
            } else {
                (filename.clone(), filename.clone(), String::new())
            };

            let poster_path = path.with_extension("jpg");
            let local_poster = if poster_path.exists() {
                poster_path.to_string_lossy().to_string()
            } else {
                String::new()
            };

            let sub_path = path.with_extension("vtt");
            let local_subtitle = if sub_path.exists() {
                sub_path.to_string_lossy().to_string()
            } else {
                String::new()
            };

            let effective_folder = if folder_name.is_empty() {
                title.clone()
            } else {
                folder_name.clone()
            };

            items.push(DownloadedItem {
                id,
                title,
                folder: effective_folder,
                poster,
                local_poster,
                local_subtitle,
                filename,
                path: path.to_string_lossy().to_string(),
                size_bytes,
            });
        }
    }
}

#[tauri::command]
fn list_downloads(app: AppHandle) -> Result<Vec<DownloadedItem>, String> {
    let dir = get_downloads_dir(&app)?;
    let mut items = Vec::new();
    collect_mp4s_in_dir(&dir, &dir, &mut items);
    for entry in fs::read_dir(&dir).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let path = entry.path();
        if path.is_dir() {
            collect_mp4s_in_dir(&dir, &path, &mut items);
        }
    }
    Ok(items)
}

#[tauri::command]
fn delete_download(app: AppHandle, filename: String, path: Option<String>) -> Result<(), String> {
    let dir = get_downloads_dir(&app)?;
    let mp4_path = match path {
        Some(p) if !p.is_empty() => PathBuf::from(p),
        _ => dir.join(&filename),
    };
    if mp4_path.exists() {
        fs::remove_file(&mp4_path).map_err(|e| e.to_string())?;
    }
    let meta_path = mp4_path.with_extension("json");
    if meta_path.exists() {
        let _ = fs::remove_file(&meta_path);
    }
    let poster_path = mp4_path.with_extension("jpg");
    if poster_path.exists() {
        let _ = fs::remove_file(&poster_path);
    }
    let sub_path = mp4_path.with_extension("vtt");
    if sub_path.exists() {
        let _ = fs::remove_file(&sub_path);
    }
    if let Some(parent) = mp4_path.parent() {
        if parent != dir {
            if let Ok(mut rd) = fs::read_dir(parent) {
                if rd.next().is_none() {
                    let _ = fs::remove_dir(parent);
                }
            }
        }
    }
    Ok(())
}

#[tauri::command]
async fn set_discord_rpc(
    app: AppHandle,
    client_id: String,
    details: String,
    status_text: String,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<discord::DiscordState>();
        discord::set_activity(&state, &client_id, &details, &status_text)?;
        Ok::<String, String>("Connected to Discord".into())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn clear_discord_rpc(app: AppHandle) {
    let _ = tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<discord::DiscordState>();
        discord::clear_activity(&state);
    })
    .await;
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let proxy_port = TcpListener::bind("127.0.0.1:0")
        .and_then(|l| l.local_addr())
        .map(|a| a.port())
        .unwrap_or(18765);

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(ProxyState(Mutex::new(None)))
        .manage(ProxyPortState(proxy_port))
        .manage(ActiveDownloads(Mutex::new(HashMap::new())))
        .manage(discord::DiscordState::new())
        .setup(move |app| {
            if let Ok(scraper_dir) = resolve_scraper_dir(app.handle()) {
                let node_bin = resolve_bin(app.handle(), "node.exe");
                let mut cmd = Command::new(&node_bin);
                cmd.arg("index.mjs")
                    .arg("proxy")
                    .arg(proxy_port.to_string())
                    .current_dir(scraper_dir)
                    .stdin(Stdio::piped())
                    .stdout(Stdio::null())
                    .stderr(Stdio::null());
                apply_no_window(&mut cmd);
                if let Ok(child) = cmd.spawn() {
                    let state = app.state::<ProxyState>();
                    *state.0.lock().unwrap() = Some(child);
                }
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::Destroyed = event {
                let d_state = window.state::<discord::DiscordState>();
                discord::clear_activity(&d_state);
                let state = window.state::<ProxyState>();
                if let Ok(mut guard) = state.0.lock() {
                    if let Some(mut child) = guard.take() {
                        let _ = child.kill();
                    }
                }
                let active = window.state::<ActiveDownloads>();
                if let Ok(mut map) = active.0.lock() {
                    for (_, (pid, part_path)) in map.drain() {
                        #[cfg(target_os = "windows")]
                        {
                            let mut cmd = Command::new("taskkill");
                            cmd.args(["/PID", &pid.to_string(), "/F", "/T"]);
                            apply_no_window(&mut cmd);
                            let _ = cmd.output();
                        }
                        let _ = fs::remove_file(part_path);
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_proxy_port,
            fetch_home_feed,
            fetch_recommendations,
            get_media_details,
            browse_catalog,
            list_episodes,
            extract_stream,
            download_video,
            cancel_download,
            get_download_location,
            set_download_location,
            pick_download_location,
            open_downloads_folder,
            reveal_in_folder,
            list_downloads,
            delete_download,
            set_discord_rpc,
            clear_discord_rpc
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
