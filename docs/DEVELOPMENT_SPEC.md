# TaiwanLink（TW-SH）上海－台北雙端遠端連線與網路出口系統
## 完整開發規格說明書 (v2.0 整合定案版)

- **專案代號**：TaiwanLink（TW-SH）
- **文件定位**：供 **Antigravity IDE** 作為規格驅動開發（Spec-Driven Development）與分階段驗收的單一權威規格書
- **目標平台**：上海主控端 **Windows / macOS**；台北受控端 **Windows**
- **定案技術決策**：
  1. **台灣網路出口**：**WireGuard 全流量／分流 VPN**（含加密 Relay 備援、DNS 控制、Kill Switch 與 Windows NAT／路由復原機制）
  2. **遠端桌面**：**自建 WebRTC**（DXGI 螢幕擷取 + H.264/VP8 + ICE/STUN/TURN + DataChannel 鍵鼠注入，無第三方 AGPL 授權依賴）
  3. **斷線語意**：**斷線不等於解綁**（斷線保留配對並自動重連；僅在上海端或台北端用戶手動解綁、撤銷設備或管理員強制解除時才釋放 1:1 鎖定）

---

# 1. 專案目標、邊界與使用模式

## 1.1 業務目標

開發一套跨平台桌面應用程式，安裝於上海端與台北端電腦後，透過經雙方授權的加密連線提供以下核心能力：

1. **跨區台灣網路出口**：讓上海端電腦的系統網路流量（支援全流量與分流）經由台北端 Windows 電腦及其台灣網路出口連線。
2. **跨平台遠端桌面操作**：讓上海端（Windows / macOS）遠端觀看及操作台北端（Windows）桌面，直接使用台北端已安裝的程式與瀏覽器。
3. **可配置設備角色**：每台安裝程式的設備可設定為「主控端（`CONTROLLER`）」或「受控端（`HOST`）」，已配對時禁止切換角色。
4. **受控端清單與同意配對**：主控端可瀏覽有權限存取且處於可配對狀態的受控端清單並發起配對請求；**受控端必須明確同意**後才建立配對。
5. **嚴格一對一排他配對**：同一時間，一台主控端最多只能綁定一台受控端，一台受控端也最多只能被一台主控端綁定。
6. **斷線自動重連、手動解綁才釋放**：網路中斷時保留配對關係並自動重連；唯有任一端使用者手動解綁、撤銷設備或管理員強制解除後，雙方才回到未配對狀態。

## 1.2 非目標（v2.0 首版暫不納入，避免範圍膨脹）

- 不實作一對多畫面廣播或多主控端協作控制。
- 不實作無伺服器（Pure P2P）去中心化節點探索（仍需控制平面負責身分驗證、1:1 排他鎖與信令）。
- 不實作雙向高速檔案同步與剪貼簿歷史（檔案傳輸與剪貼簿預設關閉，列為後續選配）。
- 不實作隱藏控制、隱藏錄影或未經同意的持續監控。

## 1.3 兩種獨立的使用模式

### A. 台灣網路出口（Gateway / WireGuard VPN）

上海端的指定網路流量經由 WireGuard 加密隧道送至台北端，再由台北端 Windows 轉送至 Internet；外部網站看到的出口 IP 為台北端網路的公網 IP。

- **全流量模式（Full Tunnel）**：上海端預設 IPv4 流量（IPv6 於通過實測前採明確標示不支援或安全阻擋策略）經台北端出口。
- **分流模式（Split Tunnel）**：僅指定網段或目的地走隧道。
- **DNS 控制與洩漏檢查**：提供 DNS 設定與可重現的 DNS 洩漏檢測。
- **斷線保護（Kill Switch）**：使用者啟用後，隧道中斷時阻止指定流量意外改走上海本地出口；必須明確提示並提供一鍵復原方式。
- **狀態指標**：即時顯示連線狀態、上下行流量、延遲、通道模式（P2P / Relay）及出口 IP。

### B. 台北遠端桌面（Remote Desktop / WebRTC）

上海端透過 WebRTC 接收台北端 Windows 桌面影像並回傳鍵盤、滑鼠操作。程式實際執行於台北端，上海端只負責顯示與控制。

- **畫質預設**：提供「流暢優先（720p/30fps）」與「清晰優先（1080p/30fps）」兩組預設，並支援自適應碼率。
- **輸入與剪貼簿**：鍵盤、滑鼠控制透過低延遲 DataChannel 傳遞；剪貼簿預設停用，需明確授權後啟用。
- **多螢幕選擇**：預留介面，列為後續版本。
- **透明度與中止控制**：台北端必須明確顯示「正在被控制」（含主控端名稱、開始時間），並提供一鍵中止。
- **檔案傳輸**：預設關閉，未來需另行授權並記錄稽核日誌。

> **重要架構原則**：VPN 網路出口與遠端桌面是兩種不同技術。VPN 不會自動讓上海端看到台北桌面；遠端桌面也不會自動讓上海端所有網路流量改走台北出口。兩者共用帳號、設備身分、1:1 配對鎖與控制平面信令，但在資料平面分開實作與啟停。

