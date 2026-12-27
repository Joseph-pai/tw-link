# TW-SH 排他式遠端連線與出口代理系統 — 完整開發計劃說明書 (v1.0)

> **文件用途**：本說明書專為 **Antigravity IDE** 設計，採用規格驅動開發（Spec-Driven Development）結構，IDE 可依章節順序直接生成專案骨架、型別定義、後端 API、客戶端 UI 與測試程式。

---

## 1. 專案目標與核心邊界

### 1.1 業務目標
1. **跨區網路出口**：上海端安裝程式後，可透過台北端電腦連結台灣 Internet。
2. **跨平台遠端操作**：上海端（**Windows / macOS**）可直接使用台北端（**Windows**）上安裝的應用程式與瀏覽器網頁。
3. **角色可配置與嚴格 1 對 1 排他綁定**：
   - 任何裝置安裝後皆可設定為 **主控端 (`controller`)** 或 **受控端 (`agent`)**。
   - 主控端可瀏覽線上可用的受控端並任選一台建立連線。
   - **排他原則**：同一時間，一台主控端只能綁定一台受控端，一台受控端也只能被一台主控端綁定。
   - 必須執行 **解綁 (`release`)** 或觸發租約逾時回收後，雙方才能重新選擇其他節點綁定或切換角色。

### 1.2 非目標（v1.0 暫不納入，避免範圍膨脹）
- 不實作一對多畫面廣播或多主控端協作控制。
- 不實作無伺服器（Pure P2P）的去中心化節點探索（仍需輕量控制平面負責排他鎖與信令）。
- 檔案雙向高速同步與剪貼簿歷史記錄列為 v1.1 選配。

---

## 2. 系統架構設計

系統採用 **控制平面（Control Plane）** 與 **資料平面（Data Plane）** 分離架構：

```text
[上海主控端 Win/macOS]                      [台北受控端 Windows]
  ├── Desktop UI (Tauri + React/TS)           ├── Agent Service (Rust/Go)
  ├── Local SOCKS5 Proxy Client               ├── DXGI Screen Capture & Input Inject
  └── WebRTC / Encrypted Tunnel               └── Controlled SOCKS5 Egress + WebRTC
           │        ▲                                  │        ▲
           │ HTTPS/WS│                                  │ HTTPS/WS│
           ▼        │ (P2P / TURN 加密資料通道)           ▼        │
        [Control Plane 控制與信令伺服器] ◄───────────────┘
          ├── 節點註冊 / 角色管理 / 心跳租約
          ├── 1:1 排他綁定原子鎖 (DB/Redis)
          └── WebRTC SDP/ICE 信令與狀態推播
```

### 2.1 建議技術棧
| 層級 | 建議技術 | 選型理由 |
| :--- | :--- | :--- |
| **上海主控端 (Win/macOS)** | Tauri + React + TypeScript | 單一程式碼庫支援 Windows 與 macOS，記憶體佔用低於 Electron，利於本機代理與系統匣管理 |
| **台北受控端 (Windows)** | Rust 或 Go（Windows Service） | 易於呼叫 Win32 / DXGI Desktop Duplication API，可常駐背景並自動重啟 |
| **控制平面 (Control Plane)** | Node.js (Fastify + TypeScript) 或 Go | 開發快速、WebSocket 信令成熟，容易實作原子排他鎖 |
| **資料庫 / 鎖** | PostgreSQL（或 SQLite PoC）+ Redis | 支援交易級原子條件更新與 TTL 租約自動過期 |
| **遠端畫面與資料通道** | WebRTC（DataChannel + Video Track） | 內建 ICE/STUN/TURN NAT 穿透與 DTLS/SRTP 加密 |
| **台灣出口代理** | 隧道內建 SOCKS5 / HTTP Proxy | 僅在綁定期間啟用，搭配 Kill Switch 防止直連洩漏 |

---

## 3. Monorepo 目錄結構

請 Antigravity IDE 優先建立以下目錄結構：

