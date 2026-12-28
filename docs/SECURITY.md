# TaiwanLink 安全與合規檢核表

## 1. 已內建於架構之安全控制

- **設備金鑰不離機**：註冊設備時禁止上傳 `private_key` / `wg_private_key`（控制平面回傳 `400 PRIVATE_KEY_FORBIDDEN`）；Rust 層私鑰型別 `Debug` 輸出強制遮蔽為 `[REDACTED]`。
- **帳號租戶隔離**：所有設備、配對與工作階段 API 均驗證擁有者帳號，跨帳號存取回傳 `403 FORBIDDEN`。
- **嚴格 1:1 排他鎖**：PostgreSQL 透過交易 `SELECT ... FOR UPDATE` 與 Partial Unique Indexes 防止併發搶配。
- **受控端明確同意與一鍵中止**：配對須由受控端同意才轉為 `ACTIVE`；遠端控制期間台北端顯示警示並可隨時一鍵中止。
- **斷線不等於解綁**：心跳逾時僅將 `presence` 轉為 `OFFLINE` 並進入自動重連，不釋放配對給他人搶占；離線期間雙方仍可手動解綁避免永久鎖死。
- **短期憑證**：`session_token` 與 `coturn` HMAC 憑證具短效期且綁定 `pairing_id`／`device_id`。
- **稽核日誌去敏**：`sanitizeAuditMetadata` 自動移除密碼、私鑰與 token 相關欄位。
- **高風險附加能力預設關閉**：剪貼簿同步與檔案傳輸預設為 `false`。
- **Windows 網路變更安全護欄**：修改 IP forwarding、NAT 或防火牆前強制擷取快照，失敗或移除時依決定性動作清單回滾。

## 2. 上線前必做安全事項

- [ ] 以正式密碼學 TLS 1.3 憑證保護 HTTPS / WSS 與 TURNS（443）。
- [ ] 將控制平面儲存層切換至實際 PostgreSQL 連線池（搭配 `services/control-plane/src/db/migrations/001_init.sql`）。
- [ ] 啟用登入防暴力破解、API Rate Limit 與異常設備封鎖（及 MFA）。
- [ ] 桌面安裝檔進行 Windows / macOS 程式碼簽章與更新驗證。
- [ ] 完成兩岸法規、電信與資安合規專業審查。
