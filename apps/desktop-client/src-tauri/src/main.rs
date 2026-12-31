#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod proxy_tunnel;

use proxy_tunnel::{ProxyManager, ProxyTunnelMessage};
use serde_json::Value;

#[tauri::command]
fn get_platform_info() -> &'static str {
    std::env::consts::OS
}

#[tauri::command]
fn get_app_version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}

#[derive(serde::Serialize)]
struct GatewayEnvironmentInfo {
    platform: &'static str,
    wireguard_cli_available: bool,
    wireguard_exe_path: Option<String>,
    nat_rollback_supported: bool,
    nat_forwarding_enabled: Option<bool>,
}

fn find_wireguard_binary() -> Option<String> {
    #[cfg(windows)]
    {
        let candidates = [
            r"C:\Program Files\WireGuard\wireguard.exe",
            r"C:\Program Files\WireGuard\wg.exe",
        ];
        for path in candidates {
            if std::path::Path::new(path).exists() {
                return Some(path.to_string());
            }
        }
        None
    }
    #[cfg(not(windows))]
    {
        let candidates = [
            "/opt/homebrew/bin/wg",
            "/usr/local/bin/wg",
            "/usr/bin/wg",
            "/Applications/WireGuard.app/Contents/MacOS/WireGuard",
        ];
        for path in candidates {
            if std::path::Path::new(path).exists() {
                return Some(path.to_string());
            }
        }
        None
    }
}

/// Read-only inspection of local WireGuard / NAT readiness.
/// Never mutates Windows routes, NAT, or firewall rules.
#[tauri::command]
fn get_gateway_environment() -> GatewayEnvironmentInfo {
    let wg_path = find_wireguard_binary();
    #[cfg(windows)]
    let forwarding = {
        std::process::Command::new("powershell")
            .args([
                "-NoProfile",
                "-Command",
                "(Get-NetIPInterface -AddressFamily IPv4 | Where-Object { $_.Forwarding -eq 'Enabled' } | Measure-Object).Count -gt 0",
            ])
            .output()
            .ok()
            .and_then(|out| {
                let s = String::from_utf8_lossy(&out.stdout).trim().to_lowercase();
                if s == "true" {
                    Some(true)
                } else if s == "false" {
                    Some(false)
                } else {
                    None
                }
            })
    };
    #[cfg(not(windows))]
    let forwarding: Option<bool> = None;

    GatewayEnvironmentInfo {
        platform: std::env::consts::OS,
        wireguard_cli_available: wg_path.is_some(),
        wireguard_exe_path: wg_path,
        nat_rollback_supported: cfg!(windows),
        nat_forwarding_enabled: forwarding,
    }
}

/// Executes an HTTP/HTTPS GET from the Taipei host using the OS `curl` binary
/// for WebRTC DataChannel egress testing. Blocks loopback and private LAN hosts.
#[tauri::command]
fn fetch_egress_url(url: String) -> Result<String, String> {
    let trimmed = url.trim();
    if !(trimmed.starts_with("https://") || trimmed.starts_with("http://")) {
        return Err("Only http:// or https:// URLs are allowed".to_string());
    }
    let without_scheme = trimmed
        .strip_prefix("https://")
        .or_else(|| trimmed.strip_prefix("http://"))
        .unwrap_or(trimmed);
    let host = without_scheme
        .split(['/', '?', '#', ':'])
        .next()
        .unwrap_or("")
        .to_lowercase();
    let forbidden = host.is_empty()
        || host == "localhost"
        || host.starts_with("127.")
        || host.starts_with("10.")
        || host.starts_with("192.168.")
        || host.starts_with("169.254.")
        || host.starts_with("0.")
        || host == "::1";
    if forbidden {
        return Err("Blocked private or loopback destination".to_string());
    }

    let curl_bin = if cfg!(windows) { "curl.exe" } else { "curl" };
    let output = std::process::Command::new(curl_bin)
        .args([
            "-sS",
            "-L",
            "--max-time",
            "10",
            "--max-filesize",
            "65536",
            "-w",
            "\n__TWLINK_STATUS__:%{http_code}",
            trimmed,
        ])
        .output()
        .map_err(|e| format!("failed to execute {curl_bin}: {e}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            "request failed".to_string()
        } else {
            stderr
        });
    }

    let text = String::from_utf8_lossy(&output.stdout).to_string();
    // Cap returned body to 16 KB so DataChannel messages stay small and fast.
    if text.len() > 16_384 {
        Ok(text.chars().take(16_384).collect())
    } else {
        Ok(text)
    }
}