---

# 2. 系統架構與技術選型

## 2.1 高層架構

```text
┌──────────────────────────────────┐          ┌──────────────────────────────────┐
│ 上海端主控程式 (Win / macOS)      │          │ 台北端受控程式 (Windows)          │
│                                  │          │                                  │
│  - Desktop UI (Tauri 2 + React)  │          │  - Windows Service / Host Agent  │
│  - Rust 核心（身分／狀態機／協調） │          │  - WireGuard Peer + NAT/Forward  │
│  - WireGuard Client / TUN        │          │  - DXGI 擷取 + 鍵鼠注入           │
│  - WebRTC Viewer (Video + Input) │          │  - WebRTC Host (Encode + DataCh) │
└───────────────┬──────────────────┘          └────────────────┬─────────────────┘
                │ HTTPS REST / WSS 信令                         │ HTTPS REST / WSS 信令
                │ (攜帶帳號與設備身分驗證)                       │ (台北端主動向外建立連線)
                ▼                                              ▼
┌────────────────────────────────────────────────────────────────────────────────┐
│ 雲端控制平面（與資料平面分離部署，不使用短生命週期 Serverless）                    │
│                                                                                │
│  - Auth & Device API (HTTPS REST)         - PostgreSQL (交易級 1:1 排他鎖)      │
│  - Pairing & Authorization                - Redis (Presence / 暫存狀態，可延後) │
│  - WebSocket Signaling (SDP/ICE/狀態推播)  - Audit Log (不可含秘密資訊)          │
└───────────────────────────────┬────────────────────────────────────────────────┘
                                │
                 P2P 優先；無法直連或 UDP 受限時自動切換 Relay
                                │
            ┌───────────────────┴───────────────────┐
            │ 中繼層（獨立部署於 Linux VPS / Docker） │
            │  - WireGuard Encrypted Relay Service   │
            │  - coturn (STUN / TURN for WebRTC)     │
            └───────────────────────────────────────┘
```

## 2.2 技術棧與選型理由

| 層級 | 選定技術 | 選型理由與注意事項 |
| :--- | :--- | :--- |
| **跨平台桌面 UI** | Tauri 2 + React + TypeScript | 單一程式碼庫支援 Win/macOS，記憶體低於 Electron；前端內建 WebView 可原生播放 WebRTC 視訊 |
| **客戶端核心** | Rust | 負責設備金鑰、狀態機、WireGuard/WebRTC 協調與安全檢查；**禁止 React 前端直接執行系統命令** |
| **台北受控端背景服務** | Rust Windows Service | 支援開機啟動、登入前待命、權限隔離、安全更新與異常自動重啟 |
| **上海 macOS 權限層** | macOS Helper / Privileged Tool | 管理 VPN 虛擬網卡與系統路由，明確處理管理員授權與網路權限 |
| **控制平面後端** | Fastify (TypeScript) 或 Go（可依團隊熟悉度擇一，首版以速度優先） | REST API 與 WebSocket 信令生態成熟，易於實作資料庫交易鎖 |
| **資料庫／快取** | PostgreSQL（必要）；Redis（Presence/Rate Limit，可延後） | 支援 `SELECT ... FOR UPDATE` 交易與 Partial Unique Index，確保併發搶配原子性 |
| **台灣網路出口** | WireGuard + 加密 Relay | 極簡低延遲 L3 加密通道；不自行發明加密協定。須搭配 Relay 備援因應跨海 UDP 限速/阻斷 |
| **遠端桌面** | 自建 WebRTC（DXGI + H.264/VP8 + ICE/STUN/TURN） | 無 AGPLv3 閉源商用授權包袱，完全整合自有帳號／配對鎖／稽核；內建 DTLS/SRTP 加密與抗丟包 |
| **部署環境** | Linux VPS / Docker Compose | 長連線 WS、UDP WireGuard、Relay 與 TURN 不可依賴 Netlify 等短生命週期 Serverless |

## 2.3 WireGuard 實作關鍵護欄

1. WireGuard 本身不提供帳號、配對、設備目錄或 NAT 管理，均由控制平面與本機 Rust 服務負責。
2. 台北端 Windows 必須實作**可檢查、可備份、可回復**的 IP Forwarding、NAT 與 Windows Defender Firewall 策略（不可僅依賴 Windows ICS 作為唯一方案）。
3. 任何修改 Windows 路由、NAT、防火牆或系統服務的操作，都必須在套用前備份原狀，失敗時自動回滾，解除安裝時徹底復原。
4. 全流量模式須完整處理 IPv4、DNS、MTU、路由復原與 Kill Switch；IPv6 在未完成可重現測試前，不可在 UI 宣稱已支援。
5. 考量兩岸網路可能對 UDP 限速或阻斷，Relay 服務必須支援端到端加密封包轉送（Relay 不解密使用者流量），並於 Phase 0 實測連線成功率與延遲。

## 2.4 自建 WebRTC 實作關鍵護欄

