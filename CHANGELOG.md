# Changelog

All notable changes to **TaiwanLink (TW-SH)** are documented in this file.

## [v0.8.0] - 2026-12-31

### Changed & Fixed
- **95%+ reduction in Netlify Functions usage (on-demand DB sync)**:
  - Replaced continuous 3-second polling (`heartbeat` + `/api/devices` + `/api/hosts/available`) with a single merged `POST /api/devices/:id/heartbeat` returning `pairing`, `active_sessions`, `peer_device`, and `available_hosts`.
  - Controller runs **0 automatic background heartbeat polls** (syncs on startup, manual connect, or **「連線測試」**). Host sends a low-frequency heartbeat every **2 minutes** and marks itself `OFFLINE` on window close/logout via new `POST /api/devices/:id/offline`.
  - Signaling polling (`webrtc-session.ts`) now **stops immediately once WebRTC is `connected` and `DataChannel` is `open`**, with a 60-second handshake cap on controller offers.
  - Updated effective online freshness window from `30s` to **`5 minutes`** in both `pg-repository.ts` and `egress-proxy.ts`.
- **Remote desktop reliability**:
  - Pre-flight online check before sending `SIGNAL_OFFER` so offline hosts fail fast with a clear message instead of hanging.
  - Increased `DESKTOP` `SIGNAL_ANSWER` timeout from `15s` to **`45s`** so Taipei users have enough time to confirm the Windows screen-share prompt.
  - Added `worker-src 'self' blob:;` to `tauri.conf.json` CSP so inline Web Workers work cleanly in WebView2/WKWebView.
- **Version bump**: Updated workspace version and UI badge to `v0.8.0`.

## [v0.7.12] - 2026-12-31

### Added & Improved
- **Background / minimized window resilience on both Windows and macOS**:
  - `apps/desktop-client/src-tauri/src/main.rs`: sets `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` on Windows with `--disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows` so WebView2 keeps WebRTC, timers, and `getDisplayMedia` running smoothly when minimized or occluded.
  - Added `apps/desktop-client/src/services/background-timer.ts` (`startBackgroundInterval` backed by an inline Web Worker with graceful `setInterval` fallback) and wired it into both the 3s heartbeat sync and the 15ms proxy drain loop in `App.tsx`.
- **Version bump**: Updated workspace version and UI badge to `v0.7.12`.

## [v0.7.11] - 2026-12-31

### Fixed
- **Controller `WebRTC: 未連線 · DataChannel: open` stale state bug**: `RemoteDesktopViewer.onDisconnect` in `App.tsx` now properly cleans up via `replaceActiveBridge(null)`, clears `dataChannelState`, `rtcDiagnostics`, `remoteStream`, `desktopAnswerTimerRef`, and stops the local proxy instead of leaving stale `dataChannelState: "open"`.
- **Host auto-restart UI cleanup**: `restartHostBridge()` now clears the previous red error banner once the bridge has restarted so the host doesn't show conflicting green and red notices.
- **Version bump**: Updated workspace version and UI badge to `v0.7.11`.

## [v0.7.10] - 2026-12-31

### Fixed
- **Root-cause fix for `pollSignals()` getting buried behind `LIMIT 50` stale signals from previous pairings**:
  - `pg-repository.ts`: `unbindPairing()` now deletes all `signaling_messages` for the unbound pairing; `enqueueSignal()` purges expired rows; `pollSignals()` filters by `pairing_id` and raises `LIMIT 50` → `LIMIT 200`.
  - `netlify/functions/api.ts`: forwards optional `pairing_id` query param on `/api/signaling/poll`.
  - `polling-signaling.ts` & `webrtc-session.ts`: sends `pairing_id` on every poll, summarizes ignored wrong-pairing signals instead of flooding the log, and adds `startPolling({ skipExisting: true })` so host auto-restart ignores pre-existing offers.