/// Generates a redacted WireGuard configuration template summary for validation.
/// Private keys must never be logged or returned in plaintext diagnostics.
#[tauri::command]
fn preview_gateway_template(mode: String, allowed_ips: Vec<String>, mtu: u16) -> Result<String, String> {
    if allowed_ips.is_empty() {
        return Err("allowed_ips must not be empty".to_string());
    }
    if !(576..=1500).contains(&mtu) {
        return Err("mtu must be between 576 and 1500".to_string());
    }
    let summary = format!(
        "[Interface]\n# PrivateKey = [STORED_LOCALLY_IN_OS_KEYCHAIN_OR_DPAPI]\nAddress = 10.99.0.2/24\nMTU = {mtu}\nDNS = 1.1.1.1, 8.8.8.8\n\n[Peer]\n# Mode = {mode}\n# PublicKey = <TAIPEI_HOST_WG_PUBLIC_KEY>\n# Endpoint = <RELAY_OR_PUBLIC_IP>:51820\nAllowedIPs = {}\nPersistentKeepalive = 25",
        allowed_ips.join(", ")
    );
    Ok(summary)
}

/// Injects an authorized remote input event (pointer move/click, wheel, keyboard)
/// into the Taipei Windows desktop. Explicitly rejects clipboard_sync and
/// file_transfer_offer while those high-risk capabilities remain disabled.
#[tauri::command]
fn inject_remote_input(event_json: String) -> Result<bool, String> {
    let event: Value =
        serde_json::from_str(&event_json).map_err(|e| format!("invalid input JSON: {e}"))?;
    let event_type = event
        .get("type")
        .and_then(Value::as_str)
        .ok_or_else(|| "missing event type".to_string())?;

    match event_type {
        "clipboard_sync" | "file_transfer_offer" => {
            return Err(format!("capability disabled by security policy: {event_type}"));
        }
        "pointer_move" | "pointer_button" | "wheel" | "key" => {}
        other => return Err(format!("unsupported input event type: {other}")),
    }

    #[cfg(windows)]
    {
        windows_input::inject(&event)?;
        return Ok(true);
    }

    #[cfg(not(windows))]
    {
        let _ = event;
        Ok(false)
    }
}

#[cfg(windows)]
mod windows_input {
    use serde_json::Value;

    const SM_CXSCREEN: i32 = 0;
    const SM_CYSCREEN: i32 = 1;

    const MOUSEEVENTF_LEFTDOWN: u32 = 0x0002;
    const MOUSEEVENTF_LEFTUP: u32 = 0x0004;
    const MOUSEEVENTF_RIGHTDOWN: u32 = 0x0008;
    const MOUSEEVENTF_RIGHTUP: u32 = 0x0010;
    const MOUSEEVENTF_MIDDLEDOWN: u32 = 0x0020;
    const MOUSEEVENTF_MIDDLEUP: u32 = 0x0040;
    const MOUSEEVENTF_WHEEL: u32 = 0x0800;

    const KEYEVENTF_KEYUP: u32 = 0x0002;

    #[link(name = "user32")]
    extern "system" {
        fn GetSystemMetrics(index: i32) -> i32;
        fn SetCursorPos(x: i32, y: i32) -> i32;
        fn mouse_event(dw_flags: u32, dx: u32, dy: u32, dw_data: i32, dw_extra_info: usize);
        fn keybd_event(b_vk: u8, b_scan: u8, dw_flags: u32, dw_extra_info: usize);
    }

