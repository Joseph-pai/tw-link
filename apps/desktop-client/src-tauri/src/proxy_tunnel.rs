//! Zero-dependency local HTTP/HTTPS CONNECT proxy tunnel over WebRTC DataChannel.
//!
//! Controller side (Shanghai):
//!   - Listens on `127.0.0.1:{port}` (default `10808`).
//!   - Accepts HTTP `CONNECT host:port` (for HTTPS) and plain HTTP proxy requests.
//!   - Enqueues outgoing `ProxyTunnelMessage` items polled by the WebView via `drain_proxy_tx`.
//!
//! Host side (Taipei Windows):
//!   - Receives `tcp_open` / `tcp_data` / `tcp_close` via Tauri commands.
//!   - Strictly blocks loopback and private LAN destinations (SSRF guard).
//!   - Enqueues outgoing `ProxyTunnelMessage` items polled by the WebView via `drain_host_tx`.

use serde::Serialize;
use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::{Shutdown, TcpListener, TcpStream, ToSocketAddrs};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

const READ_CHUNK_SIZE: usize = 8_192;
const MAX_QUEUE_LEN: usize = 4_096;

#[derive(Clone, Serialize)]
pub struct ProxyTunnelMessage {
    #[serde(rename = "type")]
    pub msg_type: String,
    pub id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub host: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub port: Option<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data_b64: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

struct ClientStreamState {
    writer: TcpStream,
    is_connect: bool,
}

#[derive(Default)]
pub struct ProxyManager {
    running: Arc<AtomicBool>,
    next_id: Arc<AtomicU64>,
    active_port: Mutex<Option<u16>>,
    // Controller-side browser sockets
    client_streams: Arc<Mutex<HashMap<String, ClientStreamState>>>,
    proxy_tx_queue: Arc<Mutex<Vec<ProxyTunnelMessage>>>,
    // Host-side outbound target sockets
    host_streams: Arc<Mutex<HashMap<String, TcpStream>>>,
    // Buffer early tcp_data arriving before host TCP connect finishes
    host_pending: Arc<Mutex<HashMap<String, Vec<Vec<u8>>>>>,
    host_tx_queue: Arc<Mutex<Vec<ProxyTunnelMessage>>>,
}

fn push_bounded(queue: &Arc<Mutex<Vec<ProxyTunnelMessage>>>, msg: ProxyTunnelMessage) {
    loop {
        let mut q = queue.lock().unwrap_or_else(|e| e.into_inner());
        if q.len() < MAX_QUEUE_LEN {
            q.push(msg);
            return;
        }
        drop(q);
        // Backpressure instead of dropping TCP bytes (dropping corrupts TLS/HTTP2 framing).
        thread::sleep(Duration::from_millis(5));
    }
}

impl ProxyManager {
    pub fn start_local_proxy(&self, port: u16) -> Result<u16, String> {
        if port < 1024 {
            return Err("請使用 1024 以上的連接埠（預設 10808）".to_string());
        }
        if self.running.load(Ordering::SeqCst) {
            if let Some(p) = *self.active_port.lock().unwrap_or_else(|e| e.into_inner()) {
                return Ok(p);
            }
        }

        let listener = TcpListener::bind(("127.0.0.1", port))
            .map_err(|e| format!("無法啟動本機代理 127.0.0.1:{port}：{e}"))?;
        listener
            .set_nonblocking(true)
            .map_err(|e| format!("set_nonblocking failed: {e}"))?;

        self.running.store(true, Ordering::SeqCst);
        *self.active_port.lock().unwrap_or_else(|e| e.into_inner()) = Some(port);

        let running = self.running.clone();
        let client_streams = self.client_streams.clone();
        let proxy_tx_queue = self.proxy_tx_queue.clone();
        let next_counter = self.next_id.clone();

        thread::spawn(move || {
            while running.load(Ordering::SeqCst) {
                match listener.accept() {
                    Ok((stream, _addr)) => {
                        let _ = stream.set_nonblocking(false);
                        let _ = stream.set_read_timeout(Some(Duration::from_secs(120)));
                        let id_num = next_counter.fetch_add(1, Ordering::SeqCst) + 1;
                        let stream_id = format!("st-{id_num}");
                        let streams_clone = client_streams.clone();
                        let tx_clone = proxy_tx_queue.clone();
                        thread::spawn(move || {
                            handle_browser_connection(tx_clone, streams_clone, stream_id, stream);
                        });
                    }
                    Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                        thread::sleep(Duration::from_millis(25));
                    }
                    Err(_) => {
                        thread::sleep(Duration::from_millis(50));
                    }
                }
            }
        });

        Ok(port)
    }

