import type { GatewayClientConfig, KillSwitchState } from "../services/gateway-config";

interface NetworkDiagnosticsPageProps {
  config: GatewayClientConfig;
  killSwitch: KillSwitchState;
  transportPath: "P2P" | "RELAY" | null;
  exitIp: string | null;
  dnsLeakStatus: "PENDING" | "PASS" | "LEAK_DETECTED";
  windowsNatHealthy: boolean;
  onRecoverNetwork: () => void;
}

export function NetworkDiagnosticsPage({
  config,
  killSwitch,
  transportPath,
  exitIp,
  dnsLeakStatus,
  windowsNatHealthy,
  onRecoverNetwork,
}: NetworkDiagnosticsPageProps) {
  return (
    <section
      style={{
        border: "1px solid #d0d7de",
        borderRadius: 10,
        padding: 16,
        display: "grid",
        gap: 10,
      }}
    >
      <h2 style={{ margin: 0 }}>網路與連線診斷</h2>
      <ul style={{ margin: 0, paddingLeft: 20 }}>
        <li>
          隧道模式：{config.mode === "FULL_TUNNEL" ? "全流量 (Full Tunnel)" : "分流 (Split Tunnel)"}
        </li>
        <li>IPv4 路由範圍：{config.allowedIpv4Cidrs.join(", ")}</li>
        <li>
          IPv6 狀態：尚未驗證支援（{config.ipv6Policy}）
        </li>
        <li>通道類型：{transportPath ?? "未連線"}</li>
        <li>目前出口 IP：{exitIp ?? "待量測"}</li>
        <li>
          DNS 洩漏檢查：
          {dnsLeakStatus === "PASS"
            ? "通過"
            : dnsLeakStatus === "LEAK_DETECTED"
              ? "偵測到非預期 DNS"
              : "待檢測"}
        </li>
        <li>Windows NAT 健康狀態：{windowsNatHealthy ? "正常（已備份可回滾）" : "待檢查"}</li>
        <li>
          斷線保護 (Kill Switch)：
          {killSwitch.enabled
            ? killSwitch.blockingTraffic
              ? "阻擋中（防止流量洩漏）"
              : "已啟用（待命）"
            : "關閉"}
        </li>
      </ul>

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
          <button type="button" onClick={onRecoverNetwork}>
            復原網路（關閉 Kill Switch）
          </button>
        </div>
      )}
    </section>
  );
}