1. **畫面擷取與編碼**：台北端 Windows 採用 DXGI Desktop Duplication API，優先評估硬體 H.264 編碼，VP8 作為相容備選。
2. **鍵鼠注入**：透過低延遲 WebRTC DataChannel 傳遞結構化輸入事件，並在台北端處理 DPI 縮放、多螢幕座標映射與視窗焦點。
3. **UAC 與鎖定畫面限制**：需於 Phase 0 明確驗證 Windows Service 與使用者桌面工作階段（Session 0 isolation）之間的擷取與輸入限制，並記錄支援範圍。
4. **NAT 穿透與中繼**：自架 `coturn` 提供 STUN/TURN（建議支援 TLS 443 備援以因應嚴格防火牆）。
5. **授權綁定**：TURN 臨時憑證與信令轉發皆須驗證有效的 `pairing_id` 與短期 `session_token`；解綁或中止後立即失效。

---

# 3. Monorepo 目錄結構

以下為建議的邏輯目錄結構，Phase 0 應依 Tauri/Rust workspace 實際建置需求微調，不應為了硬套目錄圖而破壞可正常運作的檔案。

```text
TaiwanLink/
├── package.json
├── pnpm-workspace.yaml
├── packages/
│   └── protocol/                  # 共用型別、狀態機列舉、API Schema、錯誤碼
│       ├── src/
│       │   ├── types.ts
│       │   ├── state-machine.ts
│       │   ├── errors.ts
│       │   └── index.ts
│       └── package.json
├── services/
│   ├── control-plane/             # 控制與信令伺服器 (API + WS Signaling)
│   │   ├── src/
│   │   │   ├── db/                # Schema、Migrations、原子排他鎖 Repository
│   │   │   ├── routes/            # auth, devices, hosts, pairings, sessions, audit
│   │   │   ├── ws/                # signaling hub, presence & heartbeat monitor
│   │   │   └── middleware/        # auth, rate-limit, audit-log
│   │   └── tests/                 # 併發搶配、權限隔離、斷線保留配對測試
│   └── relay/                     # 獨立部署：WireGuard Relay 與 coturn 設定
├── apps/
│   ├── desktop-client/            # 上海主控端 / 通用設定 UI (Tauri 2 + React + TS)
│   │   ├── src/
│   │   │   ├── pages/             # SetupWizard, ControllerHome, HostHome, ActiveSession, Settings
│   │   │   ├── components/
│   │   │   ├── services/          # API Client, WS Client, WebRTC Viewer, Diagnostics
│   │   │   └── state/
│   │   └── src-tauri/             # Rust 後端（安全儲存、白名單指令、VPN 協調）
│   └── host-service/              # 台北受控端背景服務 (Rust Windows Service)
│       └── src/
│           ├── main.rs            # 啟動、本機設定、角色判斷
│           ├── identity.rs        # 設備金鑰與 DPAPI 安全儲存
│           ├── heartbeat.rs       # 心跳上報與自動重連
│           ├── signaling.rs       # WS 信令與即時解綁/中止
│           ├── gateway/           # WireGuard peer、Windows NAT/Forward/Firewall 管理
│           └── desktop/           # DXGI 畫面擷取、編碼、WebRTC Host、鍵鼠注入
├── crates/
│   ├── device-identity/           # 設備身分、公私鑰產生與安全抽象層
│   ├── connection-core/           # 統一連線狀態機與重連策略
│   ├── wireguard-adapter/         # WireGuard 設定與隧道介面封裝
│   └── platform-windows/          # Windows 系統服務與網路備份/復原工具
├── docs/
│   ├── ARCHITECTURE.md
│   ├── TECHNICAL_DECISIONS.md
│   ├── RISK_REGISTER.md
│   ├── USER_GUIDE.md
│   ├── DEPLOYMENT.md
│   └── SECURITY.md
├── scripts/
└── tests/
```

---

# 4. 資料模型、狀態機與原子排他鎖

## 4.1 核心資料表（PostgreSQL）

### `users`（帳號）
| 欄位 | 型別 | 說明 |
| :--- | :--- | :--- |
| `id` | UUID (PK) | 使用者唯一識別碼 |
| `email` | String (Unique) | 登入帳號 |
| `password_hash` | String | Argon2id / bcrypt 雜湊 |
| `mfa_enabled` | Boolean | 是否啟用 MFA（首版預留介面） |
| `created_at` | Timestamp | 建立時間 |

