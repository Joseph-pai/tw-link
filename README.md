# TaiwanLink (TW-SH)

上海－台北雙端遠端連線與台灣網路出口系統。

- **規格書**：[docs/DEVELOPMENT_SPEC.md](./docs/DEVELOPMENT_SPEC.md)
- **架構文件**：[docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)
- **技術決策**：[docs/TECHNICAL_DECISIONS.md](./docs/TECHNICAL_DECISIONS.md)
- **風險登記表**：[docs/RISK_REGISTER.md](./docs/RISK_REGISTER.md)
- **操作手冊**：[docs/USER_GUIDE.md](./docs/USER_GUIDE.md)
- **部署指南**：[docs/DEPLOYMENT.md](./docs/DEPLOYMENT.md)
- **任務追蹤表**：[TASKS.md](./TASKS.md)
- **Netlify 免費部署（免公網 IP／免網域）**：[docs/NETLIFY_DEPLOY.md](./docs/NETLIFY_DEPLOY.md)
- **安全檢核表**：[docs/SECURITY.md](./docs/SECURITY.md)

## 核心技術定案

1. **台灣網路出口**：WireGuard 全流量／分流 VPN（含加密 Relay 備援、DNS 控制、Kill Switch 與 Windows NAT／路由復原機制）。
2. **遠端桌面**：自建 WebRTC（DXGI 螢幕擷取 + H.264/VP8 + `coturn` STUN/TURN + DataChannel 鍵鼠注入）。
3. **斷線語意**：斷線不等於解綁——心跳逾時僅將 `presence` 改為 `OFFLINE` 並觸發自動重連，唯有任一端手動解綁、撤銷設備或管理員強制解除才釋放 1:1 鎖定。

## 開發進度

- [x] **Phase 0（骨架與文件完成）**：Monorepo 結構、Tauri 2 + React + TS 桌面空殼、架構與風險文件
  - *待補環境驗證*：本機尚未安裝 Rust（`rustup`），且 Windows 原生 DXGI / WireGuard NAT 需在 Windows 環境或 CI runner 驗證。
- [x] **Phase 1（共用協定、控制平面與 1:1 排他鎖）**：`packages/protocol`、`services/control-plane`、PostgreSQL migration（含 Partial Unique Index）、REST API 與 12 項單元／併發／斷線語意測試通過
- [x] **Phase 2（雙端桌面 UI 與角色／配對流程）**：`zh-Hant`/`en` 多語系、Rust 安全儲存抽象層（私鑰 Debug 遮蔽）、API client、首次設定精靈、主控／受控主畫面、一鍵中止與離線手動解綁（共 17/17 測試通過）
- [x] **Phase 3（連線協商、P2P 與 Relay 基礎）**：`crates/connection-core`（指數退避重連與 P2P 優先／Relay 備援）、`crates/wireguard-adapter`（設定驗證與私鑰遮蔽）、`services/relay`（`coturn` TLS 443 範本與 Docker Compose）、短期 HMAC TURN 憑證簽發（共 22/22 測試通過）
- [x] **Phase 4（台北受控端遠端桌面：WebRTC）**：`apps/host-service/src/desktop`（DXGI/編碼預設/DPI 映射/一鍵中止骨架）、`webrtc-protocol.ts`（720p/1080p H.264/VP8 預設、剪貼簿與檔案傳輸預設關閉、授權驗證）、`RemoteDesktopViewer.tsx`（共 27/27 測試通過）
- [x] **Phase 5（台灣網路出口：WireGuard Gateway）**：`crates/platform-windows`（NAT/防火牆/IP forwarding 備份與回滾計畫）、`apps/host-service/src/gateway`、`gateway-config.ts`（IPv4 Full/Split Tunnel、IPv6 不宣稱已支援警示、DNS 洩漏檢查、Kill Switch 與復原）、`NetworkDiagnosticsPage.tsx`（共 31/31 測試通過）
- [x] **Phase 6（整合測試、Docker 部署與文件）**：`tests/e2e-lifecycle.test.ts`（HTTP 全生命週期 E2E 測試）、`docker-compose.yml` + `services/control-plane/Dockerfile` + `.env.example`、GitHub Actions CI（Node + Win/macOS/Linux Rust）、`build-installers.yml`（編譯上海 `.dmg` 與台北 `.exe`）、人性化 UI 與使用導引、`USER_GUIDE.md` / `DEPLOYMENT.md` / `SECURITY.md`

## 常用指令

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm build
pnpm dev:desktop
```
