import { useState } from "react";
import type { EgressMode, ProxyHttpResponse } from "../services/egress-proxy";
import {
  extractExitIpFromResponse,
  validateEgressTestUrl,
} from "../services/egress-proxy";
import {
  buildFullTunnelConfig,
  buildSplitTunnelConfig,
  updateKillSwitchState,
} from "../services/gateway-config";
import type {
  GatewayClientConfig,
  KillSwitchState,
  TunnelMode,
} from "../services/gateway-config";
import {
  invokeFetchEgressUrl,
  invokeGetGatewayEnvironment,
  invokePreviewGatewayTemplate,
} from "../services/tauri-bridge";
import type { GatewayEnvironmentInfo } from "../services/tauri-bridge";
import type { WebRtcDiagnostics } from "../services/webrtc-session";

interface NetworkDiagnosticsPageProps {
  config: GatewayClientConfig;
  killSwitch: KillSwitchState;
  egressMode: EgressMode;
  onEgressModeChange?: (mode: EgressMode) => void;
  /** Live WebRTC DataChannel proxy controls */
  isPairedController?: boolean;
  rtcConnectionState?: string | null;
  dataChannelState?: string | null;
  rtcDiagnostics?: WebRtcDiagnostics | null;
  proxyExitIp?: string | null;
  proxyLastResponse?: ProxyHttpResponse | null;
  proxyBusy?: boolean;
  forceRelayMode?: boolean;
  onToggleForceRelay?: () => void;
  onConnectWebRtcProxy?: () => void;
  onSendProxyTest?: (url: string) => void;
  localProxyPort?: number;
  localProxyRunning?: boolean;
  onLocalProxyPortChange?: (port: number) => void;
  onToggleLocalProxy?: () => void;
  transportPath: "P2P" | "RELAY" | null;
  exitIp: string | null;
  dnsLeakStatus: "PENDING" | "PASS" | "LEAK_DETECTED";
  windowsNatHealthy: boolean;
  onConfigChange?: (next: GatewayClientConfig) => void;
  onKillSwitchChange?: (next: KillSwitchState) => void;
  onExitIpDetected?: (ip: string) => void;
  onRecoverNetwork: () => void;
}