    pub fn stop_local_proxy(&self) {
        self.running.store(false, Ordering::SeqCst);
        *self.active_port.lock().unwrap_or_else(|e| e.into_inner()) = None;
        let mut map = self.client_streams.lock().unwrap_or_else(|e| e.into_inner());
        for (_, state) in map.drain() {
            let _ = state.writer.shutdown(Shutdown::Write);
        }
        self.proxy_tx_queue
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clear();
    }

    pub fn drain_proxy_tx(&self) -> Vec<ProxyTunnelMessage> {
        let mut q = self.proxy_tx_queue.lock().unwrap_or_else(|e| e.into_inner());
        std::mem::take(&mut *q)
    }

    pub fn drain_host_tx(&self) -> Vec<ProxyTunnelMessage> {
        let mut q = self.host_tx_queue.lock().unwrap_or_else(|e| e.into_inner());
        std::mem::take(&mut *q)
    }

    pub fn client_stream_opened(&self, id: &str) -> Result<(), String> {
        let mut map = self.client_streams.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(state) = map.get_mut(id) {
            if state.is_connect {
                let _ = state
                    .writer
                    .write_all(b"HTTP/1.1 200 Connection Established\r\n\r\n");
                let _ = state.writer.flush();
            }
        }
        Ok(())
    }

    pub fn client_push_data(&self, id: &str, data_b64: &str) -> Result<(), String> {
        let bytes = base64_decode(data_b64)?;
        let mut map = self.client_streams.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(state) = map.get_mut(id) {
            let _ = state.writer.write_all(&bytes);
            let _ = state.writer.flush();
        }
        Ok(())
    }

    pub fn client_close_stream(&self, id: &str) {
        let mut map = self.client_streams.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(state) = map.remove(id) {
            let _ = state.writer.shutdown(Shutdown::Write);
        }
    }

    pub fn host_tcp_open(&self, id: String, host: String, port: u16) -> Result<(), String> {
        if is_forbidden_host(&host) {
            push_bounded(
                &self.host_tx_queue,
                ProxyTunnelMessage {
                    msg_type: "tcp_close".to_string(),
                    id,
                    host: None,
                    port: None,
                    data_b64: None,
                    error: Some("Blocked private or loopback destination".to_string()),
                },
            );
            return Err("Blocked private or loopback destination".to_string());
        }

        // Mark stream as pending so early tcp_data packets are buffered until connect finishes.
        self.host_pending
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(id.clone(), Vec::new());

        let host_streams = self.host_streams.clone();
        let host_pending = self.host_pending.clone();
        let host_tx = self.host_tx_queue.clone();

        thread::spawn(move || {
            let addr_str = format!("{host}:{port}");
            let mut resolved_addrs: Vec<_> = match addr_str.to_socket_addrs() {
                Ok(it) => it.collect(),
                Err(e) => {
                    host_pending.lock().unwrap_or_else(|e| e.into_inner()).remove(&id);
                    push_bounded(
                        &host_tx,
                        ProxyTunnelMessage {
                            msg_type: "tcp_close".to_string(),
                            id,
                            host: None,
                            port: None,
                            data_b64: None,
                            error: Some(format!("DNS resolve failed: {e}")),
                        },
                    );
                    return;
                }
            };
            // Prefer IPv4 first to avoid failures on hosts without IPv6 routing.
            resolved_addrs.sort_by_key(|a| if a.is_ipv4() { 0 } else { 1 });
            if resolved_addrs.is_empty() {
                host_pending.lock().unwrap_or_else(|e| e.into_inner()).remove(&id);
                push_bounded(
                    &host_tx,
                    ProxyTunnelMessage {
                        msg_type: "tcp_close".to_string(),
                        id,
                        host: None,
                        port: None,
                        data_b64: None,
                        error: Some("No address resolved".to_string()),
                    },
                );
                return;
            }

            let mut connected = None;
            let mut last_err = String::new();
            for sock_addr in resolved_addrs.iter().take(4) {
                match TcpStream::connect_timeout(sock_addr, Duration::from_secs(8)) {
                    Ok(s) => {
                        connected = Some(s);
                        break;
                    }
                    Err(e) => {
                        last_err = format!("{sock_addr}: {e}");
                    }
                }
            }
            let mut stream = match connected {
                Some(s) => s,
                None => {
                    host_pending.lock().unwrap_or_else(|e| e.into_inner()).remove(&id);
                    push_bounded(
                        &host_tx,
                        ProxyTunnelMessage {
                            msg_type: "tcp_close".to_string(),
                            id,
                            host: None,
                            port: None,
                            data_b64: None,
                            error: Some(format!("Connect failed: {last_err}")),
                        },
                    );
                    return;
                }
            };

            let _ = stream.set_read_timeout(Some(Duration::from_secs(120)));
            let mut reader = match stream.try_clone() {
                Ok(r) => r,
                Err(_) => {
                    host_pending.lock().unwrap_or_else(|e| e.into_inner()).remove(&id);
                    return;
                }
            };

            // Flush any buffered early packets before accepting new direct writes.
            let pending_chunks = host_pending
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .remove(&id)
                .unwrap_or_default();
            for chunk in pending_chunks {
                if stream.write_all(&chunk).is_err() {
                    let _ = stream.shutdown(Shutdown::Both);
                    push_bounded(
                        &host_tx,
                        ProxyTunnelMessage {
                            msg_type: "tcp_close".to_string(),
                            id,
                            host: None,
                            port: None,
                            data_b64: None,
                            error: Some("Failed writing buffered request".to_string()),
                        },
                    );
                    return;
                }
            }
            let _ = stream.flush();

            host_streams
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .insert(id.clone(), stream);

            push_bounded(
                &host_tx,
                ProxyTunnelMessage {
                    msg_type: "tcp_opened".to_string(),
                    id: id.clone(),
                    host: None,
                    port: None,
                    data_b64: None,
                    error: None,
                },
            );

            let mut buf = vec![0u8; READ_CHUNK_SIZE];
            let mut close_err: Option<String> = None;
            loop {
                match reader.read(&mut buf) {
                    Ok(0) => break,
                    Ok(n) => {
                        push_bounded(
                            &host_tx,
                            ProxyTunnelMessage {
                                msg_type: "tcp_data".to_string(),
                                id: id.clone(),
                                host: None,
                                port: None,
                                data_b64: Some(base64_encode(&buf[..n])),
                                error: None,
                            },
                        );
                    }
                    Err(e) => {
                        close_err = Some(format!("host read error: {e}"));
                        break;
                    }
                }
            }

            host_streams
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .remove(&id);

            push_bounded(
                &host_tx,
                ProxyTunnelMessage {
                    msg_type: "tcp_close".to_string(),
                    id,
                    host: None,
                    port: None,
                    data_b64: None,
                    error: close_err,
                },
            );
        });

        Ok(())
    }

