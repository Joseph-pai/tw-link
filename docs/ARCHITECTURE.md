# TaiwanLink（TW-SH）系統架構文件

- 階段：Phase 0（架構基準與技術驗證）
- 對應規格：[docs/DEVELOPMENT_SPEC.md](./DEVELOPMENT_SPEC.md)

## 1. 系統分層

TaiwanLink 採用 **控制平面（Control Plane）** 與 **資料平面（Data Plane）** 分離架構：

1. **控制平面 (`services/control-plane`)**
   - 負責帳號認證、設備註冊（公鑰）、在線狀態（Presence）、1:1 排他配對交易鎖、短期 `session_token` 發放、WebSocket 信令轉發（SDP/ICE/WireGuard endpoint）與稽核日誌。
   - **不承載** VPN 網路封包或桌面影音串流。
2. **資料平面**
   - **台灣網路出口（Gateway）**：WireGuard L3 加密隧道，P2P 優先；UDP 受限時切換獨立的加密 Relay 服務轉送。
   - **遠端桌面（Desktop）**：自建 WebRTC（DXGI 螢幕擷取 + H.264/VP8 + DTLS/SRTP + DataChannel 鍵鼠注入），P2P 優先；無法直連時切換自架 `coturn`（STUN/TURN，預留 TLS 443）。
3. **客戶端**
   - `apps/desktop-client`：Tauri 2 + React + TypeScript 跨平台桌面 UI，支援上海端（Windows / macOS）與共用設定介面。高權限系統操作統一經 Rust 後端白名單執行。
   - `apps/host-service`：台北端 Windows 背景服務（Rust），負責設備身分、心跳重連、WireGuard/NAT/Firewall 管理、DXGI 擷取與鍵鼠注入。

## 2. 狀態分離原則

本系統嚴格分離三個狀態維度：

| 維度 | 狀態值 | 說明 |
| :--- | :--- | :--- |
| `presence` | `ONLINE` / `OFFLINE` | 設備心跳連線狀態；逾時轉為 `OFFLINE` **不會**解除配對 |
| `pairing` | `PENDING` / `ACTIVE` / `UNBOUND` / `REVOKED` / `REJECTED` | 1:1 排他配對生命週期；受控端同意才轉 `ACTIVE`，手動解綁才轉 `UNBOUND` |
| `session` | `CONNECTING` / `CONNECTED` / `RECONNECTING` / `DISCONNECTED` / `FAILED` | 實際 Gateway 或 Desktop 連線狀態；斷線進入 `RECONNECTING` |

## 3. Monorepo 結構

- `packages/protocol`：共用型別、狀態機列舉、API Schema 與錯誤碼（Phase 1 實作）
- `services/control-plane`：控制與信令伺服器（Phase 1 實作）
- `services/relay`：WireGuard Relay 與 `coturn` 部署設定（Phase 3 實作）
- `apps/desktop-client`：Tauri 2 + React + TS 桌面空殼（Phase 0 建立）
- `apps/host-service`：台北 Windows 受控端背景服務（Phase 4/5 實作）
- `crates/*`：Rust 核心共用模組（`device-identity`、`connection-core`、`wireguard-adapter`、`platform-windows`）

## 4. 安全邊界

- React 前端不得直接執行 shell 或管理員命令。
- 設備私鑰僅存於 OS 安全儲存（Windows DPAPI / macOS Keychain），永不上傳伺服器或寫入日誌。
- 1:1 配對鎖由 PostgreSQL 交易與 Partial Unique Index 強制保護。
- 剪貼簿同步與檔案傳輸預設關閉。
