# 上海－台北雙端遠端連線系統
## Antigravity IDE 開發規劃書

- 文件版本：1.0
- 建議專案代號：TaiwanLink
- 文件用途：提供 Antigravity IDE 作為分階段開發規格與驗收依據
- 目標平台：上海端 Windows / macOS；台北端 Windows
- 核心能力：台灣網路出口、遠端桌面、設備配對與連線管理

---

# 1. 專案目標與範圍

開發一套桌面應用程式，安裝在上海端與台北端電腦後，讓使用者能透過經授權的加密連線：

1. 讓上海端電腦的網路流量經由台北端 Windows 電腦及其台灣網路出口連線。
2. 讓上海端遠端觀看及操作台北端 Windows 桌面，使用台北端已安裝的程式及瀏覽器。
3. 讓每台安裝程式的設備選擇「主控端」或「受控端」角色。
4. 主控端可從已註冊且可配對的受控端清單選擇設備。
5. 系統嚴格維持一對一配對：每台設備同一時間最多只能有一個有效配對對象。
6. 解綁後，設備才可重新選擇其他設備配對。
7. 連線中斷時可自動重連；使用者可隨時停止連線、解綁或撤銷設備授權。

## 1.1 兩種不同的使用模式

### A. 台灣網路出口（Gateway / VPN）

上海端的指定網路流量經由加密隧道送到台北端，再由台北端 Windows 電腦轉送至 Internet。網站看到的出口 IP，正常情況下會是台北端網路的公網 IP。

建議提供：
- 全流量模式（Full Tunnel）：上海端預設 IPv4/IPv6 網路流量經台北端出口。
- 分流模式（Split Tunnel）：只有指定網段或目的地走隧道。
- DNS 設定及 DNS 洩漏檢查。
- 連線狀態、流量、延遲及出口 IP 顯示。
- 斷線保護選項（Kill Switch）：使用者啟用後，隧道中斷時阻止指定流量意外改走上海端本地出口；必須明確告知使用者並提供復原方式。

### B. 台北遠端桌面（Remote Desktop）

上海端接收台北端 Windows 桌面影像並回傳鍵盤、滑鼠操作。程式實際執行在台北端，上海端只負責顯示及控制。

建議提供：
- 桌面串流、解析度與畫質調整。
- 鍵盤、滑鼠、剪貼簿（可選擇停用）。
- 多螢幕選擇（後續版本）。
- 遠端端點明確顯示「正在被控制」及一鍵中止。
- 不預設傳送檔案；檔案傳輸需另行授權並記錄。

**重要：VPN 網路出口與遠端桌面是兩種不同技術。VPN 不會自動讓上海端看到台北端桌面；遠端桌面也不會自動把上海端所有網路流量改由台北端出口。兩者應共用配對、身分驗證及連線管理，但分開實作。**

---

# 2. 建議技術架構

## 2.1 高層架構

```text
┌──────────────────────────────┐
│ 上海端主控程式                │
│ Windows / macOS              │
│                              │
│ UI：設備清單、配對、連線狀態  │
│ VPN Client / TUN              │
│ Remote Desktop Viewer        │
└──────────────┬───────────────┘
               │ TLS 控制訊號 / 加密資料通道
               │ P2P 優先；必要時 Relay
┌──────────────▼───────────────┐
│ 雲端控制平面                  │
│                              │
│ Authentication / Device API  │
│ Pairing & Authorization      │
│ Presence / Signaling         │
│ Audit Log                    │
│ Relay Coordination           │
└──────────────┬───────────────┘
               │
               │ 台北端主動建立向外連線
┌──────────────▼───────────────┐
│ 台北端受控程式                │
│ Windows                      │
│                              │
│ VPN Gateway / NAT            │
│ Remote Desktop Host          │
│ Device Agent / Service       │
└──────────────┬───────────────┘
               │
       ┌───────┴────────┐
       │                │
  台北端 Internet    台北端 Windows 桌面
```

## 2.2 桌面應用程式

建議採用：

