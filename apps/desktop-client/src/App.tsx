export type ConnectionState =
  | "IDLE"
  | "AUTHENTICATING"
  | "PAIRING"
  | "CONNECTING"
  | "CONNECTED"
  | "RECONNECTING"
  | "DISCONNECTING"
  | "DISCONNECTED"
  | "ERROR";

export type PlatformKind = "windows" | "macos" | "unknown";

export function detectPlatform(): PlatformKind {
  if (typeof navigator === "undefined") {
    return "unknown";
  }
  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes("win")) return "windows";
  if (ua.includes("mac")) return "macos";
  return "unknown";
}

export function getSupportedRoles(platform: PlatformKind): string[] {
  if (platform === "windows") {
    return ["主控端 (CONTROLLER)", "受控端 (HOST)"];
  }
  if (platform === "macos") {
    return ["主控端 (CONTROLLER)"];
  }
  return [];
}

export function App() {
  const platform = detectPlatform();
  const roles = getSupportedRoles(platform);
  const state: ConnectionState = "IDLE";

  return (
    <main
      style={{
        fontFamily: "system-ui, -apple-system, sans-serif",
        maxWidth: 680,
        margin: "48px auto",
        padding: "0 24px",
        lineHeight: 1.6,
      }}
    >
      <h1>TaiwanLink</h1>
      <p>上海－台北雙端遠端連線與台灣網路出口系統（Phase 0 桌面空殼）</p>

      <section
        style={{
          border: "1px solid #d0d7de",
          borderRadius: 8,
          padding: 16,
          marginTop: 24,
        }}
      >
        <h2 style={{ marginTop: 0 }}>環境摘要</h2>
        <ul>
          <li>偵測平台：{platform}</li>
          <li>支援角色：{roles.length > 0 ? roles.join("、") : "待識別"}</li>
          <li>連線狀態：{state}</li>
        </ul>
      </section>

      <section
        style={{
          border: "1px solid #d0d7de",
          borderRadius: 8,
          padding: 16,
          marginTop: 16,
        }}
      >
        <h2 style={{ marginTop: 0 }}>定案架構</h2>
        <ul>
          <li>台灣網路出口：WireGuard VPN（含 Relay 備援與路由復原）</li>
          <li>遠端桌面：自建 WebRTC（DXGI + H.264/VP8 + STUN/TURN）</li>
          <li>斷線語意：斷線自動重連，僅手動解綁才釋放 1:1 配對</li>
        </ul>
      </section>
    </main>
  );
}
