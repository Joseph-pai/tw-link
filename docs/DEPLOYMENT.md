# TaiwanLink 部署指南

## 1. 部署架構原則

本系統包含長連線 WebSocket、UDP WireGuard 通道、加密 Relay 與 WebRTC TURN，**請勿部署在 Netlify 等短生命週期 Serverless Function**。建議使用獨立 Linux VPS + Docker Compose。

## 2. 控制平面部署

```bash
cp .env.example .env
# 編輯 .env，替換 POSTGRES_PASSWORD 與 TURN_SHARED_SECRET
docker compose up -d --build
```

健康檢查：

```bash
curl http://localhost:8787/health
```

正式環境請於反向代理（如 Nginx / Caddy）設定 **TLS 1.3（HTTPS / WSS）**。

## 3. Relay 與 STUN/TURN 部署

```bash
cd services/relay
cp turnserver.conf.example turnserver.conf
# 替換 static-auth-secret、realm、external-ip 與 TLS 憑證路徑
docker compose up -d
```

防火牆建議開放：
- `3478/tcp`、`3478/udp`（STUN/TURN）
- `443/tcp`（TURNS 備援，因應嚴格企業防火牆）
- `49152-65535/udp`（TURN relay ports）
- `51821/udp`（WireGuard encrypted relay，待實際二進位部署後啟用）

## 4. 客戶端打包與部署前驗證

- 使用 GitHub Actions workflow（`.github/workflows/ci.yml`）在 Ubuntu、macOS 與 Windows runner 上驗證測試與 Rust 核心模組編譯。
- 台北 Windows 實體機部署時，請先備份網路設定並依序驗證：
  1. Windows Service 啟動與 DPAPI 金鑰儲存
  2. WireGuard IP forwarding / NAT 啟用、故障回滾與解除安裝復原
  3. DXGI 桌面擷取、H.264/VP8 編碼、DPI 縮放與 UAC 限制
  4. 兩岸實網環境下 P2P 直連與 Relay/TURN 自動切換