- **Pairing lifecycle reset & desktop answer timeout (`App.tsx`)**:
  - Automatically tears down old WebRTC bridges and resets auto-start refs whenever `pairing.id` changes or becomes `null`.
  - Adds a 15-second `SIGNAL_ANSWER` timeout on `DESKTOP` sessions and clears the `"正在建立遠端桌面連線..."` banner once connected/streaming.
- **Version bump**: Updated workspace version and UI badge to `v0.7.10`.

## [v0.7.9] - 2026-12-31

### Added & Fixed
- **Unattended host auto-restart on WebRTC / DataChannel errors**:
  - When the Taipei host hits `DataChannel 發生錯誤`, `iceConnectionState=failed`, `connectionState=failed`, or stays `disconnected` for over 12s, it now automatically schedules an exponential-backoff rebuild (3s → 6s → 12s → 24s, capped at 30s) via `scheduleHostAutoRestart` / `restartHostBridge`.
  - Preserves the live `localShareStream` (no screen-picker popup needed while unattended) and logs every trigger, attempt number, delay, and recovery confirmation into the downloadable `.txt` diagnostic log (`connLogger`).
  - Improved `DataChannel.onerror` logging to extract `event.error.message` / `errorDetail` instead of `[object RTCErrorEvent]`.
- **Docs**: Added `VPS_GUIDE.md` and `TAIPEI_HOST_REQUIREMENTS.md`.
- **Version bump**: Updated workspace version and UI badge to `v0.7.9`.

## [v0.7.8] - 2026-12-30

### Added & Fixed
- **Live presence accuracy (powered-off devices no longer appear online)**:
  - `pg-repository.ts` `mapDeviceSummary()` now computes effective `presence` using the 30-second heartbeat freshness window instead of trusting a stale DB column.
  - Added `isDeviceActuallyOnline()` and `formatHeartbeatAge()` in `egress-proxy.ts` and applied them in both `ControllerHome.tsx` and `HostHome.tsx`.
- **New 「連線測試」 button next to 「手動解綁」 on both ends**:
  - Queries live server heartbeat age for the paired peer and combines it with current WebRTC / DataChannel state in a clear notice and `[HEARTBEAT]` log entry.
- **Recommended standalone Chrome proxy command**: Added a one-click **「複製 Chrome 啟動指令」** button in `NetworkDiagnosticsPage.tsx` so users don't have to modify macOS system proxy (which intercepts TaiwanLink itself unless bypass hosts are set).
- **Version bump**: Updated workspace version and UI badge to `v0.7.8`.

## [v0.7.7] - 2026-12-29

### Fixed & Optimized
- **Eliminated 10–30 second proxy stall caused by concurrent 720p@30fps desktop video**:
  - Paired controller/host logs from `v0.7.6` proved Taipei connected to Google/PChome in ~50 ms, but `tcp_open`/`tcp_opened` stalled 10–18 s over the TURN link (causing Chrome `net_error -100` timeouts) because `GATEWAY` offers still included `hasVideo=true` and streamed 30fps desktop video alongside HTTP proxy traffic.
  - Switched `GATEWAY` offers back to **`dataChannelOnly: true`** (now safe thanks to `offer_id` correlation + `offerHasVideo()` + single-bridge enforcement), freeing 100% of relay bandwidth for web browsing.
  - Prioritized control packets (`tcp_open`, `tcp_opened`, `tcp_close`) ahead of bulk `tcp_data` chunks in the `drain` loop and tightened the `tcp_data` `bufferedAmount` backpressure threshold to `128 KB`.
- **Version bump**: Updated workspace version and UI badge to `v0.7.7`.

## [v0.7.6] - 2026-12-29

### Fixed
- **Root-cause fix for Chrome proxy sending `tcp_open` with zero `tcp_opened` replies**:
  - Enforced a **single active `WebRtcPollingBridge` (`activeBridgeRef` + `replaceActiveBridge`)** in `App.tsx`, closing any previous bridge before starting a new one so the Taipei host cannot run two overlapping bridges answering the same `SIGNAL_OFFER` and leaving `drain_host_tx` attached to the wrong bridge.
  - Changed `push_bounded()` in `proxy_tunnel.rs` from dropping oldest packets (`q.remove(0)`, which corrupted TLS/HTTP2 streams) to sleeping briefly for backpressure.
  - Added `[HOST] 送出 tcp_opened` logging when the host transmits stream open confirmations.
  - Disabled the **「連線 · 台北出口代理 (WebRTC)」** button while `dataChannelState === "connecting"` to prevent accidental multi-offer clicks.