- **Tauri 2 + React + TypeScript**：跨平台桌面 UI，上海端支援 Windows/macOS，台北端先支援 Windows。
- **Rust 核心服務**：負責設備身分、連線生命週期、VPN/桌面模組協調、系統服務呼叫及安全檢查。
- **Windows Service**：台北端背景代理程式，支援開機啟動、登入前待命、權限隔離及安全更新。
- **macOS Helper**：上海端只需要主控功能；管理 VPN 虛擬介面及系統路由時，需處理管理員授權與 macOS 網路權限。

不建議讓 React 前端直接執行系統管理命令。所有高權限操作必須由 Rust 後端或獨立系統服務執行，並採用白名單命令及參數驗證。

## 2.3 VPN / 網路出口技術

建議以 **WireGuard** 作為第一版 VPN 資料通道基礎，不自行設計加密協定。

主要元件：
- WireGuard tunnel interface。
- 台北端 WireGuard peer。
- 上海端 WireGuard peer。
- 台北端 IP forwarding 與 NAT。
- 控制平面負責發放短期連線設定、peer 公鑰及撤銷授權。
- P2P 直連優先；無法直連時，使用加密 Relay 轉送封包。

注意：
- WireGuard 本身不提供帳號系統、設備目錄、配對流程或 NAT 設定管理，這些必須由本專案控制平面完成。
- 台北端 Windows 必須正確啟用封包轉送及 NAT，並處理 Windows Defender Firewall。
- 全流量模式需完整處理 IPv4、IPv6、DNS、MTU、路由回復及斷線保護。
- 第一版可先驗證 IPv4 Full Tunnel；IPv6 不可假裝已支援，必須測試完成後才在 UI 開啟。
- 不要只靠 Windows Internet Connection Sharing 作為唯一方案；應封裝可檢查、可回復的 NAT 設定策略，並在不支援的 Windows 版本上清楚顯示限制。

## 2.4 遠端桌面技術

遠端桌面建議不要自行從零實作完整影音串流與遠端輸入系統。先做技術選型 PoC：

**優先評估：RustDesk 自架伺服器／客戶端整合。**
- 可降低自行開發桌面擷取、編碼、輸入事件、NAT 穿透及 Relay 的工作量。
- 需先確認授權條款、商標、客製化及再散布義務。
- 不可假設可以直接把 RustDesk 程式碼任意嵌入閉源產品；由開發者確認所採用版本及授權要求。
- 若無法接受授權條款，再評估 WebRTC 桌面串流方案。

**備選：WebRTC 自行開發。**
- 台北端擷取桌面（Windows Desktop Duplication API 等）。
- H.264/VP8/VP9 編碼及自適應碼率。
- WebRTC ICE/STUN/TURN 建立 P2P 或 Relay 連線。
- 上海端解碼顯示，回傳鍵盤滑鼠事件。
- 開發及維護成本明顯較高，列為第二階段以後的選項。

Windows RDP 可作為內部測試或企業環境備援，但 Windows Home 通常不能作為原生 RDP Host；不應把 RDP 當成所有 Windows 版本都可用的唯一方案。

## 2.5 控制平面與後端

建議：
- Backend：Go 或 TypeScript/NestJS。若團隊希望 VPN/網路服務整體偏 Rust，也可採 Rust；第一版以熟悉度及開發速度為優先。
- Database：PostgreSQL。
- Presence / 暫存狀態：Redis（可延後，初期可用資料庫及 WebSocket）。
- API：HTTPS REST。
- 即時訊號：WebSocket。
- Relay：獨立服務，與控制 API 分開部署。
- 部署：可使用一般 Linux VPS / Docker；不要把長連線、UDP Relay 或高頻影音串流全部放在短生命週期 Serverless Function。

控制平面只負責身分、配對、授權、訊號與設定協商；大量資料應盡量 P2P 傳輸，否則經 Relay 轉送。若使用 Relay，需評估頻寬、流量費用、延遲及部署地區。

---

# 3. 設備角色、配對及狀態規格

## 3.1 設備角色

每次安裝建立唯一 device_id 及裝置金鑰。