export function NetworkDiagnosticsPage({
  config,
  killSwitch,
  egressMode,
  onEgressModeChange,
  isPairedController = false,
  rtcConnectionState = null,
  dataChannelState = null,
  rtcDiagnostics = null,
  proxyExitIp = null,
  proxyLastResponse = null,
  proxyBusy = false,
  forceRelayMode = false,
  onToggleForceRelay,
  onConnectWebRtcProxy,
  onSendProxyTest,
  localProxyPort = 10808,
  localProxyRunning = false,
  onLocalProxyPortChange,
  onToggleLocalProxy,
  transportPath,
  exitIp,
  dnsLeakStatus,
  windowsNatHealthy,
  onConfigChange,
  onKillSwitchChange,
  onExitIpDetected,
  onRecoverNetwork,
}: NetworkDiagnosticsPageProps) {
  const [splitInput, setSplitInput] = useState("10.0.0.0/8, 192.168.1.0/24");
  const [proxyTestUrl, setProxyTestUrl] = useState(
    "https://api.ipify.org?format=json"
  );
  const [cfgError, setCfgError] = useState<string | null>(null);
  const [checkingIp, setCheckingIp] = useState(false);
  const [envInfo, setEnvInfo] = useState<GatewayEnvironmentInfo | null>(null);
  const [templatePreview, setTemplatePreview] = useState<string | null>(null);

  const handleModeChange = (mode: TunnelMode) => {
    setCfgError(null);
    try {
      const next =
        mode === "FULL_TUNNEL"
          ? buildFullTunnelConfig({ killSwitchEnabled: killSwitch.enabled })
          : buildSplitTunnelConfig(
              splitInput.split(",").map((s) => s.trim()),
              { killSwitchEnabled: killSwitch.enabled }
            );
      onConfigChange?.(next);
    } catch (err) {
      setCfgError(err instanceof Error ? err.message : "CIDR 設定無效");
    }
  };

  const handleCheckExitIp = async () => {
    setCheckingIp(true);
    setCfgError(null);
    const endpoints = [
      "https://api.ipify.org?format=json",
      "https://ifconfig.me/ip",
      "https://httpbin.org/ip",
    ];
    let lastErr = "無法連線至 IP 檢測服務";
    try {
      for (const ep of endpoints) {
        try {
          // Prefer native Rust curl inside Tauri to avoid WebView CORS/Load failed.
          const nativeRes = await invokeFetchEgressUrl(ep);
          let body = "";
          if (nativeRes !== null) {
            const marker = "\n__TWLINK_STATUS__:";
            const idx = nativeRes.lastIndexOf(marker);
            body = idx >= 0 ? nativeRes.slice(0, idx) : nativeRes;
          } else {
            const res = await fetch(ep);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            body = await res.text();
          }
          const detected = extractExitIpFromResponse(body);
          if (detected) {
            onExitIpDetected?.(detected);
            return;
          }
        } catch (err) {
          lastErr = err instanceof Error ? err.message : String(err);
        }
      }
      setCfgError(`出口 IP 檢測失敗：${lastErr}`);
    } finally {
      setCheckingIp(false);
    }
  };

  const handleInspectEnvironment = async () => {
    setCfgError(null);
    try {
      const info = await invokeGetGatewayEnvironment();
      setEnvInfo(info);
      const preview = await invokePreviewGatewayTemplate(
        config.mode,
        config.allowedIpv4Cidrs,
        config.mtu
      );
      setTemplatePreview(preview);
    } catch (err) {
      setCfgError(err instanceof Error ? err.message : "環境檢測失敗");
    }
  };

  const handleProxyRequest = (targetUrl: string) => {
    setCfgError(null);
    const check = validateEgressTestUrl(targetUrl);
    if (!check.ok || !check.normalized) {
      setCfgError(check.error ?? "URL 無效");
      return;
    }
    onSendProxyTest?.(check.normalized);
  };

  const dataChannelOpen = dataChannelState === "open";

  return (
    <section className="tw-card" style={{ display: "grid", gap: 14 }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 8,
        }}
      >
        <h2 style={{ margin: 0 }}>台灣網路出口與連線診斷</h2>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            className="tw-btn"
            disabled={checkingIp}
            onClick={() => void handleCheckExitIp()}
          >
            {checkingIp ? "檢測中..." : "檢測本機目前出口 IP"}
          </button>
          <button
            type="button"
            className="tw-btn"
            onClick={() => void handleInspectEnvironment()}
          >
            檢查 WireGuard / NAT 環境
          </button>
        </div>
      </div>

      {/* Egress channel selector */}
      <div
        style={{
          border: "1px solid #d0d7de",
          borderRadius: 8,
          padding: 12,
          display: "grid",
          gap: 10,
          background: "#fafbfc",
        }}
      >
        <strong style={{ fontSize: 13 }}>選擇台灣網路出口模式：</strong>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            className={`tw-tab ${egressMode === "WEBRTC_PROXY" ? "active" : ""}`}
            onClick={() => onEgressModeChange?.("WEBRTC_PROXY")}
          >
            方案 A：WebRTC DataChannel 本機代理（免 VPS）
          </button>
          <button
            type="button"
            className={`tw-tab ${egressMode === "WIREGUARD_VPS" ? "active" : ""}`}
            onClick={() => onEgressModeChange?.("WIREGUARD_VPS")}
          >
            方案 B：WireGuard VPN 全系統（需 VPS / Tailscale）
          </button>
        </div>
      </div>

      {cfgError && (
        <div
          style={{
            background: "#ffebe9",
            border: "1px solid #cf222e",
            color: "#82071e",
            borderRadius: 6,
            padding: 10,
            fontSize: 13,
          }}
        >
          {cfgError}
        </div>
      )}

      {egressMode === "WEBRTC_PROXY" ? (
        <div
          style={{
            border: "1px solid #d0d7de",
            borderRadius: 8,
            padding: 14,
            display: "grid",
            gap: 12,
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 10,
              flexWrap: "wrap",
            }}
          >
            <div>
              <strong>WebRTC DataChannel 內建代理</strong>{" "}
              <span
                className={
                  dataChannelOpen ? "tw-badge tw-badge-ok" : "tw-badge tw-badge-warn"
                }
              >
                DataChannel: {dataChannelState ?? "closed"}
              </span>{" "}
              {rtcConnectionState && (
                <span className="tw-muted" style={{ fontSize: 12 }}>
                  ICE: {rtcConnectionState}
                </span>
              )}
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              {onToggleForceRelay && (
                <button
                  type="button"
                  className={forceRelayMode ? "tw-tab active" : "tw-btn"}
                  onClick={onToggleForceRelay}
                >
                  {forceRelayMode
                    ? "強制 TURN 中繼：開啟（免 VPN）"
                    : "強制 TURN 中繼：關閉"}
                </button>
              )}
              {isPairedController && !dataChannelOpen && onConnectWebRtcProxy && (
                <button
                  type="button"
                  className="tw-btn tw-btn-primary"
                  disabled={dataChannelState === "connecting"}
                  onClick={onConnectWebRtcProxy}
                >
                  {dataChannelState === "connecting"
                    ? "連線建立中..."
                    : "連線 · 台北出口代理 (WebRTC)"}
                </button>
              )}
            </div>
          </div>

          <div style={{ fontSize: 13 }}>
            <div>本機直連出口 IP：{exitIp ?? "待量測"}</div>
            <div>
              透過台北出口 IP：
              <strong>{proxyExitIp ?? "尚未測試"}</strong>
            </div>
          </div>

          <div
            style={{
              border: "1px solid #d0d7de",
              borderRadius: 6,
              padding: 12,
              background: localProxyRunning ? "#dafbe1" : "#f6f8fa",
              display: "grid",
              gap: 8,
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 8,
                flexWrap: "wrap",
              }}
            >
              <div style={{ fontSize: 13 }}>
                <strong>本機 HTTP/HTTPS 代理（瀏覽器／程式直接上網）</strong>{" "}
                <span
                  className={
                    localProxyRunning
                      ? "tw-badge tw-badge-ok"
                      : "tw-badge tw-badge-warn"
                  }
                >
                  {localProxyRunning
                    ? `執行中 127.0.0.1:${localProxyPort}`
                    : "未啟動"}
                </span>
              </div>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <label style={{ fontSize: 12 }}>
                  Port：
                  <input
                    type="number"
                    min={1024}
                    max={65535}
                    disabled={localProxyRunning}
                    value={localProxyPort}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (Number.isFinite(val)) {
                        onLocalProxyPortChange?.(Math.floor(val));
                      }
                    }}
                    style={{
                      width: 78,
                      marginLeft: 4,
                      padding: "4px 6px",
                      borderRadius: 6,
                      border: "1px solid #d0d7de",
                    }}
                  />
                </label>
                {onToggleLocalProxy && (
                  <button
                    type="button"
                    className={
                      localProxyRunning ? "tw-btn" : "tw-btn tw-btn-primary"
                    }
                    disabled={!localProxyRunning && !dataChannelOpen}
                    onClick={onToggleLocalProxy}
                  >
                    {localProxyRunning
                      ? "停止本機代理"
                      : `啟動本機代理 (127.0.0.1:${localProxyPort})`}
                  </button>
                )}
              </div>
            </div>
            <div style={{ fontSize: 12, color: "#24292f", lineHeight: 1.55 }}>
              <div>
                • <strong>推薦：獨立 Chrome（不影響 macOS 系統與 TaiwanLink 連線）</strong>
                <button
                  type="button"
                  className="tw-btn"
                  style={{ marginLeft: 8, padding: "2px 8px", fontSize: 11 }}
                  onClick={() => {
                    void navigator.clipboard?.writeText(
                      `/Applications/Google\\ Chrome.app/Contents/MacOS/Google\\ Chrome --proxy-server="http://127.0.0.1:${localProxyPort}" --user-data-dir=/tmp/twlink-chrome https://www.gamer.com.tw`
                    );
                  }}
                >
                  複製 Chrome 啟動指令
                </button>
              </div>
              <div>
                • <strong>若使用 macOS 系統代理（務必先設忽略名單，否則 TaiwanLink 本身會斷線看不到台北端）</strong>：位址填 <code>127.0.0.1</code>、連接埠填 <code>{localProxyPort}</code>；忽略名單填 <code>localhost, 127.0.0.1, *.netlify.app, *.metered.ca</code>
                <button
                  type="button"
                  className="tw-btn"
                  style={{ marginLeft: 8, padding: "2px 8px", fontSize: 11 }}
                  onClick={() => {
                    void navigator.clipboard?.writeText(
                      "localhost, 127.0.0.1, *.netlify.app, *.metered.ca"
                    );
                  }}
                >
                  複製忽略名單
                </button>
              </div>
              <div>
                • <strong>終端機驗證</strong>：
                <code>
                  curl -x http://127.0.0.1:{localProxyPort} https://api.ipify.org
                </code>
              </div>
              <div>
                • <strong>安全保護</strong>：DataChannel 斷線或解綁時會自動關閉本機代理；受控端封鎖 localhost / 私網 IP。
              </div>
            </div>
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <input
              type="url"
              value={proxyTestUrl}
              onChange={(e) => setProxyTestUrl(e.target.value)}
              placeholder="https://api.ipify.org?format=json"
              style={{
                flex: 1,
                minWidth: 240,
                padding: "6px 10px",
                borderRadius: 6,
                border: "1px solid #d0d7de",
              }}
            />
            <button
              type="button"
              className="tw-btn tw-btn-primary"
              disabled={!dataChannelOpen || proxyBusy}
              onClick={() => handleProxyRequest(proxyTestUrl)}
            >
              {proxyBusy ? "透過台北請求中..." : "透過台北代理測試"}
            </button>
            <button
              type="button"
              className="tw-btn"
              disabled={!dataChannelOpen || proxyBusy}
              onClick={() => handleProxyRequest("https://api.ipify.org?format=json")}
            >
              查詢台北出口 IP
            </button>
          </div>

          {proxyLastResponse && (
            <pre
              style={{
                margin: 0,
                background: "#0d1117",
                color: proxyLastResponse.ok ? "#7ee787" : "#ff7b72",
                padding: 12,
                borderRadius: 8,
                fontSize: 12,
                overflowX: "auto",
                whiteSpace: "pre-wrap",
                wordBreak: "break-word",
              }}
            >
              {proxyLastResponse.ok
                ? `HTTP ${proxyLastResponse.status ?? 200} · ${proxyLastResponse.elapsedMs}ms\n${proxyLastResponse.body ?? ""}`
                : `錯誤 (${proxyLastResponse.elapsedMs}ms)：${proxyLastResponse.error ?? "unknown error"}`}
            </pre>
          )}

          {rtcDiagnostics && (
            <div
              className="tw-muted"
              style={{
                fontSize: 12,
                background: "#fafbfc",
                border: "1px solid #e1e4e8",
                borderRadius: 6,
                padding: "8px 10px",
              }}
            >
              握手診斷：offer={rtcDiagnostics.offerSent ? "已送" : "否"} · answer=
              {rtcDiagnostics.answerReceived ? "已收" : rtcDiagnostics.answerSent ? "已送" : "否"} ·
              本機候選(host:{rtcDiagnostics.localCandidates.host} / srflx:
              {rtcDiagnostics.localCandidates.srflx} / relay:
              {rtcDiagnostics.localCandidates.relay}) · 遠端候選:
              {rtcDiagnostics.remoteCandidates} · gathering:
              {rtcDiagnostics.iceGatheringState} · conn:
              {rtcDiagnostics.connectionState} · ice:
              {rtcDiagnostics.iceConnectionState}
            </div>
          )}

          {rtcDiagnostics?.iceConnectionState === "connected" && !dataChannelOpen && (
            <div
              style={{
                fontSize: 12,
                background: "#fff8c5",
                border: "1px solid #d4a72c",
                borderRadius: 6,
                padding: "8px 10px",
                color: "#6e5100",
              }}
            >
              偵測到 ICE 已連上（ice:connected），但 DataChannel 尚未開啟（conn:{rtcDiagnostics.connectionState}）。
              請確認台北端也是最新版本，並重新點擊「連線 · 台北出口代理 (WebRTC)」。
            </div>
          )}

          <div className="tw-muted" style={{ fontSize: 12 }}>
            說明：預設採用 <strong>直連 P2P + TURN 中繼同時競速</strong>（與遠端桌面相同）；若直連被擋才可手動切換「強制 TURN 中繼」。
          </div>
        </div>
      ) : (
        <>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <button
              type="button"
              className={`tw-tab ${config.mode === "FULL_TUNNEL" ? "active" : ""}`}
              onClick={() => handleModeChange("FULL_TUNNEL")}
            >
              全流量（Full Tunnel）
            </button>
            <button
              type="button"
              className={`tw-tab ${config.mode === "SPLIT_TUNNEL" ? "active" : ""}`}
              onClick={() => handleModeChange("SPLIT_TUNNEL")}
            >
              分流（Split Tunnel）
            </button>
            <button
              type="button"
              className="tw-btn"
              onClick={() => {
                const nextEnabled = !killSwitch.enabled;
                onKillSwitchChange?.(
                  updateKillSwitchState(nextEnabled, transportPath !== null)
                );
              }}
            >
              {killSwitch.enabled ? "關閉 Kill Switch" : "開啟 Kill Switch"}
            </button>
          </div>

          {config.mode === "SPLIT_TUNNEL" && (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <input
                type="text"
                value={splitInput}
                onChange={(e) => setSplitInput(e.target.value)}
                placeholder="例如：10.0.0.0/8, 192.168.1.0/24"
                style={{
                  flex: 1,
                  minWidth: 220,
                  padding: "6px 10px",
                  borderRadius: 6,
                  border: "1px solid #d0d7de",
                }}
              />
              <button
                type="button"
                className="tw-btn tw-btn-primary"
                onClick={() => handleModeChange("SPLIT_TUNNEL")}
              >
                套用分流 CIDR
              </button>
            </div>
          )}

          <ul style={{ margin: 0, paddingLeft: 20 }}>
            <li>
              隧道模式：
              {config.mode === "FULL_TUNNEL"
                ? "全流量 (Full Tunnel)"
                : "分流 (Split Tunnel)"}
            </li>
            <li>IPv4 路由範圍：{config.allowedIpv4Cidrs.join(", ")}</li>
            <li>IPv6 狀態：尚未驗證支援（{config.ipv6Policy}）</li>
            <li>通道類型：{transportPath ?? "未連線"}</li>
            <li>目前出口 IP：{exitIp ?? "待量測（可點上方按鈕實測）"}</li>
            <li>
              DNS 洩漏檢查：
              {dnsLeakStatus === "PASS"
                ? "通過"
                : dnsLeakStatus === "LEAK_DETECTED"
                  ? "偵測到非預期 DNS"
                  : "待檢測"}
            </li>
            <li>
              Windows NAT 健康狀態：
              {envInfo
                ? envInfo.nat_forwarding_enabled === true
                  ? "IP Forwarding 已啟用（唯讀檢查）"
                  : envInfo.nat_forwarding_enabled === false
                    ? "IP Forwarding 尚未啟用（可安全備份後套用）"
                    : `${envInfo.platform} 平台無須 Windows NAT`
                : windowsNatHealthy
                  ? "正常（已備份可回滾）"
                  : "待檢查"}
            </li>
            <li>
              本機 WireGuard 工具：
              {envInfo
                ? envInfo.wireguard_cli_available
                  ? `已偵測（${envInfo.wireguard_exe_path}）`
                  : "尚未偵測到本機 wg/wireguard 執行檔"
                : "待檢查"}
            </li>
            <li>
              斷線保護 (Kill Switch)：
              {killSwitch.enabled
                ? killSwitch.blockingTraffic
                  ? "阻擋中（防止流量洩漏）"
                  : "已啟用（待命）"
                : "關閉"}
            </li>
          </ul>

          {templatePreview && (
            <pre
              style={{
                margin: 0,
                background: "#0d1117",
                color: "#c9d1d9",
                padding: 12,
                borderRadius: 8,
                fontSize: 12,
                overflowX: "auto",
              }}
            >
              {templatePreview}
            </pre>
          )}

          {killSwitch.recoveryHint && (
            <div
              style={{
                background: "#fff8c5",
                border: "1px solid #d4a72c",
                borderRadius: 6,
                padding: 10,
              }}
            >
              <p style={{ margin: "0 0 8px" }}>{killSwitch.recoveryHint}</p>
              <button
                type="button"
                className="tw-btn"
                onClick={onRecoverNetwork}
              >
                復原網路（關閉 Kill Switch）
              </button>
            </div>
          )}

          <div className="tw-muted" style={{ fontSize: 12 }}>
            架構提醒：整機 WireGuard 出口需搭配一個支援 UDP 的 VPS 中繼節點（<code>services/relay</code>）或於台北路由器設定 UDP 轉發；本頁不會在未備份前自動修改您的 Windows 系統路由。
          </div>
        </>
      )}
    </section>
  );
}