### `devices`（設備）
| 欄位 | 型別 | 說明 |
| :--- | :--- | :--- |
| `id` | UUID (PK) | 設備唯一識別碼（安裝時產生並持久化） |
| `owner_user_id` | UUID (FK) | 設備擁有者帳號 ID（租戶隔離依據） |
| `device_name` | String | 顯示名稱（例如 `SH-MacBook-01`、`TPE-Win-01`） |
| `platform` | Enum | `windows` \| `macos` |
| `app_version` | String | 應用程式版本號 |
| `role` | Enum | `UNASSIGNED` \| `CONTROLLER` \| `HOST`（本版本台北 `HOST` 僅允許 `windows`） |
| `public_key` | String | 設備公鑰（**私鑰永不上傳伺服器**） |
| `wg_public_key` | String? | WireGuard peer 公鑰 |
| `presence` | Enum | `ONLINE` \| `OFFLINE`（**獨立於配對狀態，離線不釋放配對**） |
| `last_seen_at` | Timestamp | 最後一次心跳時間 |
| `created_at` | Timestamp | 註冊時間 |
| `revoked_at` | Timestamp? | 撤銷時間（非空時拒絕一切認證） |

### `pairings`（一對一配對紀錄）
| 欄位 | 型別 | 說明 |
| :--- | :--- | :--- |
| `id` | UUID (PK) | 配對唯一識別碼 |
| `controller_device_id` | UUID (FK) | 上海主控端設備 ID |
| `host_device_id` | UUID (FK) | 台北受控端設備 ID |
| `status` | Enum | `PENDING` \| `ACTIVE` \| `UNBOUND` \| `REVOKED` \| `REJECTED` |
| `created_by` | UUID | 發起配對的設備或使用者 ID |
| `created_at` | Timestamp | 建立時間 |
| `activated_at` | Timestamp? | 受控端同意生效時間 |
| `unbound_at` | Timestamp? | 解綁或撤銷時間 |
| `end_reason` | String? | `USER_UNBIND` \| `HOST_REJECT` \| `DEVICE_REVOKED` \| `ADMIN_FORCE` |

### `sessions`（連線工作階段）
| 欄位 | 型別 | 說明 |
| :--- | :--- | :--- |
| `id` | UUID (PK) | 工作階段唯一識別碼 |
| `pairing_id` | UUID (FK) | 所屬有效配對 ID |
| `mode` | Enum | `GATEWAY` \| `DESKTOP` |
| `status` | Enum | `CONNECTING` \| `CONNECTED` \| `RECONNECTING` \| `DISCONNECTED` \| `FAILED` |
| `transport_path` | Enum? | `P2P` \| `RELAY` |
| `session_token_hash` | String | 短期連線憑證雜湊 |
| `token_expires_at` | Timestamp | 短期憑證到期時間（可隨有效配對自動續期） |
| `started_at` | Timestamp | 開始時間 |
| `ended_at` | Timestamp? | 結束時間 |
| `disconnect_reason` | String? | `USER_STOP` \| `HOST_ABORT` \| `NETWORK_LOST` \| `UNBOUND` \| `ERROR` |

### `audit_logs`（稽核日誌）
| 欄位 | 型別 | 說明 |
| :--- | :--- | :--- |
| `id` | BigSerial (PK) | 事件編號 |
| `actor_device_id` | UUID? | 操作發起設備 ID |
| `actor_user_id` | UUID? | 操作發起使用者 ID |
| `target_id` | UUID? | 目標設備或配對 ID |
| `action` | String | `REGISTER` / `ROLE_CHANGE` / `PAIR_REQUEST` / `PAIR_ACCEPT` / `PAIR_REJECT` / `PAIR_DENIED` / `UNBIND` / `SESSION_START` / `SESSION_STOP` / `HOST_ABORT` / `REVOKE` |
| `ip_address` | String? | 來源 IP |
| `metadata` | JSONB | 必要中繼資訊（**嚴禁寫入私鑰、密碼或 token 明文**） |
| `created_at` | Timestamp | 事件時間 |

## 4.2 資料庫唯一性約束（Partial Unique Indexes）

必須在資料庫層級強制執行 1:1 排他配對，防止併發競爭條件：

```sql
-- 同一台主控端同一時間只能有一筆 PENDING 或 ACTIVE 配對
CREATE UNIQUE INDEX uniq_active_controller_pairing
  ON pairings (controller_device_id)
  WHERE status IN ('PENDING', 'ACTIVE');

-- 同一台受控端同一時間只能有一筆 PENDING 或 ACTIVE 配對
CREATE UNIQUE INDEX uniq_active_host_pairing
  ON pairings (host_device_id)
  WHERE status IN ('PENDING', 'ACTIVE');

-- 禁止自我配對
ALTER TABLE pairings
  ADD CONSTRAINT chk_no_self_pairing
  CHECK (controller_device_id <> host_device_id);
```

## 4.3 狀態機與不變量（Invariants）

### 嚴格分離「在線狀態」與「配對狀態」

```text
【配對生命週期（Pairing）】
  無配對 ──(主控端發起請求)──► PENDING
  PENDING ──(受控端同意)────► ACTIVE
  PENDING ──(受控端拒絕)────► REJECTED（釋放鎖定）
  ACTIVE  ──(任一端手動解綁)─► UNBOUND（釋放鎖定，撤銷所有 session/peer/token）
  ACTIVE  ──(設備撤銷/強制)──► REVOKED（釋放鎖定，撤銷所有認證）

【設備在線狀態（Presence，不影響 ACTIVE 配對）】
  ONLINE  ──(心跳中斷逾時)──► OFFLINE（pairing 仍保持 ACTIVE！）
  OFFLINE ──(恢復心跳)──────► ONLINE（自動通知雙方可重連）

【工作階段狀態（Session，依附於 ACTIVE 配對）】
  CONNECTING ──(通道建立)────► CONNECTED
  CONNECTED  ──(網路中斷)────► RECONNECTING（自動指數退避重連）
  RECONNECTING ─(重連成功)───► CONNECTED
  ANY        ──(手動停止/受控端中止/解綁)──► DISCONNECTED
```