角色：
- `CONTROLLER`：主控端，可搜尋並選擇受控端。
- `HOST`：受控端，提供網路出口及／或桌面服務。
- `UNASSIGNED`：尚未設定角色。

規則：
1. 未配對時可設定角色。
2. 已配對時不可直接切換角色，必須先解綁。
3. 本版本上海端允許 Windows/macOS；台北端只允許 Windows。
4. UI 顯示裝置名稱、作業系統、版本、上線狀態、最後上線時間及可用服務。
5. 不公開顯示敏感資訊，例如私鑰、完整內網資訊或使用者檔案路徑。

## 3.2 一對一配對規則

必須在伺服器端強制執行，不可只靠前端按鈕限制。

- 一台主控端最多一個有效受控端。
- 一台受控端最多一個有效主控端。
- 一個配對只能有一組 controller_id + host_id。
- 同一設備不得與自己配對。
- 已被其他設備配對的設備不可再次配對。
- 只有配對雙方經授權的使用者可發起解綁。
- 解綁後撤銷舊 WireGuard peer、短期 token、桌面工作階段及 Relay 授權。
- 連線中斷不等於解綁；配對關係保留，允許重連。
- 管理員強制解除必須留下稽核紀錄。

建議資料表：

### devices
- `id` UUID
- `owner_user_id`
- `device_name`
- `platform`
- `app_version`
- `role`
- `public_key`
- `status`（ONLINE/OFFLINE）
- `last_seen_at`
- `created_at`
- `revoked_at`

### pairings
- `id` UUID
- `controller_device_id`
- `host_device_id`
- `status`（PENDING/ACTIVE/UNBOUND/REVOKED）
- `created_at`
- `activated_at`
- `unbound_at`
- `created_by`

### sessions
- `id` UUID
- `pairing_id`
- `mode`（GATEWAY/DESKTOP）
- `status`（CONNECTING/CONNECTED/RECONNECTING/DISCONNECTED/FAILED）
- `started_at`
- `ended_at`
- `disconnect_reason`

### audit_logs
- `id`
- `actor_device_id`
- `action`
- `target_id`
- `timestamp`
- `metadata`（不得寫入私鑰或認證秘密）

資料庫必須透過交易及唯一性約束避免競爭條件。建議以「設備有效配對鎖定表」或 PostgreSQL partial unique index 實現：同一 controller_id 及 host_id 在有效配對狀態下都只能出現一次。配對建立必須在同一交易中鎖定雙方設備、檢查狀態、建立 pairing 並更新鎖定關係。

## 3.3 配對流程

```text
主控端登入
   │
   ▼
設定角色 CONTROLLER
   │
   ▼
查詢可配對 HOST 清單
   │
   ▼
選擇一台受控端
   │
   ▼
送出配對請求 ──────────────┐
   │                       │
   ▼                       ▼
檢查雙方是否未配對       受控端顯示請求
   │                       │
   │                       ▼
   │                    使用者同意？
   │                       │
   └─────────────── 是 ────┘
               │
               ▼
         伺服器交易建立配對
               │
               ▼
          配對狀態 ACTIVE
               │
               ▼
         可啟動 Gateway / Desktop
```

受控端必須明確同意配對。後續可由使用者設定可信任設備自動接受重新連線，但不得默認允許陌生主控端控制桌面。

## 3.4 解綁流程

1. 主控端或受控端選擇「解綁」。
2. 顯示另一端設備名稱並要求二次確認。
3. 後端檢查發起者是否為配對雙方之一或具管理權限。
4. 將 pairing 標記為 UNBOUND。
5. 終止所有 Gateway / Desktop sessions。
6. 撤銷相關 peer 設定、短期連線憑證及 Relay 權限。
7. 釋放雙方設備的配對鎖定。
8. 雙方回到未配對狀態，可重新選擇設備。

---

# 4. 安全及隱私要求

安全功能屬於第一版必要需求，不可延後到最後才補。

