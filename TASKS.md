# TaiwanLink（TW-SH）開發與實測任務追蹤表 (TASKS)

- 更新日期：2026-12-29
- 遠端倉庫：`https://github.com/Joseph-pai/tw-link`
- 部署網址：`https://tw-link.netlify.app`（Netlify Functions + Neon PostgreSQL + 免費公共 STUN）

---

## 已完成項目（DONE）

- [x] **T-01 規格整合**：合併原始兩份規格書，定案 WireGuard + 自建 WebRTC +「斷線不解綁、手動解綁才釋放」（`docs/DEVELOPMENT_SPEC.md`）
- [x] **T-02 Phase 0 Monorepo 與文件**：Tauri 2 + React + TS 骨架、Rust workspace、架構／ADR／風險文件（`cd177f4`）
- [x] **T-03 Phase 1 共用協定與控制平面**：`packages/protocol`、`services/control-plane`、PostgreSQL `001_init.sql`（Partial Unique Index 1:1 排他鎖）與 12 項測試（`b249bdb`）
- [x] **T-04 Phase 2 桌面 UI 與身分抽象**：`zh-Hant`/`en` 多語系、Rust `SecureSecretStore`（私鑰遮蔽）、設定精靈與主控／受控主畫面（`aed37fc`）
- [x] **T-05 Phase 3 P2P / Relay 協商核心**：`connection-core`（指數退避）、`wireguard-adapter`、`coturn` 設定與 HMAC TURN 憑證（`609fc0a`）
- [x] **T-06 Phase 4 遠端桌面協定與 UI**：720p/1080p H.264/VP8 預設、DPI 映射、剪貼簿／檔案傳輸預設關閉、一鍵中止（`dcd9c73`）
- [x] **T-07 Phase 5 WireGuard Gateway 政策**：`platform-windows` NAT 備份回滾、IPv4 Full/Split Tunnel、IPv6 警示、DNS 洩漏檢測、Kill Switch（`666105d`）
- [x] **T-08 Phase 6 E2E 測試、Docker 與文件**：`tests/e2e-lifecycle.test.ts`、Docker Compose、CI workflow、`USER_GUIDE.md` / `DEPLOYMENT.md` / `SECURITY.md`（`85ae89b`）
- [x] **T-09 單一安裝包與雙架構 DMG CI**：GitHub Actions 自動產出 Intel Mac `.dmg`、Apple Silicon Mac `.dmg`、Windows 單一 `.exe`（內建 Host Service sidecar 與 WebView2 引導）（`f25b28d`, `060947a`）
- [x] **T-10 Netlify + Neon PostgreSQL 實機部署與接線**：`002_signaling_queue.sql`、`pg-repository.ts`、無狀態 HMAC Token、`CORS 204` 修復、CSP 修復（`6e60936`, `bff0144`, `8ec571d`, `d94005f`）
- [x] **T-11 品牌圖標與註冊登入流程驗證**：套用 `icon/twlink.png`、明確登入／註冊分頁與錯誤提示；**上海 Intel Mac 已實測註冊成功（`SH-MacBook-01`）**（`abb53a4`, `87719e0`）

---

- [x] **T-12 真實 WebRTC P2P 信令橋接**：已建立 `webrtc-session.ts`（Netlify `/api/signaling/send` + `/api/signaling/poll`、免費公共 STUN、SDP Offer/Answer、ICE 交換與 DataChannel 傳送），並整合至 `App.tsx`
- [x] **T-13 即時遠端桌面視訊播放與螢幕分享通道**：`RemoteDesktopViewer.tsx` 接入 `<video>` 播放真實串流；`HostHome.tsx` 新增一鍵「開始分享桌面畫面（WebRTC P2P 實測）」與停止／中止控制
- [x] **T-14 上海－台北雙端實機 1:1 配對驗證**：**已實測成功！** 上海 `SH-MacBook-01` 與台北 `TPE-Win-01` 透過 Netlify + Neon PostgreSQL 完成註冊、友善名稱顯示、配對成功提示與手動解綁
- [x] **T-14a 設備去重與移除舊設備**：重裝／重複登入同名設備自動複用既有紀錄不再重複出現；新增 `POST /api/devices/:id/revoke` 與清單「移除」按鈕
- [x] **T-14b 上海－台北 WebRTC 信令互通實測**：**信令已雙向打通！** 兩端成功交換 Offer/Answer/ICE，但純公共 STUN 跨區直連顯示 **`ICE: failed`**（確認需接入 TURN 中繼）