- **Version bump**: Updated workspace version and UI badge to `v0.7.6`.

## [v0.7.5] - 2026-12-29

### Fixed & Improved
- **Real-world Taiwan website proxying (`curl: (56) Recv failure: Connection reset by peer` fix)**:
  - Reduced `READ_CHUNK_SIZE` in `proxy_tunnel.rs` from `16 KB` (~22 KB JSON) to **`8 KB` (~11 KB JSON)** to stay safely under cross-browser WebRTC SCTP 16 KB message limits.
  - Added strict **per-stream FIFO Promise serialization** (`streamChainsRef`) in `App.tsx` so `tcp_opened` → `tcp_data` → `tcp_close` execute in exact byte order and `tcp_close` can never overtake `tcp_data`.
  - Added **`bufferedAmount` backpressure** (`512 KB` threshold + pending TX queue) and `DataChannel.send` error handling in `webrtc-session.ts` and `App.tsx`.
  - Preferred **IPv4 addresses first** when connecting from the Taipei host and tried up to 4 resolved addresses; replaced abrupt `Shutdown::Both` (TCP RST) with graceful `Shutdown::Write` (TCP FIN).
  - Added full **`[PROXY]` diagnostic logging** (`start_local_proxy`, `tcp_open`, `tcp_opened`, `tcp_close` with error reasons).
- **Updated App Icon**: Replaced `icon/twlink.png` and `apps/desktop-client/src/assets/twlink.png` from the new `icon/TW-Link.png` (1254×1254).
- **Version bump**: Updated workspace version and UI badge to `v0.7.5`.

## [v0.7.4] - 2026-12-29

### Fixed & Improved
- **Root-cause fix for reconnects & Desktop↔Gateway switching failing after the 1st connection**:
  - Added unique `offer_id` correlation across `SIGNAL_OFFER`, `SIGNAL_ANSWER`, and `SIGNAL_ICE` in `webrtc-session.ts`. Previously, each reconnect started a fresh `PollingSignalingClient` (`afterId=0`) and immediately accepted an old `SIGNAL_ANSWER` (e.g. `id=2305`) from attempt 1, transitioning to `stable` and dropping the real new answer.
  - Started controller polling only after `createAndSendOffer()` finishes sending the new offer.
- **Onboarding Guide default off**: `showGuide` now defaults to `false` (still toggleable from the header button).
- **macOS Proxy bypass list guidance**: Added explicit required bypass list (`localhost, 127.0.0.1, *.netlify.app, *.metered.ca`) and a one-click **「複製忽略名單」** button in `NetworkDiagnosticsPage.tsx` to prevent TaiwanLink from looping through its own local proxy.
- **Version bump**: Updated workspace version and UI badge to `v0.7.4`.

## [v0.7.3] - 2026-12-29

### Added & Fixed
- **Downloadable Connection Diagnostic Log (`ConnectionLogPanel.tsx` + `connection-logger.ts`)**:
  - Records chronological redacted events across `SYSTEM`, `AUTH`, `HEARTBEAT`, `SIGNAL`, `WEBRTC`, `DATACHANNEL`, `PROXY`, `HOST`, and `VIEWER` stages.
  - One-click **「下載連線 Log (.txt)」**, **「複製 Log」**, **「檢視 Log」**, and **「清除」** available on every tab for both Shanghai and Taipei.