**系統不變量**：
1. 存在 `PENDING` 或 `ACTIVE` 配對的設備，**禁止**切換角色（回傳 `409 ROLE_LOCKED_WHILE_PAIRED`）。
2. 已配對（`PENDING`/`ACTIVE`）的 `CONTROLLER`，**禁止**向其他 `HOST` 發起配對（回傳 `409 ALREADY_PAIRED_CONTROLLER`）。
3. 已配對（`PENDING`/`ACTIVE`）的 `HOST`，**禁止**接受其他 `CONTROLLER` 的配對請求（回傳 `409 HOST_BUSY`）。
4. **心跳逾時只將 `presence` 改為 `OFFLINE` 並讓 active session 進入 `RECONNECTING`，絕對不得自動解綁 `pairing`**。
5. 任一端皆可隨時發起**手動解綁**（包含對方處於 `OFFLINE` 時），確保設備損壞或重灌時不會永久卡死。
6. 解綁後必須立即撤銷舊 WireGuard peer、短期 `session_token`、WebRTC 工作階段與 Relay/TURN 授權。

## 4.4 原子配對請求交易（SQL 虛擬碼）

```sql
BEGIN;

-- 1. 依固定順序鎖定雙方設備列，避免 deadlock
SELECT id, owner_user_id, role, revoked_at
FROM devices
WHERE id IN (:controller_id, :host_id)
ORDER BY id
FOR UPDATE;

-- 檢查：兩台皆存在、未撤銷、權限合法、角色正確 (CONTROLLER / HOST)、非同一台
-- 若失敗 -> ROLLBACK 並回傳對應 400/403/404

-- 2. 寫入 PENDING 配對紀錄（Partial Unique Index 會阻擋任何併發重複配對）
INSERT INTO pairings (
  id, controller_device_id, host_device_id, status, created_by, created_at
) VALUES (
  :pairing_id, :controller_id, :host_id, 'PENDING', :actor_device_id, NOW()
);
-- 若觸發 unique_violation -> ROLLBACK，查詢衝突端並回傳
--   409 ALREADY_PAIRED_CONTROLLER 或 409 HOST_BUSY

-- 3. 寫入稽核紀錄
INSERT INTO audit_logs (actor_device_id, target_id, action, metadata)
VALUES (:actor_device_id, :pairing_id, 'PAIR_REQUEST', :metadata);

COMMIT;
```

## 4.5 統一 UI 連線狀態列舉

`IDLE`、`AUTHENTICATING`、`PAIRING`、`CONNECTING`、`CONNECTED`、`RECONNECTING`、`DISCONNECTING`、`DISCONNECTED`、`ERROR`

錯誤訊息須可理解，例如：設備離線（等待重連）、配對已解除、配對已撤銷、權限不足、Relay 不可用、TURN 不可用、NAT 設定失敗、DNS 不可用。

---

# 5. REST API 與 WebSocket 信令契約

所有 API 均須經 TLS 保護並驗證登入身分、設備身分（含未撤銷檢查）及授權範圍。

## 5.1 REST API