    fn map_norm_to_screen(norm_x: f64, norm_y: f64) -> (i32, i32) {
        let width = unsafe { GetSystemMetrics(SM_CXSCREEN) }.max(1) as f64;
        let height = unsafe { GetSystemMetrics(SM_CYSCREEN) }.max(1) as f64;
        let cx = norm_x.clamp(0.0, 1.0);
        let cy = norm_y.clamp(0.0, 1.0);
        (
            (cx * (width - 1.0)).round() as i32,
            (cy * (height - 1.0)).round() as i32,
        )
    }

    fn map_code_to_vk(code: &str) -> Option<u8> {
        // Common DOM KeyboardEvent.code mappings to Win32 Virtual-Key codes.
        if let Some(letter) = code.strip_prefix("Key") {
            let b = letter.as_bytes();
            if b.len() == 1 && b[0].is_ascii_uppercase() {
                return Some(b[0]);
            }
        }
        if let Some(digit) = code.strip_prefix("Digit") {
            let b = digit.as_bytes();
            if b.len() == 1 && b[0].is_ascii_digit() {
                return Some(b[0]);
            }
        }
        match code {
            "Enter" | "NumpadEnter" => Some(0x0D),
            "Backspace" => Some(0x08),
            "Tab" => Some(0x09),
            "Escape" => Some(0x1B),
            "Space" => Some(0x20),
            "ArrowLeft" => Some(0x25),
            "ArrowUp" => Some(0x26),
            "ArrowRight" => Some(0x27),
            "ArrowDown" => Some(0x28),
            "Delete" => Some(0x2E),
            "Home" => Some(0x24),
            "End" => Some(0x23),
            "PageUp" => Some(0x21),
            "PageDown" => Some(0x22),
            "ShiftLeft" | "ShiftRight" => Some(0x10),
            "ControlLeft" | "ControlRight" => Some(0x11),
            "AltLeft" | "AltRight" => Some(0x12),
            "MetaLeft" | "MetaRight" => Some(0x5B),
            "Minus" => Some(0xBD),
            "Equal" => Some(0xBB),
            "Comma" => Some(0xBC),
            "Period" => Some(0xBE),
            "Slash" => Some(0xBF),
            "Semicolon" => Some(0xBA),
            "Quote" => Some(0xDE),
            "BracketLeft" => Some(0xDB),
            "BracketRight" => Some(0xDD),
            "Backslash" => Some(0xDC),
            "Backquote" => Some(0xC0),
            _ => None,
        }
    }

    pub fn inject(event: &Value) -> Result<(), String> {
        let kind = event.get("type").and_then(Value::as_str).unwrap_or("");
        match kind {
            "pointer_move" => {
                let nx = event.get("normX").and_then(Value::as_f64).unwrap_or(0.0);
                let ny = event.get("normY").and_then(Value::as_f64).unwrap_or(0.0);
                let (x, y) = map_norm_to_screen(nx, ny);
                unsafe {
                    SetCursorPos(x, y);
                }
            }
            "pointer_button" => {
                let nx = event.get("normX").and_then(Value::as_f64).unwrap_or(0.0);
                let ny = event.get("normY").and_then(Value::as_f64).unwrap_or(0.0);
                let button = event.get("button").and_then(Value::as_str).unwrap_or("left");
                let pressed = event.get("pressed").and_then(Value::as_bool).unwrap_or(false);
                let (x, y) = map_norm_to_screen(nx, ny);
                let flag = match (button, pressed) {
                    ("left", true) => MOUSEEVENTF_LEFTDOWN,
                    ("left", false) => MOUSEEVENTF_LEFTUP,
                    ("right", true) => MOUSEEVENTF_RIGHTDOWN,
                    ("right", false) => MOUSEEVENTF_RIGHTUP,
                    ("middle", true) => MOUSEEVENTF_MIDDLEDOWN,
                    ("middle", false) => MOUSEEVENTF_MIDDLEUP,
                    _ => return Err(format!("unknown mouse button: {button}")),
                };
                unsafe {
                    SetCursorPos(x, y);
                    mouse_event(flag, 0, 0, 0, 0);
                }
            }
            "wheel" => {
                let dy = event.get("deltaY").and_then(Value::as_f64).unwrap_or(0.0);
                // Invert browser deltaY to match Win32 WHEEL_DELTA sign (120 per notch).
                let wheel_delta = (-dy).clamp(-2400.0, 2400.0).round() as i32;
                unsafe {
                    mouse_event(MOUSEEVENTF_WHEEL, 0, 0, wheel_delta, 0);
                }
            }
            "key" => {
                let code = event.get("code").and_then(Value::as_str).unwrap_or("");
                let pressed = event.get("pressed").and_then(Value::as_bool).unwrap_or(false);
                if let Some(vk) = map_code_to_vk(code) {
                    let flags = if pressed { 0 } else { KEYEVENTF_KEYUP };
                    unsafe {
                        keybd_event(vk, 0, flags, 0);
                    }
                }
            }
            _ => {}
        }
        Ok(())
    }
}