    pub fn host_tcp_write(&self, id: &str, data_b64: &str) -> Result<(), String> {
        let bytes = base64_decode(data_b64)?;
        if let Some(stream) = self
            .host_streams
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get_mut(id)
        {
            let _ = stream.write_all(&bytes);
            let _ = stream.flush();
            return Ok(());
        }
        if let Some(buf) = self
            .host_pending
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get_mut(id)
        {
            buf.push(bytes);
        }
        Ok(())
    }

    pub fn host_tcp_close(&self, id: &str) {
        self.host_pending
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(id);
        let mut map = self.host_streams.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(stream) = map.remove(id) {
            let _ = stream.shutdown(Shutdown::Write);
        }
    }
}

fn handle_browser_connection(
    tx_queue: Arc<Mutex<Vec<ProxyTunnelMessage>>>,
    client_streams: Arc<Mutex<HashMap<String, ClientStreamState>>>,
    id: String,
    mut reader: TcpStream,
) {
    let mut header_buf = vec![0u8; 8192];
    let n = match reader.read(&mut header_buf) {
        Ok(n) if n > 0 => n,
        _ => return,
    };
    let req_bytes = &header_buf[..n];
    let req_text = String::from_utf8_lossy(req_bytes);
    let first_line = req_text.lines().next().unwrap_or("");
    let mut parts = first_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let target = parts.next().unwrap_or("");

    let (is_connect, host, port, initial_payload) = if method.eq_ignore_ascii_case("CONNECT") {
        let (h, p) = match parse_host_port(target, 443) {
            Some(hp) => hp,
            None => return,
        };
        (true, h, p, None)
    } else if target.starts_with("http://") {
        let without = target.strip_prefix("http://").unwrap_or(target);
        let host_port_part = without.split('/').next().unwrap_or("");
        let (h, p) = match parse_host_port(host_port_part, 80) {
            Some(hp) => hp,
            None => return,
        };
        // Rewrite absolute-form URL to origin-form for direct upstream request.
        let path_part = without.find('/').map(|idx| &without[idx..]).unwrap_or("/");
        let rewritten = req_text.replacen(target, path_part, 1);
        (false, h, p, Some(rewritten.into_bytes()))
    } else {
        return;
    };

    if is_forbidden_host(&host) {
        let _ = reader.write_all(b"HTTP/1.1 403 Forbidden\r\n\r\nBlocked private destination");
        return;
    }

    let writer = match reader.try_clone() {
        Ok(w) => w,
        Err(_) => return,
    };

    client_streams.lock().unwrap_or_else(|e| e.into_inner()).insert(
        id.clone(),
        ClientStreamState { writer, is_connect },
    );

    push_bounded(
        &tx_queue,
        ProxyTunnelMessage {
            msg_type: "tcp_open".to_string(),
            id: id.clone(),
            host: Some(host),
            port: Some(port),
            data_b64: None,
            error: None,
        },
    );

    if let Some(first) = initial_payload {
        push_bounded(
            &tx_queue,
            ProxyTunnelMessage {
                msg_type: "tcp_data".to_string(),
                id: id.clone(),
                host: None,
                port: None,
                data_b64: Some(base64_encode(&first)),
                error: None,
            },
        );
    }

    let mut buf = vec![0u8; READ_CHUNK_SIZE];
    loop {
        match reader.read(&mut buf) {
            Ok(0) => break,
            Ok(read_n) => {
                push_bounded(
                    &tx_queue,
                    ProxyTunnelMessage {
                        msg_type: "tcp_data".to_string(),
                        id: id.clone(),
                        host: None,
                        port: None,
                        data_b64: Some(base64_encode(&buf[..read_n])),
                        error: None,
                    },
                );
            }
            Err(_) => break,
        }
    }

    client_streams
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .remove(&id);

    push_bounded(
        &tx_queue,
        ProxyTunnelMessage {
            msg_type: "tcp_close".to_string(),
            id,
            host: None,
            port: None,
            data_b64: None,
            error: None,
        },
    );
}

