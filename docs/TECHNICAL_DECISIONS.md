# 技術決策紀錄 (Technical Decisions)

- 階段：Phase 0
- 更新日期：2026-12-27

## ADR-001：台灣網路出口採用 WireGuard 全流量／分流 VPN

- **決策**：使用 WireGuard 作為台灣網路出口的 L3 資料通道，並搭配加密 Relay 備援。
- **原因**：低延遲、可接管整台電腦所有 TCP/UDP/DNS 流量，支援真正的 Full Tunnel、Split Tunnel 與 VPN 層級 Kill Switch。
- **代價與對策**：
  - 台北端 Windows 需實作可備份、可回滾的 IP forwarding、NAT 與防火牆管理。
  - 跨海環境可能遭遇 UDP 限速或阻斷，必須於 Phase 3 實作加密 Relay 備援並於實網驗證。
  - IPv6 在通過可重現測試前，UI 明確標示不支援或採安全阻擋。

## ADR-002：遠端桌面採用自建 WebRTC

- **決策**：不引入 RustDesk（AGPLv3），採用自建 WebRTC（DXGI 擷取 + H.264/VP8 + ICE/STUN/TURN + DataChannel 鍵鼠注入）。
- **原因**：排除開源授權與未來閉源商用限制；完全整合自有帳號系統、1:1 配對鎖、短期 `session_token`、受控端提示與稽核日誌；Tauri WebView 原生支援 WebRTC。
- **代價與對策**：Windows 端 DXGI 擷取、硬體編碼、DPI 縮放、Session 0 / UAC 安全桌面限制與鍵鼠注入需分階段驗證與調校。

## ADR-003：斷線語意「斷線不等於解綁」

- **決策**：心跳逾時僅將設備 `presence` 改為 `OFFLINE`、將活躍 `session` 轉入 `RECONNECTING`；**保留 `pairing.status = ACTIVE`**。
- **原因**：符合使用者確認需求，避免網路瞬斷時配對被其他主控端搶占。
- **對策**：雙方皆可在任意時刻（包含對方離線時）手動觸發 `UNBIND`，避免單端設備故障導致永久鎖死。

## ADR-004：桌面框架選用 Tauri 2 + React + TypeScript + Rust

- **決策**：上海端 Windows/macOS 共用 Tauri 2 + React UI，高權限操作收斂於 Rust 後端與獨立系統服務。
- **原因**：單一前端程式碼庫、低記憶體佔用、原生安全邊界清晰。

## ADR-005：Phase 0 工具鏈與環境現況

- **本機驗證環境（macOS）**：
  - Node.js：`v22.17.0`
  - pnpm：`10.18.1`
  - Git：`2.50.1`
  - Docker：已安裝（`/usr/local/bin/docker`）
  - Xcode Command Line Tools：已安裝（`/Library/Developer/CommandLineTools`）
  - **Rust / Cargo**：本機尚未安裝，需安裝 `rustup` 後才能進行 Tauri 原生與 Rust workspace 編譯驗證。
  - **Windows 環境**：DXGI、Windows Service、DPAPI、WireGuard Windows NAT/Forwarding 需於 Windows 實體機／VM 或 GitHub Actions Windows runner 驗證。