1. 帳號登入及多因素驗證（MFA，至少預留介面）。
2. 每台設備獨立產生私鑰，私鑰不可上傳伺服器。
3. TLS 保護控制 API；VPN 使用 WireGuard 加密。
4. 設備撤銷後，伺服器拒絕其後續認證。
5. 配對雙方必須授權；桌面控制需有明確提示及可中止機制。
6. 桌面工作階段顯示連線者、開始時間及連線模式。
7. 不提供隱藏控制、隱藏錄影或未經同意的持續監控。
8. 不記錄瀏覽內容、鍵盤輸入或畫面內容；稽核只記錄必要的連線事件。
9. 本機憑證使用 Windows DPAPI / macOS Keychain 等作業系統安全儲存。
10. 系統服務採最小權限原則；安裝、更新及移除需有清楚的權限提示。
11. Relay 優先只轉送端到端加密資料，不解密使用者流量。
12. 提供版本簽章、更新驗證及安全回滾。
13. 預設關閉剪貼簿、檔案傳輸等高風險附加能力，待使用者明確授權再啟用。
14. 設定閒置逾時、連線速率限制、登入防暴力破解及異常設備封鎖。

跨境網路連線可能涉及使用地及服務提供地的法律、電信服務、資安與資料保護規範。正式部署前，應由熟悉中國大陸及台灣相關規範的專業人士確認用途、服務模式及部署方式；不得將產品定位為規避法律或未經授權存取網路的工具。

---

# 5. UI 頁面規劃

## 5.1 首次啟動設定精靈

步驟：
1. 選擇角色：主控端／受控端。
2. 建立帳號或登入。
3. 設定設備名稱。
4. 顯示本機作業系統及支援功能。
5. 註冊設備並產生設備金鑰。
6. 完成後進入主畫面。

## 5.2 主控端主畫面

- 我的設備名稱與上線狀態。
- 當前配對設備卡片。
- 尚未配對時顯示可用受控端清單。
- 連線模式：台灣網路出口、遠端桌面。
- 連線／中斷連線按鈕。
- 網路延遲、上下行流量、連線時間。
- 解綁及設備管理。

## 5.3 受控端主畫面

- 設備名稱及線上狀態。
- 主控端設備名稱。
- 配對請求同意／拒絕。
- 網路出口服務開關。
- 遠端桌面服務開關。
- 正在連線／正在被控制提示。
- 一鍵中止所有工作階段。
- 解綁及撤銷設備。

## 5.4 連線狀態

統一狀態列舉：
- `IDLE`
- `AUTHENTICATING`
- `PAIRING`
- `CONNECTING`
- `CONNECTED`
- `RECONNECTING`
- `DISCONNECTING`
- `DISCONNECTED`
- `ERROR`

錯誤需顯示可理解的原因，例如：設備離線、配對已撤銷、權限不足、Relay 不可用、NAT 設定失敗、DNS 不可用。

---

# 6. API 初步規格

所有 API 均須驗證登入身分、設備身分及授權範圍。

| Method | Endpoint | 功能 |
|---|---|---|
| POST | `/api/auth/register` | 註冊 |
| POST | `/api/auth/login` | 登入 |
| POST | `/api/devices/register` | 註冊設備 |
| GET | `/api/devices` | 查詢本人設備 |
| PATCH | `/api/devices/{id}/role` | 設定設備角色 |
| GET | `/api/hosts/available` | 查詢可配對受控端 |
| POST | `/api/pairings` | 發起配對請求 |
| POST | `/api/pairings/{id}/accept` | 受控端同意 |
| POST | `/api/pairings/{id}/reject` | 拒絕配對 |
| GET | `/api/pairings/current` | 查詢目前配對 |
| POST | `/api/pairings/{id}/unbind` | 解綁 |
| POST | `/api/sessions` | 建立工作階段 |
| POST | `/api/sessions/{id}/stop` | 停止工作階段 |
| POST | `/api/devices/{id}/revoke` | 撤銷設備 |
| WS | `/ws/signaling` | 即時狀態及連線協商 |

API 不得接受前端任意指定其他使用者設備 ID 後直接建立連線。每次建立 session 都必須由伺服器重新驗證有效 pairing。