```text
tw-sh-remote/
├── package.json
├── pnpm-workspace.yaml
├── packages/
│   └── protocol/                  # 共用型別、狀態機、API Schema、錯誤碼
│       ├── src/
│       │   ├── types.ts
│       │   ├── state-machine.ts
│       │   ├── errors.ts
│       │   └── index.ts
│       └── package.json
├── services/
│   └── control-plane/             # 控制與信令伺服器
│       ├── src/
│       │   ├── index.ts
│       │   ├── db/                # Schema、Repository、原子排他鎖
│       │   ├── routes/            # nodes, agents, bindings, health
│       │   ├── ws/                # signaling hub & heartbeat timeout worker
│       │   └── middleware/        # auth, rate-limit, audit-log
│       ├── tests/                 # 併發搶占與租約回收測試
│       └── package.json
├── apps/
│   ├── desktop-client/            # 主控端 UI (Windows / macOS)
│   │   ├── src/
│   │   │   ├── pages/             # RoleSetup, AgentList, ActiveSession, Settings
│   │   │   ├── components/
│   │   │   ├── services/          # API Client, WS Client, WebRTC, Proxy Toggle
│   │   │   └── state/
│   │   └── src-tauri/
│   └── win-agent/                 # 台北受控端 (Windows)
│       ├── src/
│       │   ├── main.rs            # 啟動、本機設定、角色判斷
│       │   ├── heartbeat.rs       # 心跳與租約續期
│       │   ├── signaling.rs       # WS 信令與解綁即時斷線
│       │   ├── capture/           # DXGI 畫面擷取與鍵鼠注入介面
│       │   └── proxy/             # 受控 SOCKS5 台灣出口轉發
│       └── Cargo.toml
└── docs/
    ├── api-spec.md
    └── security-checklist.md
```

---

## 4. 核心資料模型與狀態機

### 4.1 資料表 / 模型定義

#### `Node`（節點）
| 欄位 | 型別 | 說明 |
| :--- | :--- | :--- |
| `node_id` | UUID (PK) | 裝置唯一識別碼（安裝時產生並持久化） |
| `hostname` | String | 顯示名稱（如 `SH-MacBook-01`、`TPE-Win-01`） |
| `os_type` | Enum | `windows` \| `macos` |
| `region` | Enum | `TW` \| `CN` \| `OTHER` |
| `role` | Enum | `unassigned` \| `controller` \| `agent` |
| `status` | Enum | `OFFLINE` \| `ONLINE_IDLE` \| `BINDING` \| `BOUND` |
| `bound_peer_id` | UUID? | 目前綁定對象之 `node_id` |
| `last_heartbeat` | Timestamp | 最後一次心跳時間 |
| `lease_expires_at` | Timestamp? | 租約到期時間（預設 `now + 30s`） |
| `device_token_hash` | String | 驗證用雜湊憑證 |

#### `Binding`（綁定紀錄）
| 欄位 | 型別 | 說明 |
| :--- | :--- | :--- |
| `binding_id` | UUID (PK) | 綁定唯一識別碼 |
| `controller_id` | UUID (FK) | 上海主控端 |
| `agent_id` | UUID (FK) | 台北受控端 |
| `state` | Enum | `ACTIVE` \| `RELEASING` \| `RELEASED` |
| `egress_enabled` | Boolean | 是否啟用台灣 Internet 出口代理 |
| `session_token` | String | 短期隧道/信令授權憑證 |
| `created_at` | Timestamp | 建立時間 |
| `released_at` | Timestamp? | 解除時間 |
| `release_reason` | String? | `USER_ACTION` \| `HEARTBEAT_TIMEOUT` \| `ADMIN_FORCE` |

#### `AuditLog`（稽核日誌）
- `id`, `actor_node_id`, `target_node_id`, `action` (`REGISTER` / `ROLE_CHANGE` / `BIND_OK` / `BIND_DENIED` / `RELEASE` / `TIMEOUT_RELEASE`), `ip_address`, `metadata`, `created_at`

### 4.2 嚴格 1 對 1 狀態機規則