---

- [x] **T-17 接入 TURN 中繼伺服器**：已接入 Metered 新加坡 TURN（`sg.relay.metered.ca`），**上海↔台北雙端實測已成功達成 `ICE: connected`！**
- [x] **T-17c 受控端預設自動受控、手動關閉電腦共享開關與即時連線模式顯示**：後端 `heartbeat` 回傳真實 `active_sessions`、新增 `POST /api/sessions/:id/stop`；受控端預設開啟「遠端操控電腦共享」（可手動關閉且不影響台灣網路出口），並即時顯示主控端正在「使用電腦程式」或「連線上網」

- [x] **T-17b 修復 `ICE: connected` 黑畫面與重連 `ICE: failed`**：**已實測成功看到台北 Windows 桌面！**
- [x] **T-15 台北 Windows 遠端鍵鼠操控（`SendInput` / `user32.dll` FFI）**：`src-tauri/src/main.rs` 新增 `inject_remote_input`（支援滑鼠移動、左右中鍵、滾輪與鍵盤按鍵，拒絕剪貼簿與檔案傳輸），前端 `RemoteDesktopViewer` 經 DataChannel 即時送出
- [x] **T-19 版本管理與推送自動打包 CI**：升級至 `v0.2.0`、建立 `CHANGELOG.md`，並讓每次推送 `main` 或 `v*` tag 時 GitHub Actions 自動打包 Intel DMG、Apple Silicon DMG 與 Windows EXE

- [x] **T-15b 實機驗證遠端桌面畫面與操控**：**已實測確認 `STREAMING · ICE: connected` 看到台北 Windows 桌面並可使用遠端操控！**（待後續統一優化體驗）
- [x] **T-16 WireGuard Gateway 診斷與環境檢查（v0.3.0）**：新增唯讀 Tauri 命令 `get_gateway_environment`（偵測本機 `wg`/`wireguard.exe` 與 Windows IP Forwarding 狀態）與 `preview_gateway_template`（去敏設定預覽）；升級 `NetworkDiagnosticsPage.tsx` 支援全流量／分流切換、CIDR 驗證、Kill Switch 開關、即時出口 IP 檢測與環境檢查
- [ ] **T-16b 實際 WireGuard 隧道與 UDP Relay 部署實測**：需搭配支援 UDP 的 VPS 中繼節點（`services/relay`）完成整機台灣出口 IP 流量接管