---

# 7. Antigravity IDE 分階段開發計畫

採用每個 Phase 完成、測試、提交 Git，再進入下一階段的方式。不要一次要求 AI 產生全部程式碼。

## Phase 0：專案檢查與技術驗證

目標：
- 建立專案目錄及架構。
- 驗證 Tauri 2 + React + TypeScript + Rust。
- 驗證 Windows / macOS 編譯。
- 進行 WireGuard Windows、WireGuard macOS 的整合可行性測試。
- 驗證台北 Windows NAT / IP forwarding。
- 遠端桌面方案完成授權與技術 PoC。

交付：
- `docs/ARCHITECTURE.md`
- `docs/TECHNICAL_DECISIONS.md`
- `docs/RISK_REGISTER.md`
- 可執行的桌面程式空殼。

驗收：
- 上海端 Windows、macOS 均可啟動。
- 台北端 Windows 可啟動。
- 技術選型、授權及平台限制有書面紀錄。
- 未完成技術驗證前，不進入完整 VPN / 桌面功能開發。

## Phase 1：桌面 UI 與設備角色

目標：
- 完成首次啟動設定精靈。
- 建立主控端／受控端角色。
- 建立設備名稱及系統資訊。
- 建立本機安全儲存抽象層。
- 完成主控端與受控端主畫面。

交付：
- Tauri 前端頁面。
- Rust command/service 層。
- 型別定義及 UI 狀態管理。
- 單元測試。

驗收：
- 三種目標平台均能正確顯示支援角色。
- 已配對時禁止直接切換角色。
- 重啟程式後角色及設備名稱保留。

## Phase 2：帳號、設備註冊及控制平面

目標：
- 建立 Backend、PostgreSQL schema。
- 建立登入、設備註冊及設備清單。
- 建立 WebSocket Presence。
- 設備上線、離線及心跳機制。
- 建立管理及稽核紀錄。

交付：
- `server/` 後端服務。
- DB migrations。
- API 文件（OpenAPI）。
- 測試資料及部署設定。

驗收：
- 多台設備可註冊及登入。
- 在線狀態可正確更新。
- 私鑰不會傳到伺服器。
- 未授權使用者不能讀取或操作他人設備。

## Phase 3：一對一配對與解綁

目標：
- 可用受控端清單。
- 發起、接受、拒絕配對。
- 後端交易與唯一性約束。
- 解綁、撤銷及重新配對。
- 斷線保留配對、重連恢復狀態。

交付：
- Pairing API。
- 配對管理 UI。
- 競爭條件測試。
- 狀態機文件。

驗收：
- 同一主控端不能配對第二台受控端。
- 同一受控端不能被第二台主控端配對。
- 兩台設備同時搶配時，只有一筆交易成功。
- 解綁後雙方可重新配對其他設備。
- 解綁後舊 session、peer 及 token 不能繼續使用。

## Phase 4：加密連線、P2P 與 Relay 基礎

目標：
- 建立連線協商及短期憑證。
- 整合 WireGuard peer 設定管理。
- 建立 P2P 優先策略。
- 建立 Relay 備援。
- 建立心跳、重連及逾時處理。

交付：
- `connection-core`。
- `wireguard-adapter`。
- `signaling-service`。
- `relay-service`。
- 連線診斷工具。

驗收：
- 可在兩端網路環境允許時建立加密通道。
- P2P 失敗時能依設定嘗試 Relay。
- 憑證撤銷後不能重新建立連線。
- 不將私鑰寫入 log。

## Phase 5：台灣網路出口（Gateway）

目標：
- 台北 Windows 啟用 IP forwarding。
- 建立可管理、可回復的 NAT。
- 上海端建立 VPN 虛擬介面。
- 完成 IPv4 全流量與分流。
- DNS、MTU、斷線保護及路由復原。

交付：
- `gateway-host`。
- `gateway-client`。
- Windows NAT 管理器。
- 網路診斷頁面。
- 安裝、升級及解除安裝腳本。

