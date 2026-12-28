# TaiwanLink Relay & STUN/TURN Service (Phase 3)

此目錄存放獨立部署於 Linux VPS / Docker 的中繼層設定：

- `docker-compose.yml`：`coturn`（WebRTC STUN/TURN，支援 TLS 443 備援）與 `wg-relay`（WireGuard 加密封包轉送預留容器）。
- `turnserver.conf.example`：`coturn` 設定範本，啟用 `use-auth-secret` 短期憑證並封鎖私網／loopback peer 存取。

## 安全原則

1. **禁止將本服務部署在短生命週期 Serverless Function**。
2. **中繼層只轉送端到端加密流量**，不解密 WireGuard 或 WebRTC 封包。
3. **憑證短期有效**：由控制平面依有效 `ACTIVE` 配對與 `session_id` 即時簽發，解綁或撤銷後拒絕續期。
4. 啟動前請將 `turnserver.conf.example` 複製為 `turnserver.conf` 並替換 `<PLACEHOLDER>`（`turnserver.conf` 與私鑰憑證不應提交至 Git）。
