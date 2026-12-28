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

## 4. 使用 GitHub Actions 編譯 DMG（上海端）與 EXE（台北端）

本專案已內建自動打包工作流程：`.github/workflows/build-installers.yml`。

### 觸發方式（二選一）
1. **手動一鍵編譯（最方便測試）**：
   - 前往 GitHub 倉庫 `https://github.com/Joseph-pai/tw-link/actions`
   - 點選左側 **Build Installers (DMG & EXE)** → **Run workflow** → 選擇 `main` 分支開始編譯
2. **推送版本標籤自動編譯**：
   ```bash
   git tag v0.1.0
   git push origin v0.1.0
   ```

### 下載安裝檔
編譯完成後，在該次 Workflow 頁面下方 **Artifacts** 下載：
- `TaiwanLink-Shanghai-macOS-Intel-DMG`：上海端 **Intel Mac** `.dmg`（`x86_64`）
- `TaiwanLink-Shanghai-macOS-AppleSilicon-DMG`：上海端 **Apple Silicon Mac** `.dmg`（`arm64` / M1–M4）
- `TaiwanLink-Taipei-Windows-EXE`：台北端 Windows 單一 `.exe`（NSIS 安裝檔，已內建背景服務與 WebView2 引導安裝）

### 首次安裝與系統授權提示
- **macOS（未公證測試版）**：首次開啟請對 TaiwanLink 按右鍵 →「打開」，或在「系統設定 → 隱私權與安全性」允許執行。
- **Windows（未簽章測試版）**：若出現 SmartScreen 警示，點選「其他資訊」→「仍要執行」；首次啟用 VPN 與背景服務時請允許 UAC 與防火牆提示。

### 台北 Windows 實體機測試清單
  1. Windows Service 啟動與 DPAPI 金鑰儲存
  2. WireGuard IP forwarding / NAT 啟用、故障回滾與解除安裝復原
  3. DXGI 桌面擷取、H.264/VP8 編碼、DPI 縮放與 UAC 限制
  4. 兩岸實網環境下 P2P 直連與 Relay/TURN 自動切換