驗收：
- 上海端測試網站顯示台北端出口 IP。
- DNS 查詢符合設定，不發生非預期洩漏。
- 隧道停止後路由恢復原狀。
- NAT 設定失敗時可回復，不破壞台北端原有網路。
- 重新開機後可按使用者設定恢復服務。
- IPv6 未通過測試前，Full Tunnel UI 必須明確標示 IPv6 不支援或採取安全阻擋策略。

## Phase 6：遠端桌面

目標：
- 依 Phase 0 PoC 結果整合 RustDesk 或 WebRTC。
- 桌面影像傳輸。
- 鍵盤、滑鼠控制。
- 畫質、解析度及網路自適應。
- 受控端提示及一鍵中止。
- 工作階段權限及稽核。

交付：
- `desktop-host`。
- `desktop-viewer`。
- 桌面工作階段管理。
- 權限及提示 UI。

驗收：
- 上海端能操作台北端 Windows 桌面。
- 台北端可清楚看到遠端控制狀態。
- 受控端中止後上海端立即失去控制。
- 未授權設備無法建立桌面工作階段。
- 網路中斷可安全停止或重連，不得留下無人授權的控制工作階段。

## Phase 7：整合測試、安裝包及正式部署

目標：
- 完成三種平台安裝包。
- 簽章、更新及解除安裝。
- 後端、Relay 監控及告警。
- 壓力、斷線、重啟及安全測試。
- 使用者操作文件。

交付：
- Windows 安裝包（主控／受控依角色設定）。
- macOS 安裝包（主控端）。
- 後端及 Relay 部署文件。
- `README.md`。
- `docs/USER_GUIDE.md`。
- `docs/DEPLOYMENT.md`。
- `docs/SECURITY.md`。

驗收：
- 全新安裝、登入、配對、連線、解綁及重新配對完整通過。
- Windows/macOS 主控端均能使用支援的功能。
- 台北 Windows 受控端能提供 Gateway 及 Desktop。
- 程式升級不破壞設備身分及配對資料。
- 移除程式時清除本機隧道、路由及服務設定；需保留的資料先經使用者確認。

---

# 8. 建議專案目錄

```text
TaiwanLink/
├── apps/
│   ├── desktop/                 # Tauri + React UI
│   └── host-service/            # 台北 Windows 背景服務
├── crates/
│   ├── device-identity/         # 設備身分及金鑰
│   ├── connection-core/         # 連線狀態機
│   ├── wireguard-adapter/       # WireGuard 整合
│   ├── gateway-host/            # Windows NAT / forwarding
│   ├── desktop-host/            # 桌面擷取及控制介面
│   └── platform-windows/        # Windows 系統整合
├── server/
│   ├── api/                     # REST API
│   ├── signaling/               # WebSocket
│   ├── relay/                   # 中繼服務
│   └── migrations/              # PostgreSQL migrations
├── packages/
│   └── shared-types/            # 共用型別及 API schema
├── docs/
│   ├── ARCHITECTURE.md
│   ├── TECHNICAL_DECISIONS.md
│   ├── RISK_REGISTER.md
│   ├── USER_GUIDE.md
│   ├── DEPLOYMENT.md
│   └── SECURITY.md
├── scripts/
├── tests/
└── README.md
```

這是建議的邏輯目錄，Phase 0 應依 Tauri/Rust workspace 實際建置結果調整，不要為了完全符合目錄圖而搬動可正常運作的檔案。

---

# 9. 給 Antigravity IDE 的總控開發提示詞

將以下內容交給 Antigravity，並把本文件放在專案根目錄 `docs/DEVELOPMENT_PLAN.md`：