```text
UNASSIGNED ──(選擇角色)──► ONLINE_IDLE
ONLINE_IDLE ──(acquire 成功)──► BOUND
BOUND ──(release 或心跳逾時 TTL)──► ONLINE_IDLE
ONLINE_IDLE ──(心跳中斷)──► OFFLINE
OFFLINE ──(恢復心跳)──► ONLINE_IDLE
```

**不變量（Invariants）**：
1. 處於 `BOUND` 狀態的節點，**禁止**切換角色（回傳 `409 ROLE_LOCKED_WHILE_BOUND`）。
2. 處於 `BOUND` 狀態的 `controller`，**禁止**對另一個 `agent` 發起綁定（回傳 `409 ALREADY_BOUND_CONTROLLER`）。
3. 處於 `BOUND` 狀態的 `agent`，**禁止**接受其他 `controller` 的綁定（回傳 `409 AGENT_BUSY`）。
4. 任何一端（主控端或受控端）皆可主動發起解綁，解綁後雙方立即撤銷 `session_token` 並關閉資料通道。

---

## 5. REST API 與 WebSocket 信令契約

### 5.1 REST API
| Method & Path | 說明 | 成功回應 | 主要錯誤碼 |
| :--- | :--- | :--- | :--- |
| `POST /api/nodes/register` | 首次安裝註冊節點 | `201` `{ node_id, device_token }` | `400` 參數無效 |
| `POST /api/nodes/role` | 設定或切換角色 | `200` `{ role, status }` | `409 ROLE_LOCKED_WHILE_BOUND` |
| `POST /api/nodes/heartbeat` | 每 5 秒上報狀態並續期租約 | `200` `{ status, bound_peer_id, lease_expires_at }` | `401` 未授權 |
| `GET /api/agents/online` | 取得線上受控端清單 | `200` `[{ node_id, hostname, region, status }]` | `403` 非主控端 |
| `POST /api/bindings/acquire` | 原子建立 1 對 1 綁定 | `200` `{ binding_id, agent_id, session_token, ice_servers }` | `409 ALREADY_BOUND_CONTROLLER` / `409 AGENT_BUSY` / `404 AGENT_OFFLINE` |
| `POST /api/bindings/release` | 主動解除當前綁定 | `200` `{ binding_id, state: "RELEASED" }` | `404 NO_ACTIVE_BINDING` |
| `POST /api/bindings/egress` | 開關台灣出口代理模式 | `200` `{ egress_enabled }` | `403` 非本次綁定節點 |

### 5.2 原子綁定演算法（虛擬碼）
```sql
BEGIN;
-- 1. 確認主控端未綁定且在線
UPDATE nodes SET status = 'BOUND', bound_peer_id = :agent_id
WHERE node_id = :controller_id AND role = 'controller' AND status = 'ONLINE_IDLE';
-- 若受影響列數 != 1 -> ROLLBACK 並回傳 409 ALREADY_BOUND_CONTROLLER

-- 2. 確認受控端未綁定且在線
UPDATE nodes SET status = 'BOUND', bound_peer_id = :controller_id
WHERE node_id = :agent_id AND role = 'agent' AND status = 'ONLINE_IDLE';
-- 若受影響列數 != 1 -> ROLLBACK 並回傳 409 AGENT_BUSY

-- 3. 建立 ACTIVE 綁定紀錄與 session_token
INSERT INTO bindings (...) VALUES (...);
INSERT INTO audit_logs (...) VALUES (...);
COMMIT;
```

### 5.3 WebSocket 信令 (`/ws/signaling`)
- **連線驗證**：攜帶 `Authorization: Bearer <device_token>`。
- **下行事件（Server → Client）**：
  - `AGENT_LIST_UPDATED`：受控端上下線或忙碌狀態變更。
  - `BINDING_ESTABLISHED`：通知受控端準備建立 WebRTC 連線。
  - `BINDING_RELEASED`：通知雙方立即斷開畫面與代理隧道。
  - `SIGNAL_OFFER` / `SIGNAL_ANSWER` / `SIGNAL_ICE`：轉發 WebRTC 協商封包。
  - `EGRESS_STATE_CHANGED`：同步台灣出口代理開關狀態。

