# 風險登記表 (Risk Register)

- 階段：Phase 0
- 風險等級：`HIGH` / `MEDIUM` / `LOW`

| ID | 風險描述 | 等級 | 緩解策略 | 驗證階段 |
| :--- | :--- | :--- | :--- | :--- |
| R-01 | 兩岸跨境網路對 UDP 限速、QoS 或阻斷，導致 WireGuard P2P 或 WebRTC 不穩 | HIGH | 部署獨立加密 Relay 與 `coturn`（含 TLS 443 備援）；在實網測試 P2P/Relay 切換與延遲 | Phase 0 / 3 / 5 |
| R-02 | 台北端 Windows 啟用 IP forwarding、NAT 或防火牆規則失敗，可能破壞本機網路 | HIGH | 套用前備份系統設定、交易式回滾、解除安裝徹底復原，不單靠 Windows ICS | Phase 0 / 5 |
| R-03 | 自建 WebRTC Windows 端需處理 DXGI、硬體編碼、DPI 縮放、Session 0 隔離與 UAC 畫面限制 | HIGH | 分階段驗證並記錄不支援情境；優先支援一般使用者桌面工作階段 | Phase 0 / 4 |
| R-04 | 斷線不釋放配對可能導致其中一台設備故障／重灌時，另一台被永久鎖定 | MEDIUM | UI 與 API 皆支援「離線狀態下手動解綁」，並提供管理員強制解除與設備撤銷 | Phase 1 / 2 |
| R-05 | 本機開發環境尚未安裝 Rust / Cargo，且無 Windows 實體機驗證 | MEDIUM | macOS 先完成前端空殼、Monorepo 與控制平面；透過安裝 `rustup` 與 GitHub Actions Win/macOS CI 完成原生編譯驗證 | Phase 0 / 1 |
| R-06 | IPv6 流量與 DNS 查詢可能意外繞過 WireGuard 全流量隧道造成洩漏 | MEDIUM | 首版聚焦 IPv4 Full Tunnel 並實測 DNS；IPv6 未完成可重現測試前在 UI 明確標示或安全阻擋 | Phase 5 |
| R-07 | 跨境網路連線與遠端存取之法規、電信與資料保護合規風險 | HIGH | 正式部署前須由熟悉兩岸法規專業人士確認用途與部署方式；不定位為規避法律之工具 | 上線前 |
| R-08 | 私鑰或 `session_token` 外洩至伺服器或日誌 | HIGH | 私鑰僅存 DPAPI/Keychain；日誌與稽核記錄實作欄位過濾與自動化檢查 | 全階段 |