| Method | Path | 說明 | 成功回應 | 主要錯誤碼 |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/register` | 註冊帳號 | `201` `{ user_id, access_token }` | `409 EMAIL_EXISTS` |
| `POST` | `/api/auth/login` | 帳號登入（預留 MFA） | `200` `{ user_id, access_token }` | `401 INVALID_CREDENTIALS` |
| `POST` | `/api/devices/register` | 首次安裝註冊設備與公鑰 | `201` `{ device_id, role, presence }` | `400` 參數無效 |
| `GET` | `/api/devices` | 查詢本人設備清單 | `200` `[DeviceSummary]` | `401` 未授權 |
| `PATCH` | `/api/devices/:id/role` | 設定或切換設備角色 | `200` `{ device_id, role }` | `409 ROLE_LOCKED_WHILE_PAIRED` / `400 INVALID_PLATFORM_ROLE` |
| `POST` | `/api/devices/:id/heartbeat` | 每 5–10 秒回報在線狀態 | `200` `{ presence, pairing, active_sessions }` | `401` / `403 DEVICE_REVOKED` |
| `POST` | `/api/devices/:id/revoke` | 撤銷設備並強制解除其配對 | `200` `{ revoked: true }` | `403` 無權限 |
| `GET` | `/api/hosts/available` | 查詢本人有權配對且未鎖定的受控端 | `200` `[{ device_id, device_name, platform, presence, last_seen_at }]` | `403` 非主控端 |
| `POST` | `/api/pairings` | 主控端發起配對請求（`PENDING`） | `201` `{ pairing_id, status: "PENDING" }` | `409 ALREADY_PAIRED_CONTROLLER` / `409 HOST_BUSY` / `400 SELF_PAIRING` |
| `POST` | `/api/pairings/:id/accept` | 受控端同意配對（→ `ACTIVE`） | `200` `{ pairing_id, status: "ACTIVE" }` | `403` 非目標受控端 / `409 INVALID_STATE` |
| `POST` | `/api/pairings/:id/reject` | 受控端拒絕配對（→ `REJECTED`） | `200` `{ pairing_id, status: "REJECTED" }` | `403` 非目標受控端 |
| `GET` | `/api/pairings/current` | 查詢目前設備之 `PENDING`/`ACTIVE` 配對 | `200` `PairingDetail \| null` | `401` 未授權 |
| `POST` | `/api/pairings/:id/unbind` | 任一端手動解綁（離線亦可執行） | `200` `{ pairing_id, status: "UNBOUND" }` | `403` 非配對雙方 / `404` |
| `POST` | `/api/sessions` | 依有效 `ACTIVE` 配對建立工作階段 | `201` `{ session_id, mode, session_token, wg_config?, ice_servers? }` | `403` 配對無效 / `409 HOST_OFFLINE` |
| `POST` | `/api/sessions/:id/stop` | 停止工作階段（主控停止或受控端一鍵中止） | `200` `{ session_id, status: "DISCONNECTED" }` | `403` 非本工作階段節點 |

> API 嚴禁接受前端任意指定其他使用者設備 ID 後直接建立連線；每次建立 `session` 或簽發 Relay/TURN 憑證都必須由伺服器重新驗證該設備未撤銷且 `pairing.status === 'ACTIVE'`。

## 5.2 WebSocket 信令契約（`/ws/signaling`）

- **連線驗證**：攜帶有效裝置憑證與 TLS（`wss://`）。
- **Server → Client 事件**：
  - `HOST_LIST_UPDATED`：受控端上下線或鎖定狀態變更。
  - `PAIRING_REQUESTED`：通知受控端有新的配對請求，需彈出同意／拒絕介面。
  - `PAIRING_ACTIVATED`：通知雙方配對已生效，可開始啟動 Gateway / Desktop。
  - `PAIRING_REJECTED` / `PAIRING_UNBOUND` / `PAIRING_REVOKED`：通知雙方立即停止隧道與桌面串流、清除暫存憑證。
  - `PEER_PRESENCE_CHANGED`：通知已配對對象 `ONLINE` / `OFFLINE`（**不解除配對**，觸發 UI 狀態更新與自動重連）。
  - `SESSION_STOPPED`：通知雙方工作階段已停止或遭受控端一鍵中止。
  - `WG_ENDPOINT_UPDATE`：交換 WireGuard peer 連線端點與 Relay 切換協商資訊。
  - `SIGNAL_OFFER` / `SIGNAL_ANSWER` / `SIGNAL_ICE`：轉發 WebRTC 協商封包。

---

# 6. 安全、隱私與合規要求

安全功能屬於首版必要需求，不可延後到最後補上。

1. **身分驗證與授權**：支援帳號登入（預留 MFA），實作登入防暴力破解、API Rate Limit 與異常設備封鎖。
2. **設備金鑰不離機**：每台設備獨立產生非對稱金鑰，私鑰僅存於作業系統安全儲存（Windows DPAPI / macOS Keychain），**永不上傳伺服器、永不寫入 log**。
3. **傳輸加密**：控制平面強制 TLS 1.3；VPN 強制 WireGuard 加密；遠端桌面強制 WebRTC DTLS/SRTP；Relay 僅轉送端到端加密流量。
4. **雙向知情與控制權**：配對須由受控端明確同意；桌面被控時台北端必須顯示連線者、開始時間、連線模式及「一鍵中止」按鈕。
5. **最小權限與資料最小化**：Windows 服務採最小權限；不記錄瀏覽內容、鍵盤輸入或螢幕畫面；稽核僅記錄必要事件。
6. **預設關閉高風險附屬功能**：剪貼簿同步與檔案傳輸預設關閉，需使用者明確授權才開啟。
7. **供應鏈與更新安全**：桌面應用程式與更新檔須具程式碼簽章、雜湊驗證與安全回滾機制。
8. **法規與合規提醒**：跨境網路連線可能涉及使用地與服務提供地之法律、電信、資安與資料保護規範。正式部署前，應由熟悉兩岸相關規範的專業人士確認用途與部署方式；不得將產品定位為規避法律或未經授權存取網路的工具。

---

# 7. UI 頁面規劃

