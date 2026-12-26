use serde_json::json;
use std::fs::{File, OpenOptions};
use std::io::{Read, Write};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

pub struct DiscordState {
    pub pipe: Mutex<Option<File>>,
    pub client_id: Mutex<String>,
}

impl DiscordState {
    pub fn new() -> Self {
        Self {
            pipe: Mutex::new(None),
            client_id: Mutex::new(String::new()),
        }
    }
}

fn write_frame(file: &mut File, opcode: u32, payload: &serde_json::Value) -> Result<(), String> {
    let body = serde_json::to_vec(payload).map_err(|e| e.to_string())?;
    let mut buf = Vec::with_capacity(8 + body.len());
    buf.extend_from_slice(&opcode.to_le_bytes());
    buf.extend_from_slice(&(body.len() as u32).to_le_bytes());
    buf.extend_from_slice(&body);
    file.write_all(&buf).map_err(|e| e.to_string())?;
    file.flush().map_err(|e| e.to_string())
}

fn read_frame(file: &mut File) -> Result<(u32, serde_json::Value), String> {
    let mut header = [0u8; 8];
    file.read_exact(&mut header).map_err(|e| e.to_string())?;
    let opcode = u32::from_le_bytes([header[0], header[1], header[2], header[3]]);
    let length = u32::from_le_bytes([header[4], header[5], header[6], header[7]]) as usize;
    if length > 1_048_576 {
        return Err("Invalid IPC frame length".into());
    }
    let mut body = vec![0u8; length];
    file.read_exact(&mut body).map_err(|e| e.to_string())?;
    let json = serde_json::from_slice(&body).map_err(|e| e.to_string())?;
    Ok((opcode, json))
}

#[cfg(target_os = "windows")]
fn open_discord_pipe() -> Option<File> {
    for i in 0..10 {
        let path = format!(r"\\.\pipe\discord-ipc-{}", i);
        if let Ok(file) = OpenOptions::new().read(true).write(true).open(&path) {
            return Some(file);
        }
    }
    None
}

#[cfg(not(target_os = "windows"))]
fn open_discord_pipe() -> Option<File> {
    None
}

fn ensure_connected(state: &DiscordState, client_id: &str) -> Result<(), String> {
    let mut pipe_guard = state.pipe.lock().map_err(|_| "Discord mutex poisoned")?;
    let mut id_guard = state.client_id.lock().map_err(|_| "Discord mutex poisoned")?;

    if pipe_guard.is_some() && id_guard.as_str() == client_id {
        return Ok(());
    }

    *pipe_guard = None;
    let mut file = open_discord_pipe().ok_or_else(|| "Discord desktop app is not running".to_string())?;

    let handshake = json!({
        "v": 1,
        "client_id": client_id,
    });
    write_frame(&mut file, 0, &handshake)?;
    let (_op, reply) = read_frame(&mut file)?;
    if reply.get("evt").and_then(|v| v.as_str()) == Some("ERROR") {
        let msg = reply
            .get("data")
            .and_then(|d| d.get("message"))
            .and_then(|m| m.as_str())
            .unwrap_or("Discord handshake rejected (check Client ID)");
        return Err(msg.to_string());
    }

    *id_guard = client_id.to_string();
    *pipe_guard = Some(file);
    Ok(())
}

pub fn set_activity(
    state: &DiscordState,
    client_id: &str,
    details: &str,
    status_text: &str,
) -> Result<(), String> {
    let trimmed_id = client_id.trim();
    if trimmed_id.is_empty() {
        return Err("Client ID is required".into());
    }

    ensure_connected(state, trimmed_id)?;

    let pid = std::process::id();
    let now_sec = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let nonce = format!("fd-{}", now_sec);

    let payload = json!({
        "cmd": "SET_ACTIVITY",
        "args": {
            "pid": pid,
            "activity": {
                "details": details,
                "state": status_text,
                "timestamps": {
                    "start": now_sec
                }
            }
        },
        "nonce": nonce,
    });

    let mut pipe_guard = state.pipe.lock().map_err(|_| "Discord mutex poisoned")?;
    if let Some(file) = pipe_guard.as_mut() {
        if let Err(err) = write_frame(file, 1, &payload).and_then(|_| read_frame(file).map(|_| ())) {
            *pipe_guard = None;
            return Err(err);
        }
        return Ok(());
    }
    Err("Discord pipe closed".into())
}

pub fn clear_activity(state: &DiscordState) {
    let mut pipe_guard = match state.pipe.lock() {
        Ok(g) => g,
        Err(_) => return,
    };
    if let Some(file) = pipe_guard.as_mut() {
        let payload = json!({
            "cmd": "SET_ACTIVITY",
            "args": {
                "pid": std::process::id(),
                "activity": serde_json::Value::Null
            },
            "nonce": "fd-clear",
        });
        if write_frame(file, 1, &payload).is_err() {
            *pipe_guard = None;
        } else {
            let _ = read_frame(file);
        }
    }
}
