export type EgressMode = "WEBRTC_PROXY" | "WIREGUARD_VPS";

export interface ProxyHttpRequest {
  type: "proxy_http_get";
  id: string;
  url: string;
}

export interface ProxyHttpResponse {
  type: "proxy_http_response";
  id: string;
  ok: boolean;
  status?: number;
  body?: string;
  error?: string;
  elapsedMs: number;
}

export type ProxyTunnelPacketType =
  | "tcp_open"
  | "tcp_opened"
  | "tcp_data"
  | "tcp_close";

export interface ProxyTunnelPacket {
  type: ProxyTunnelPacketType;
  id: string;
  host?: string;
  port?: number;
  data_b64?: string;
  error?: string;
}

export function isProxyTunnelPacket(value: unknown): value is ProxyTunnelPacket {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  if (typeof v.id !== "string" || !v.id) return false;
  return (
    v.type === "tcp_open" ||
    v.type === "tcp_opened" ||
    v.type === "tcp_data" ||
    v.type === "tcp_close"
  );
}

const PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^0\./,
  /^169\.254\./,
  /^\[?::1\]?$/,
];

/**
 * Validates that a URL is safe for Taipei Internet egress testing
 * (HTTPS/HTTP only, no loopback or private LAN addresses).
 */
export function validateEgressTestUrl(rawUrl: string): {
  ok: boolean;
  normalized?: string;
  error?: string;
} {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: false, error: "URL 不可為空" };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "URL 格式無效，請輸入完整 https:// 網址" };
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { ok: false, error: "僅支援 http:// 或 https:// 網址" };
  }
  if (PRIVATE_HOST_PATTERNS.some((re) => re.test(parsed.hostname))) {
    return {
      ok: false,
      error: "安全限制：禁止存取受控端本機或區域網路位址（localhost / 私網 IP）",
    };
  }
  return { ok: true, normalized: parsed.toString() };
}

export function isProxyHttpRequest(value: unknown): value is ProxyHttpRequest {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    v.type === "proxy_http_get" &&
    typeof v.id === "string" &&
    typeof v.url === "string"
  );
}

export function isProxyHttpResponse(value: unknown): value is ProxyHttpResponse {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    v.type === "proxy_http_response" &&
    typeof v.id === "string" &&
    typeof v.ok === "boolean"
  );
}

export function extractExitIpFromResponse(body: string | undefined): string | null {
  if (!body) return null;
  const trimmed = body.trim();
  try {
    const parsed = JSON.parse(trimmed) as { ip?: unknown; origin?: unknown };
    if (typeof parsed.ip === "string" && parsed.ip.trim()) {
      return parsed.ip.trim();
    }
    if (typeof parsed.origin === "string" && parsed.origin.trim()) {
      return parsed.origin.trim();
    }
  } catch {
    // Plain-text IP endpoints (e.g. ifconfig.me/ip)
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(trimmed)) {
    return trimmed;
  }
  return null;
}

export function formatDeviceDateTime(isoString: string | null | undefined): string {
  if (!isoString) return "未知時間";
  const ms = Date.parse(isoString);
  if (!Number.isFinite(ms)) return "未知時間";
  return new Date(ms).toLocaleString("zh-TW", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

export function isDeviceActuallyOnline(
  presence: "ONLINE" | "OFFLINE" | undefined,
  lastSeenAt: string | null | undefined,
  nowMs = Date.now(),
  maxAgeMs = 300_000
): boolean {
  if (presence !== "ONLINE" || !lastSeenAt) return false;
  const ms = Date.parse(lastSeenAt);
  if (!Number.isFinite(ms)) return false;
  return nowMs - ms < maxAgeMs;
}

export function formatHeartbeatAge(
  lastSeenAt: string | null | undefined,
  nowMs = Date.now()
): string {
  if (!lastSeenAt) return "無紀錄";
  const ms = Date.parse(lastSeenAt);
  if (!Number.isFinite(ms)) return "無紀錄";
  const sec = Math.max(0, Math.floor((nowMs - ms) / 1000));
  if (sec < 60) return `${sec} 秒前`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} 分鐘前`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} 小時 ${min % 60} 分鐘前`;
  const day = Math.floor(hr / 24);
  return `${day} 天 ${hr % 24} 小時前`;
}