1. **首次啟動設定精靈**：選擇角色（主控端／受控端）→ 註冊／登入 → 設定設備名稱 → 顯示本機作業系統與支援功能 → 產生設備金鑰並註冊 → 進入主畫面。
2. **主控端主畫面**：我的設備名稱與在線狀態、當前配對卡片（離線時顯示「對方離線（已配對，等待重連）」）、未配對時顯示可用受控端清單、模式開關（台灣網路出口 / 遠端桌面）、連線/中斷按鈕、延遲/流量/出口 IP/通道類型（P2P 或 Relay）、解綁與設備管理。
3. **受控端主畫面**：設備名稱與在線狀態、配對請求同意／拒絕提示、已配對主控端資訊、網路出口服務開關、遠端桌面服務開關、「正在被控制」明顯狀態列、**一鍵中止所有工作階段**按鈕、解綁與撤銷設備。
4. **網路與連線診斷頁**：顯示 WireGuard 隧道狀態、DNS 測試結果、P2P/Relay 切換狀態、Windows NAT 健康檢查與最近錯誤原因。

---

# 8. 分階段開發計畫與驗收里程碑

> 採用**每個 Phase 完成、測試、提交 Git，並等待使用者確認後才進入下一階段**的節奏。禁止一次要求 AI 產生全部程式碼。

| Phase | 目標與主要交付 | 驗收標準 |
| :--- | :--- | :--- |
| **Phase 0：專案初始化與技術 PoC** | 建立 Monorepo 與 Tauri 2 空殼；驗證 Win/macOS 編譯；實測 WireGuard Windows/macOS、台北 Windows NAT/Forwarding 備份復原、DXGI + WebRTC 擷取與編碼可行性（含 UAC 限制）。交付：`docs/ARCHITECTURE.md`、`docs/TECHNICAL_DECISIONS.md`、`docs/RISK_REGISTER.md` | 三種平台均可啟動；關鍵技術限制、跨海 UDP/Relay 策略與 PoC 結論有書面紀錄 |
| **Phase 1：共用協定、控制平面與 1:1 排他鎖** | 實作 `packages/protocol`、`services/control-plane`、PostgreSQL migrations（含 Partial Unique Indexes）、帳號登入、設備註冊、WS Presence、原子配對/同意/拒絕/手動解綁/撤銷 API 與稽核日誌 | 單元測試與併發壓測通過：兩台主控搶配同一受控端恰好 1 成功 1 回 `409`；離線逾時不自動解綁；私鑰不上傳；未授權帳號無法操作他人設備 |
| **Phase 2：雙端桌面 UI 與角色／配對流程** | 實作首次設定精靈、主控／受控主畫面、角色切換鎖定、本機安全儲存抽象層（DPAPI/Keychain）、配對請求同意/拒絕、對方離線等待重連狀態、手動解綁 UI（繁體中文，預留英文語系） | 三種平台重啟後保留身分與角色；已配對禁止切換角色；離線後 UI 顯示「等待重連」且未釋放鎖定；任一端可手動解綁（含離線時） |
| **Phase 3：連線協商、P2P 與 Relay 基礎** | 實作 `connection-core`、`wireguard-adapter`、短期 `session_token`、P2P 優先與加密 Relay 備援、自架 `coturn` STUN/TURN 設定、心跳與指數退避自動重連、診斷工具 | 兩端網路允許時建立加密通道；P2P 失敗可切換 Relay；斷線後自動重連；解綁或撤銷後舊憑證立即失效 |
| **Phase 4：台北受控端遠端桌面（WebRTC）** | 實作 DXGI 畫面擷取、H.264/VP8 編碼、WebRTC Host/Viewer、DataChannel 鍵鼠注入、720p/1080p 預設、DPI 縮放處理、台北端「正在被控制」提示與一鍵中止 | 上海 Win/macOS 可操作台北 Windows 桌面；台北端明確顯示被控狀態；一鍵中止後上海立即斷開；無授權設備無法建立視訊工作階段 |
| **Phase 5：台灣網路出口（WireGuard Gateway）** | 實作台北 Windows IP forwarding 與可回滾 NAT/防火牆管理、上海端 Win/macOS TUN 虛擬網卡、IPv4 全流量與分流、DNS 洩漏檢查、Kill Switch、異常自動回復 | 上海端外部 IP 測試顯示台北公網 IP；無非預期 DNS 洩漏；停止隧道後路由完全復原；NAT 失敗不破壞台北原有網路；IPv6 未驗證前明確標示或安全阻擋 |
| **Phase 6：整合測試、打包簽章與部署** | 產出 Windows 安裝包與 macOS DMG、更新/回滾機制、後端/Relay/TURN Docker 部署文件、監控告警、壓力與斷線重啟測試。交付：`README.md`、`docs/USER_GUIDE.md`、`docs/DEPLOYMENT.md`、`docs/SECURITY.md` | 全新安裝 → 登入 → 配對同意 → 桌面與 VPN 連線 → 斷線自動重連 → 手動解綁 → 重新配對全流程通過；升級不遺失身分；解除安裝完整清除虛擬網卡與路由 |

---

# 9. 總體可勾選驗收標準（Acceptance Criteria）