#[tauri::command]
fn start_local_proxy(state: tauri::State<'_, ProxyManager>, port: u16) -> Result<u16, String> {
    state.start_local_proxy(port)
}

#[tauri::command]
fn stop_local_proxy(state: tauri::State<'_, ProxyManager>) {
    state.stop_local_proxy();
}

#[tauri::command]
fn drain_proxy_tx(state: tauri::State<'_, ProxyManager>) -> Vec<ProxyTunnelMessage> {
    state.drain_proxy_tx()
}

#[tauri::command]
fn drain_host_tx(state: tauri::State<'_, ProxyManager>) -> Vec<ProxyTunnelMessage> {
    state.drain_host_tx()
}

#[tauri::command]
fn proxy_stream_opened(state: tauri::State<'_, ProxyManager>, id: String) -> Result<(), String> {
    state.client_stream_opened(&id)
}

#[tauri::command]
fn proxy_push_data(
    state: tauri::State<'_, ProxyManager>,
    id: String,
    data_b64: String,
) -> Result<(), String> {
    state.client_push_data(&id, &data_b64)
}

#[tauri::command]
fn proxy_close_stream(state: tauri::State<'_, ProxyManager>, id: String) {
    state.client_close_stream(&id);
}

#[tauri::command]
fn host_tcp_open(
    state: tauri::State<'_, ProxyManager>,
    id: String,
    host: String,
    port: u16,
) -> Result<(), String> {
    state.host_tcp_open(id, host, port)
}

#[tauri::command]
fn host_tcp_write(
    state: tauri::State<'_, ProxyManager>,
    id: String,
    data_b64: String,
) -> Result<(), String> {
    state.host_tcp_write(&id, &data_b64)
}

#[tauri::command]
fn host_tcp_close(state: tauri::State<'_, ProxyManager>, id: String) {
    state.host_tcp_close(&id);
}

fn main() {
    #[cfg(windows)]
    {
        // Prevent WebView2 from throttling timers, WebRTC, or getDisplayMedia
        // when the Taipei host window is minimized or occluded by other apps.
        const ANTI_THROTTLE_FLAGS: &str = "--disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows";
        let current = std::env::var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").unwrap_or_default();
        if !current.contains("disable-background-timer-throttling") {
            let next = if current.trim().is_empty() {
                ANTI_THROTTLE_FLAGS.to_string()
            } else {
                format!("{} {}", current.trim(), ANTI_THROTTLE_FLAGS)
            };
            std::env::set_var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", next);
        }
    }

    tauri::Builder::default()
        .manage(ProxyManager::default())
        .invoke_handler(tauri::generate_handler![
            get_platform_info,
            get_app_version,
            get_gateway_environment,
            preview_gateway_template,
            fetch_egress_url,
            inject_remote_input,
            start_local_proxy,
            stop_local_proxy,
            drain_proxy_tx,
            drain_host_tx,
            proxy_stream_opened,
            proxy_push_data,
            proxy_close_stream,
            host_tcp_open,
            host_tcp_write,
            host_tcp_close
        ])
        .run(tauri::generate_context!())
        .expect("error while running TaiwanLink desktop application");
}