fn parse_host_port(input: &str, default_port: u16) -> Option<(String, u16)> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Some((h, p_str)) = trimmed.rsplit_once(':') {
        if let Ok(port) = p_str.parse::<u16>() {
            return Some((h.trim_matches(['[', ']']).to_string(), port));
        }
    }
    Some((trimmed.trim_matches(['[', ']']).to_string(), default_port))
}

fn is_forbidden_host(host: &str) -> bool {
    let h = host.trim().to_lowercase();
    h.is_empty()
        || h == "localhost"
        || h == "::1"
        || h.starts_with("127.")
        || h.starts_with("10.")
        || h.starts_with("192.168.")
        || h.starts_with("169.254.")
        || h.starts_with("0.")
        || is_172_private(&h)
}

fn is_172_private(host: &str) -> bool {
    if let Some(rest) = host.strip_prefix("172.") {
        if let Some(second) = rest.split('.').next() {
            if let Ok(num) = second.parse::<u8>() {
                return (16..=31).contains(&num);
            }
        }
    }
    false
}

const B64_TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

fn base64_encode(input: &[u8]) -> String {
    let mut out = String::with_capacity((input.len() + 2) / 3 * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(B64_TABLE[((triple >> 18) & 0x3F) as usize] as char);
        out.push(B64_TABLE[((triple >> 12) & 0x3F) as usize] as char);
        out.push(if chunk.len() > 1 {
            B64_TABLE[((triple >> 6) & 0x3F) as usize] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            B64_TABLE[(triple & 0x3F) as usize] as char
        } else {
            '='
        });
    }
    out
}

fn b64_val(c: u8) -> Option<u32> {
    match c {
        b'A'..=b'Z' => Some((c - b'A') as u32),
        b'a'..=b'z' => Some((c - b'a' + 26) as u32),
        b'0'..=b'9' => Some((c - b'0' + 52) as u32),
        b'+' => Some(62),
        b'/' => Some(63),
        _ => None,
    }
}

fn base64_decode(input: &str) -> Result<Vec<u8>, String> {
    let bytes: Vec<u8> = input
        .bytes()
        .filter(|b| !b.is_ascii_whitespace())
        .collect();
    if bytes.len() % 4 != 0 {
        return Err("invalid base64 length".to_string());
    }
    let mut out = Vec::with_capacity(bytes.len() / 4 * 3);
    for chunk in bytes.chunks(4) {
        let v0 = b64_val(chunk[0]).ok_or("invalid base64 char")?;
        let v1 = b64_val(chunk[1]).ok_or("invalid base64 char")?;
        let p2 = chunk[2] == b'=';
        let p3 = chunk[3] == b'=';
        let v2 = if p2 {
            0
        } else {
            b64_val(chunk[2]).ok_or("invalid base64 char")?
        };
        let v3 = if p3 {
            0
        } else {
            b64_val(chunk[3]).ok_or("invalid base64 char")?
        };
        let triple = (v0 << 18) | (v1 << 12) | (v2 << 6) | v3;
        out.push(((triple >> 16) & 0xFF) as u8);
        if !p2 {
            out.push(((triple >> 8) & 0xFF) as u8);
        }
        if !p3 {
            out.push((triple & 0xFF) as u8);
        }
    }
    Ok(out)
}