- **Root-cause fixes for stuck `offer=已送 · answer=否 · 遠端候選:0`**:
  - **Clock-skew proof freshness check**: `PollingSignalingClient` now tracks server UTC offset from HTTP `Date` headers (`getServerNowMs()`), eliminating silent drops of valid offers/answers/ICE caused by local Windows/Mac clock drift. Widened freshness window from `30s` to `120s`.
  - **Serialized polling & deduplication**: Added `inFlightPoll` guard and `processedSignalIds` set so overlapping 2s polls cannot process the same offer twice or throw `InvalidStateError`.
  - **No more silent errors**: Added 12s fetch timeout, automatic retry for `SIGNAL_OFFER`/`SIGNAL_ANSWER`, full error logging, and `onSignalError` UI surface banner.
- **Custom App Icon**: Converted `icon/twlink.jpeg` (1024×1024) to `icon/twlink.png` and `apps/desktop-client/src/assets/twlink.png` so both in-app branding and Tauri DMG/EXE icons use the new icon.
- **Version bump**: Updated workspace version and UI badge to `v0.7.3`.

## [v0.7.2] - 2026-12-29

### Fixed
- **Remote desktop black-screen pop-out & hidden reconnect button**: `RemoteDesktopViewer.tsx` now waits for an actual video frame (`onLoadedData`/`onPlaying` with `videoWidth > 0`) before auto-popping out, keeps the reconnect button visible while connecting/stalled, and shows live connection diagnostics (`conn` & `ice`) on a clear waiting overlay instead of pure black.
- **WebRTC `GATEWAY` / `DESKTOP` session isolation & SDP mismatch fix**:
  - `webrtc-session.ts` guards `pc.ontrack` against closed/replaced peer connections, tracks both `connectionState` and `iceConnectionState` in diagnostics, and only re-adds host `localStream` video tracks when the incoming offer SDP contains `m=video` (`offerHasVideo`).
  - `App.tsx` resets stale state across mode switches and reverts `GATEWAY` offers to the proven standard negotiation used in `v0.5.1`.
  - `NetworkDiagnosticsPage.tsx` displays both `conn` and `ice` states and shows a clear warning when `ice:connected` while `DataChannel` is still closed.
- **Version bump**: Updated workspace version and UI badge to `v0.7.2`.

## [v0.7.1] - 2026-12-29

### Fixed
- **Windows build error (`E0583: file not found for module proxy_tunnel`)**: Removed duplicate `mod proxy_tunnel;` accidentally inserted inside `#[cfg(windows)] mod windows_input` in `apps/desktop-client/src-tauri/src/main.rs`.
- **Version bump**: Updated workspace version and UI badge to `v0.7.1`.

## [v0.7.0] - 2026-12-29

### Added
- **Plan A: Real local HTTP/HTTPS CONNECT proxy (`127.0.0.1:10808`) over WebRTC DataChannel (no VPS required)**:
  - Added pure-Rust zero-dependency `proxy_tunnel.rs` (`ProxyManager`) with `CONNECT` (HTTPS) and plain `http://` proxying, SSRF protection blocking loopback/private LAN hosts, and race-free buffering of early `tcp_data` packets before host TCP connect completes.
  - Added bounded mutex-backed IPC queues (`drain_proxy_tx` / `drain_host_tx`) in `main.rs` and zero-dependency invoke wrappers in `tauri-bridge.ts`.
  - Updated `egress-proxy.ts` with `ProxyTunnelPacket` types and `isProxyTunnelPacket` guard plus unit tests (49/49 passing).
  - Updated `NetworkDiagnosticsPage.tsx` with clear **方案 A（WebRTC DataChannel 本機代理，免 VPS）** vs **方案 B（WireGuard VPN 全系統，需 VPS / Tailscale）** selector, configurable port (default `10808`), start/stop button, macOS system proxy & `curl` verification guide.
  - Auto-stops the local proxy when DataChannel closes, disconnects, or unbinds (Kill Switch safety).
- **Version bump**: Updated workspace version and UI badge to `v0.7.0`.

## [v0.6.0] - 2026-12-28

### Added & Fixed
- **Pop-out, zoomable, fullscreen & extended-screen remote viewer**:
  - `RemoteDesktopViewer.tsx` now auto-opens in a full-viewport pop-out modal once connected (with toggle back to inline view).
  - Added zoom selector (`自動適應` / `100%` / `125%` / `150%`), OS **Fullscreen** button (`requestFullscreen()`), and **「擴展螢幕顯示」** button that opens a dedicated window suitable for a second monitor.