```text
你是資深跨平台桌面應用程式工程師、Rust 工程師、網路工程師及資安架構師。

請完整閱讀 docs/DEVELOPMENT_PLAN.md，將它視為本專案的主要需求與驗收規格。

專案目標：
開發 TaiwanLink，讓上海端 Windows/macOS 主控端透過經授權的加密連線，使用台北端 Windows 的網路出口，並可遠端操作台北端 Windows 桌面。

強制開發規則：

1. 必須嚴格依照 DEVELOPMENT_PLAN.md 的 Phase 0 至 Phase 7 順序開發。
2. 一次只執行一個 Phase。完成後先輸出成果、測試結果、未完成事項及風險，等待使用者確認才進入下一 Phase。
3. 開始修改前先檢查現有檔案、專案結構、依賴版本及 Git 狀態，不可覆蓋或刪除無關檔案。
4. 不可一次生成全部程式碼，不可用假資料或 mock 成功狀態冒充真實網路連線。
5. 每個 Phase 必須有可執行程式碼、測試及文件，不得只建立空檔案。
6. 所有系統高權限操作必須由 Rust 後端或受限的系統服務執行；前端不得任意執行 shell 命令。
7. 所有配對限制必須在後端及資料庫交易層實施，不能只依靠前端限制。
8. 所有設備及連線都必須經身分驗證與授權。私鑰不可上傳伺服器或寫入 log。
9. WireGuard 使用成熟實作，不得自行發明加密協定。
10. 遠端桌面整合必須先檢查授權及技術可行性，不得擅自複製或嵌入授權不相容的程式碼。
11. 不得宣稱 IPv6、DNS 防洩漏、Kill Switch、P2P 或 Relay 已完成，除非有可重現的測試證明。
12. 任何會改變 Windows 路由、NAT、防火牆或系統服務的操作，都必須有備份、錯誤回復及解除安裝復原機制。
13. UI 必須支援繁體中文，並預留英文語系。
14. 每個 Phase 完成後執行 lint、typecheck、unit tests、build 及相關整合測試。
15. 不得為了完成新功能而刪除既有可用功能。

每個 Phase 的工作流程：
A. 先列出本 Phase 目標、需要修改的檔案及技術風險。
B. 實作最小但完整的功能。
C. 執行測試並修正錯誤。
D. 更新文件及 README。
E. 輸出新增／修改檔案清單、測試結果、尚未解決問題。
F. 停止工作，等待使用者批准下一 Phase。

現在先執行 Phase 0。不要提前實作 Phase 1 以後的功能。
```

---

# 10. 開發與部署建議

## 10.1 不建議把所有服務部署在 Netlify

這個產品包含：
- 持續運作的設備連線。
- WebSocket 訊號。
- UDP WireGuard 通道。
- Relay 流量轉送。
- 桌面影像串流。

這些服務不適合全部依賴一般短生命週期 Serverless Function。建議將 API、Signaling、Relay 分開部署在可持續運作的伺服器或容器環境。

## 10.2 先做可行性測試，再投入完整開發

最大風險不是 UI，而是跨網路連線品質：
- 台北端是否能接受或維持必要的連線。
- 上海與台北兩端 NAT、UDP 及防火牆環境。
- 直連失敗時 Relay 是否可用。
- 台北 Windows 的 NAT 與路由能否穩定復原。
- 桌面串流的延遲、畫質及頻寬。
- 正式部署地區的法律及服務合規要求。

## 10.3 建議 MVP 優先順序

若希望降低開發風險，可先做：
1. 設備註冊、角色設定、一對一配對及解綁。
2. 先完成遠端桌面 PoC，驗證實際操作體驗。
3. 再完成 WireGuard 網路出口。
4. 最後完成 P2P/Relay 自動切換、安裝包及正式部署。

這個順序能先驗證產品最容易讓使用者感受到價值的功能，同時避免 VPN 路由問題拖累整個桌面應用程式的開發。

---

# 11. 參考技術文件

- WireGuard 官方網站：https://www.wireguard.com/
- WireGuard Windows 網路設定說明：https://github.com/WireGuard/wireguard-windows/blob/master/docs/netquirk.md
- RustDesk 官方文件：https://rustdesk.com/docs/en/
- Tauri 官方文件：https://v2.tauri.app/
- PostgreSQL 官方文件：https://www.postgresql.org/docs/

以上連結供 Phase 0 技術驗證及授權審查使用。正式開發時，應以實際選定版本的官方文件及授權條款為準。