- [ ] **AC-01 角色設定與鎖定**：新安裝設備可設為 `CONTROLLER` 或 `HOST`；`PENDING`/`ACTIVE` 期間 UI 與 API 皆阻擋切換角色（`409 ROLE_LOCKED_WHILE_PAIRED`）。
- [ ] **AC-02 租戶隔離與受控端同意**：主控端僅能看到有權存取的受控端；發起配對後須經受控端明確同意才進入 `ACTIVE`。
- [ ] **AC-03 併發排他配對**：兩台主控端同時對同一受控端發起配對，恰好 1 筆成功，另一筆回傳 `409 HOST_BUSY`。
- [ ] **AC-04 主控端單一連線**：已配對主控端再向其他受控端發起配對必須回傳 `409 ALREADY_PAIRED_CONTROLLER`。
- [ ] **AC-05 斷線保留配對與自動重連**：切斷任一端網路超過心跳逾時後，`presence` 改為 `OFFLINE`、`session` 進入 `RECONNECTING`，但 `pairing` 仍保持 `ACTIVE` 不被他人搶占；網路恢復後自動重連。
- [ ] **AC-06 手動解綁與離線解綁**：任一端手動解綁（即使對方處於離線）後，立即撤銷所有 `session_token`、WireGuard peer 與 TURN/Relay 授權，雙方才可重新配對。
- [ ] **AC-07 遠端桌面與安全中止**：上海 Win/macOS 可流暢操作台北 Windows 桌面與瀏覽器；台北端清楚顯示正在被控制，點擊「一鍵中止」後上海端立即失去控制。
- [ ] **AC-08 台灣網路出口**：啟用 WireGuard 全流量或分流後，上海端查詢外部 IP 顯示台北端台灣 IP；停止或異常中斷時路由正確復原，不破壞台北端網路。
- [ ] **AC-09 Relay / TURN 備援**：在無法 P2P 直連的模擬網路環境下，Gateway 與 WebRTC 皆能切換至加密 Relay / TURN 並維持可用。
- [ ] **AC-10 安全底線**：私鑰不離機、不寫入日誌；剪貼簿與檔案傳輸預設關閉；稽核日誌完整記錄配對、連線、中止與解綁事件且不含秘密。

---

# 10. 給 Antigravity IDE 的總控開發提示詞

將本文件存於專案 `docs/DEVELOPMENT_SPEC.md` 後，可直接將以下提示詞貼給 Antigravity IDE 開始執行：

```text
你是資深跨平台桌面應用程式工程師、Rust 工程師、網路與 WebRTC 工程師及資安架構師。

請完整閱讀 docs/DEVELOPMENT_SPEC.md，將它視為 TaiwanLink 專案的唯一權威規格與驗收依據。

已定案之關鍵架構決策（不得擅自變更）：
1. 台灣網路出口採用 WireGuard 全流量／分流 VPN，搭配加密 Relay 備援與可回滾的 Windows NAT／路由復原機制。
2. 遠端桌面採用自建 WebRTC（DXGI + H.264/VP8 + ICE/STUN/TURN + DataChannel 鍵鼠注入），不引入 AGPLv3 第三方桌面套件。
3. 斷線語意為「斷線不等於解綁」：心跳逾時僅改變 presence 為 OFFLINE 並觸發自動重連，唯有任一端手動解綁、撤銷設備或管理員強制解除才釋放 1:1 配對鎖定。

強制開發規則：
1. 嚴格依照 Phase 0 至 Phase 6 順序開發，一次只執行一個 Phase。完成後輸出成果、測試結果、未完成事項與風險，停止並等待使用者確認後才進入下一 Phase。
2. 開始修改前先檢查現有檔案、專案結構、依賴版本與 Git 狀態，不得覆蓋或刪除無關檔案。
3. 禁止一次生成全部程式碼，禁止以假資料或 mock 成功狀態冒充真實網路連線。
4. 所有高權限系統操作必須由 Rust 後端或受限系統服務執行；React 前端不得任意執行 shell 命令。
5. 一對一配對限制必須在 PostgreSQL 交易與 Partial Unique Index 層級實施，不可只靠前端限制。
6. 所有設備與連線皆須驗證身分與有效配對。私鑰永不上傳伺服器、永不寫入 log。
7. 任何修改 Windows 路由、NAT、防火牆或系統服務的操作，都必須具備備份、失敗自動回滾與解除安裝復原機制。
8. 未經可重現測試證明前，不得宣稱 IPv6、DNS 防洩漏、Kill Switch、P2P 或 Relay 已完成。
9. UI 須支援繁體中文並預留英文語系。
10. 每個 Phase 結束前必須執行 lint、typecheck、unit tests、build 與相關整合測試。

每個 Phase 的標準流程：
A. 列出本 Phase 目標、預計新增/修改檔案與技術風險。
B. 實作最小但完整的可執行功能。
C. 執行測試並修正所有錯誤。
D. 更新文件與 README。
E. 回報檔案清單、測試結果與待決問題，然後停止等待批准。

現在請先執行 Phase 0。不要提前實作 Phase 1 以後的功能。
```