---

## 6. 關鍵技術與跨區連線策略

1. **遠端畫面與操作（台灣端程式 / 網頁）**：
   - 台北 Windows 受控端以 DXGI 擷取螢幕，透過 H.264/VP8 壓縮經 WebRTC Video Track 傳送。
   - 上海端鍵鼠事件透過可靠/低延遲 DataChannel 送至台北端注入。
   - 建議初期提供「流暢優先 (720p/30fps)」與「清晰優先 (1080p/30fps)」兩組預設值。
2. **台灣 Internet 出口代理（Egress Proxy）**：
   - 僅當 `binding.state === 'ACTIVE'` 且 `egress_enabled === true` 時，台北端啟動受限的 SOCKS5 轉發，並經由加密 DataChannel/隧道回傳上海端。
   - 上海端本機提供 `127.0.0.1:10808`（可設定）供系統代理或瀏覽器使用。
   - **Kill Switch**：若偵測到隧道斷線或收到 `BINDING_RELEASED`，立即關閉本機轉發埠，避免流量意外走回直連。
3. **安全與合規檢查清單**：
   - 全程使用 TLS 1.3（REST/WSS）與 DTLS/SRTP（WebRTC）。
   - `session_token` 綁定 `binding_id` 並具短效期，解綁即刻失效。
   - 控制平面實作 API Rate Limit 與異常重複搶占紀錄。

---

## 7. 分階段開發里程碑（給 Antigravity IDE 的執行順序）

| 階段 | 工期 | 交付物 | 驗證方式 |
| :--- | :--- | :--- | :--- |
| **Phase 1：共用協定與控制平面** | Day 1–2 | `packages/protocol`、`services/control-plane`（含 DB Schema、原子鎖、WS Hub） | 單元測試 + 併發搶占壓測腳本 |
| **Phase 2：台北受控端核心** | Day 3–5 | `apps/win-agent`（角色設定、心跳、信令連線、畫面擷取與鍵鼠骨架） | 本機/內網可顯示受控端上線與狀態切換 |
| **Phase 3：上海主控端 UI** | Day 6–8 | `apps/desktop-client`（角色精靈、受控端列表、綁定/解綁鎖定 UI、遠端視窗） | Win/macOS 可選擇受控端、綁定並操作畫面 |
| **Phase 4：台灣出口代理與容錯** | Day 9–10 | SOCKS5 隧道整合、Kill Switch、斷線重連、租約逾時自動回收、稽核日誌 | 實測查詢台灣出口 IP、拔線後逾時釋放 |
| **Phase 5：打包與端到端驗收** | Day 11–12 | Windows 安裝檔、macOS DMG 打包設定與部署手冊 | 完整跑過第 8 節驗收標準 |

---

## 8. 驗收標準 (Acceptance Criteria)

- [ ] **AC-01 角色設定與鎖定**：新安裝節點可選為主控端或受控端；綁定期間 UI 與 API 皆阻擋切換角色。
- [ ] **AC-02 併發排他綁定**：兩台主控端同時對同一台受控端發送 `POST /api/bindings/acquire`，恰好 1 台回傳 `200 OK`，另一台回傳 `409 AGENT_BUSY`。
- [ ] **AC-03 主控端單一連線**：主控端已綁定受控端 A 時，發起綁定 B 必須回傳 `409 ALREADY_BOUND_CONTROLLER`；執行 `release` 後可立即綁定 B。
- [ ] **AC-04 心跳逾時回收**：強制切斷其中一端網路，超過 TTL（30 秒）後，控制平面自動釋放綁定並將另一端恢復為 `ONLINE_IDLE`。
- [ ] **AC-05 台灣應用程式操作**：綁定期間，上海端（Windows 與 macOS）皆可流暢操作台北端 Windows 桌面軟體與瀏覽器網頁。
- [ ] **AC-06 台灣 Internet 出口**：啟用出口代理後，上海端透過本機代理埠查詢外部 IP 應顯示台北端台灣 IP；解綁後代理即刻停止。