- **Fixed vertical cursor offset (letterbox/pillarbox calibration)**:
  - Added `computeVideoContentRect` and `mapClientPointToVideoNormalized` in `webrtc-protocol.ts` so normalized pointer coordinates are computed strictly against the rendered video frame (`videoWidth` / `videoHeight`) rather than the outer black container.
  - Added optional **「隱藏本機游標」** toggle.
- **Version bump**: Updated workspace version and UI badge to `v0.6.0`.

## [v0.5.3] - 2026-12-28

### Fixed & Improved
- **Restore default `iceTransportPolicy: "all"` for egress proxy**: Reverted `forceRelayMode` default to `false` so `GATEWAY` races direct P2P and TURN relay identically to Remote Desktop (manual toggle remains available).
- **Live WebRTC handshake diagnostics**: Added `WebRtcDiagnostics` reporting `offerSent`, `answerSent`/`answerReceived`, local candidate counts (`host`/`srflx`/`relay`), remote candidates, `iceGatheringState`, and `iceConnectionState` in both `NetworkDiagnosticsPage.tsx` and `RemoteDesktopViewer.tsx`.
- **Clean status banners on mode switch**: Switching into `DESKTOP` mode clears stale `GATEWAY` status notices.
- **Version bump**: Updated workspace version and UI badge to `v0.5.3`.

## [v0.5.2] - 2026-12-28

### Fixed & Improved
- **Verified live Taipei egress proxy**: Confirmed `v0.5.1` returned Taipei exit IP `36.229.225.33` (`HTTP 200 · 980ms`) via WebRTC DataChannel.
- **No-VPN mainland China connectivity**:
  - Replaced blocked Google STUN defaults with China-reachable STUN (`stun.relay.metered.ca:80`, `stun.cloudflare.com:3478`, `stun.qq.com:3478`) and placed configured TURN servers first.
  - Added `dataChannelOnly: true` offer option for `GATEWAY` proxy mode so no unnecessary `recvonly` video transceiver slows negotiation.
  - Added **「強制 TURN 中繼：開啟（免 VPN）」** toggle (`iceTransportPolicy: "relay"`, enabled by default for the egress proxy) to connect straight via `turns:...:443?transport=tcp` without waiting on blocked direct UDP/STUN.
- **Version bump**: Updated workspace version and UI badge to `v0.5.2`.

## [v0.5.1] - 2026-12-28

### Fixed
- **DataChannel reuse & closed-callback race**: Reuses an already-open WebRTC `DataChannel` when switching to the Taiwan Egress Proxy instead of tearing it down, and guards `onconnectionstatechange` / `ondatachannel` / `onopen` / `onclose` / `onmessage` callbacks so stale closed bridges cannot overwrite live UI state with `closed`.
- **Native Rust exit IP check**: `檢測本機目前出口 IP` now uses native Rust `curl` (`fetch_egress_url`) with multi-endpoint fallback (`api.ipify.org`, `ifconfig.me/ip`, `httpbin.org/ip`) to avoid macOS WKWebView `Load failed` errors.
- **Version bump**: Updated workspace version and UI badge to `v0.5.1`.

## [v0.5.0] - 2026-12-28

### Added & Improved
- **Dual Taiwan egress mode selector**: Users can now choose between:
  1. **WebRTC DataChannel 內建代理（免 VPS · 可直接實測）** — Reuses the existing WebRTC + TURN encrypted DataChannel with zero VPS required. Includes SSRF-safe `fetch_egress_url` Rust command (blocks loopback & private LAN IPs), automatic headless host listener (no screen-picker popup needed), live DataChannel status, Taipei exit IP query, and custom HTTPS test URL execution.
  2. **WireGuard VPN（需自備 VPS 中繼）** — Retains Full/Split Tunnel CIDR validation, Kill Switch, WireGuard/NAT readiness check, and redacted config preview.