- [x] **T-20a 優化切分頁自動連線、重連按鈕與受控端重試（v0.4.0）**：切到「遠端桌面預覽」自動建立 `DESKTOP` 連線、新增「重新連線桌面」按鈕、改善 `ICE: new` 提示、受控端取消分享視窗後可正常重試
- [x] **T-20b 雙出口模式選擇、WebRTC DataChannel 內建代理與日期時間顯示（v0.5.0）**：支援切換「WebRTC DataChannel 內建代理（免 VPS）」與「WireGuard VPN（需 VPS）」；新增 `fetch_egress_url` 安全代理測試、台北端無頭自動接聽 `GATEWAY` 與 `#id` 改顯示完整日期時間
- [x] **T-20c 修復 DataChannel `closed` 競態與本機出口 IP `Load failed`（v0.5.1）**：**已實測成功！** 透過 WebRTC DataChannel 查詢台北出口 IP 回傳 `36.229.225.33`（`HTTP 200 · 980ms`）
- [x] **T-20d 優化免 VPN 連線（v0.5.2）**：移除預設受阻的 Google STUN、將 TURN 置頂、`GATEWAY` 改為 `dataChannelOnly` offer
- [x] **T-20e 恢復預設直連+中繼競速與即時握手診斷（v0.5.3）**：`forceRelayMode` 預設改回 `false`（`"all"`）、新增 `WebRtcDiagnostics` 即時顯示 offer/answer 與候選位址數量、切換桌面時清除舊提示
- [x] **T-20f 彈窗放大／全螢幕／擴展螢幕與游標偏移修正（v0.6.0）**：連線後自動彈窗放大、支援縮放（自動／100%／125%／150%）、全螢幕與「擴展螢幕顯示」；修正 `object-fit: contain` 黑邊造成的游標垂直偏移，並新增「隱藏本機游標」選項
- [x] **T-20g 方案 A 本機 HTTP/HTTPS 代理（v0.7.0 / v0.7.1）**：新增零依賴 Rust `proxy_tunnel.rs`（預設 `127.0.0.1:10808`），透過 WebRTC DataChannel 轉發瀏覽器／系統 HTTP/HTTPS 流量經由台北上網（免 VPS），並保留方案 B（WireGuard VPN）選項；斷線／解綁自動停止本機代理，受控端阻擋 localhost／私網 IP；修復 Windows `E0583` 編譯錯誤
- [x] **T-20h 修復遠端桌面黑畫面彈窗與 WebRTC 協商衝突（v0.7.2）**：`RemoteDesktopViewer` 僅在收到真實畫面幀後自動彈窗並保留重連按鈕；`webrtc-session.ts` 補齊 `ontrack` 防護、區分 `conn`/`ice` 診斷、依 `offerHasVideo` 決定是否附掛視訊軌；`GATEWAY` 改回 `v0.5.1` 標準協商
- [x] **T-20i 根治信令時鐘偏差／輪詢競態、新增可下載連線 Log 與更換新圖標（v0.7.3）**：以 HTTP `Date` 標頭對齊伺服器時間避免過濾有效信令、加入 `inFlightPoll` 序列輪詢與 `processedSignalIds` 去重、信令送出重試與錯誤顯示、新增雙端可下載 `ConnectionLogPanel`（`.txt` / 複製 / 即時檢視）；以 `icon/twlink.jpeg` 轉檔更新 App 圖標
- [x] **T-20j 根治重連吃舊 Answer Bug（`offer_id` 關聯）、導引預設關閉與代理忽略名單（v0.7.4）**：由 `v0.7.3` 實機 Log 確認重連時 `afterId=0` 誤吞第一次的 `SIGNAL_ANSWER`；改為每筆 Offer/Answer/ICE 綁定唯一 `offer_id` 並延後至 Offer 送出後才開始輪詢；使用導引預設關閉；補齊 macOS 系統代理必設忽略名單與一鍵複製；**已實測 `api.ipify.org` 透過 `127.0.0.1:10808` 回傳 `36.229.221.168`（TLS 1.3 + HTTP/2）**
- [x] **T-20k 修復大型台灣網站 `Connection reset by peer` 與更換 `icon/TW-Link.png` 圖標（v0.7.5）**：分塊降至 `8 KB`（SCTP 安全範圍）、加入每連線嚴格 FIFO 佇列與 `bufferedAmount` 背壓控制、台北端優先 IPv4 與多 IP 重試、改用優雅 `Shutdown::Write`、補齊 `[PROXY]` Log；套用最新 `icon/TW-Link.png`；**已實測 `curl` 透過 `127.0.0.1:10808` 連通 `api.ipify.org`、`www.pchome.com.tw`（`200 OK`）、`www.gamer.com.tw`（`HTTP/2 200 · TPE`）**
- [x] **T-20l 根治雙重 `WebRtcPollingBridge` 造成 Chrome 零回應與佇列丟包（v0.7.6）**：新增 `activeBridgeRef` / `replaceActiveBridge` 確保單一裝置同時只有一個有效橋接（解決台北端重複回傳 Answer 與 `drain_host_tx` 綁錯橋接）；`proxy_tunnel.rs` 佇列滿改背壓等待不再丟包；連線中停用按鈕防止連點；補齊 `[HOST] 送出 tcp_opened` Log
- [x] **T-20m 根治代理與 720p 視訊搶頻寬造成 10–18s 阻塞逾時（v0.7.7）**：由雙端 `v0.7.6` Log 確認台北端 50ms 即連通目標網站，但因 `GATEWAY` 仍帶 `hasVideo=true` 同時傳送 30fps 桌面視訊導致 TURN 塞車逾時（Chrome `net_error -100`）；`GATEWAY` 改回 `dataChannelOnly: true`（受 `offer_id` 與 `offerHasVideo` 保護），並讓控制封包優先於 `tcp_data` 送出、背壓降至 `128 KB`
- [x] **T-20n 修正關機仍顯示線上、新增雙端「連線測試」按鈕與獨立 Chrome 指令（v0.7.8）**：前後端統一以 30 秒心跳判斷實際在線狀態；主控端／受控端「手動解綁」旁皆新增「連線測試」（顯示對方即時狀態、最後心跳時間、WebRTC / DataChannel 狀態並寫入 Log）；新增一鍵複製獨立 Chrome 代理啟動指令避免劫持 TaiwanLink
- [x] **T-20o 受控端異常自動重啟與完整 Log 紀錄（v0.7.9）**：台北受控端偵測到 `DataChannel` 錯誤、`ICE/connection failed` 或 `disconnected` 超過 12 秒時，自動退避重啟 `WebRtcPollingBridge`（保留既有桌面分享串流，免重新彈窗選螢幕），並將觸發原因、重試次數與恢復結果寫入可下載 Log；新增 `VPS_GUIDE.md` 與 `TAIPEI_HOST_REQUIREMENTS.md`
- [x] **T-20p 根治舊配對殘留信令塞滿 `LIMIT 50` 造成卡死（v0.7.10）**：`unbindPairing` 清除該配對 `signaling_messages`、`enqueueSignal` 清理過期信令、`pollSignals` 支援 `pairing_id` 過濾並提升至 `LIMIT 200`；`restartHostBridge` 支援 `skipExisting` 跳過舊 Offer；`pairing.id` 變更自動重置舊橋接；`DESKTOP` 新增 15 秒未應答逾時提示；**已實測雙端 0 警告一次握手成功**
- [x] **T-20q 修復 `DataChannel: open` 殘留狀態與重啟雙提示列（v0.7.11）**：`RemoteDesktopViewer.onDisconnect` 改用 `replaceActiveBridge(null)` 並完整清除 `dataChannelState` / `rtcDiagnostics` / 逾時計時器；受控端自動重啟完成後自動清除舊紅色錯誤橫幅
- [x] **T-20r 雙端縮小視窗背景防休眠（v0.7.12）**：Windows `main.rs` 啟動時加入 WebView2 防背景降頻參數（`--disable-background-timer-throttling` / `--disable-renderer-backgrounding` / `--disable-backgrounding-occluded-windows`）；新增 Web Worker 計時器 `background-timer.ts` 套用至心跳輪詢與 15ms 代理佇列搬運
- [x] **T-21 大幅削減 Netlify 呼叫量（↓95%+）與遠端桌面預檢逾時優化（v0.8.0）**：停止每 3 秒輪詢，合併 `/heartbeat` 回傳、主控端改按需查詢、受控端改 2 分鐘低頻心跳並於關閉／登出寫入 `OFFLINE`；信令連通即停止輪詢（60 秒上限）；發起遠端桌面前預檢對方在線狀態、應答逾時放寬至 45 秒；CSP 補齊 `worker-src 'self' blob:`

## 進行中（IN PROGRESS）

- [ ] **T-20 使用者實測優化清單**：待用戶實測 `v0.8.0` 省額度模式與遠端桌面連線穩定度

## 待辦項目（BACKLOG）

- [ ] **T-18 程式碼簽章與正式發版**：Windows Authenticode / macOS Apple 公證簽章