- **Friendly date-time labels**: Replaced short device UUIDs like `#5ec923c1` with readable date-time strings (`2026/12/28 19:40:12`) in `ControllerHome.tsx`.
- **Version bump**: Updated workspace version and UI badge to `v0.5.0`.

## [v0.4.0] - 2026-12-28

### Fixed & Improved
- **Auto-connect when switching to `遠端桌面預覽` tab**: Clicking the viewer tab on a paired controller now automatically creates/starts a WebRTC `DESKTOP` session instead of sitting idle at `ICE: new`.
- **In-viewer reconnect button**: Added a **「重新連線桌面」** button directly inside `RemoteDesktopViewer.tsx` whenever no stream is active.
- **Clearer `ICE: new` guidance**: Explains that we are waiting for the Taipei Windows WebView2 screen-share prompt confirmation.
- **Host auto-start retry**: Clears `autoStartedDesktopSessionRef` if `getDisplayMedia()` fails or is cancelled so subsequent retries trigger cleanly.
- **Version bump**: Updated workspace version and UI badge to `v0.4.0`.

## [v0.3.0] - 2026-12-28

### Added
- **WireGuard Gateway readiness & diagnostics (`T-16`)**:
  - Added read-only Tauri backend commands `get_gateway_environment` (detects local `wg`/`wireguard.exe` and Windows IPv4 forwarding status without mutating routes) and `preview_gateway_template` (redacted config preview, never exposes private keys).
  - Upgraded `NetworkDiagnosticsPage.tsx` with interactive **Full Tunnel / Split Tunnel** mode switching, IPv4 CIDR validation, **Kill Switch** toggle with recovery hint, live **Exit IP check** (`api.ipify.org`), local WireGuard/NAT environment check, and redacted WireGuard config preview.
- **Tauri IPC bridge**: Added `invokeGetGatewayEnvironment` and `invokePreviewGatewayTemplate` to `apps/desktop-client/src/services/tauri-bridge.ts`.
- **Version bump**: Updated workspace version and UI badge to `v0.3.0`.

## [v0.2.0] - 2026-12-28

### Added
- **Remote input injection (`T-15`)**: Added zero-dependency Win32 `user32.dll` FFI command `inject_remote_input` in Tauri backend (`apps/desktop-client/src-tauri/src/main.rs`) supporting `pointer_move`, `pointer_button` (left/right/middle), `wheel`, and `key` events while strictly blocking `clipboard_sync` and `file_transfer_offer`.
- **Full DataChannel input forwarding**: `RemoteDesktopViewer.tsx` now emits pointer move (throttled ~40Hz), mouse click/release, scroll wheel, and keyboard down/up events over WebRTC DataChannel to the Taipei Windows host.
- **Tauri IPC bridge**: Added `apps/desktop-client/src/services/tauri-bridge.ts` (`invokeRemoteInputInjection`, `invokeGetAppVersion`).
- **Versioning & Auto-Build CI**: Added `v0.2.0` version badge in UI header, bumped workspace versions to `0.2.0`, and updated `.github/workflows/build-installers.yml` to automatically build **Intel Mac DMG**, **Apple Silicon Mac DMG**, and **Windows single EXE** on every push to `main` and every `v*` tag.

## [v0.1.0] - 2026-12-28

### Added
- Complete Phase 0–6 monorepo, protocol, control plane, PostgreSQL migrations (`001_init.sql`, `002_signaling_queue.sql`), and E2E tests.
- Netlify Functions + Neon PostgreSQL deployment with HTTP polling signaling and Metered TURN relay (`ICE: connected` & live Taipei desktop viewing verified on Shanghai Intel Mac).
- Dual-architecture macOS DMG (`x86_64` & `arm64`) and single Windows EXE installer bundling `taiwanlink-host-service.exe` and WebView2 bootstrapper.
- Custom app icon (`icon/twlink.png`), explicit login/register tabs, device deduplication, revoke/remove button, inline unbind button, default-on auto desktop sharing with manual toggle, and live active mode display (`DESKTOP` vs `GATEWAY`).
