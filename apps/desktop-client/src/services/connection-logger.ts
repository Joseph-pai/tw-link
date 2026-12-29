export type LogLevel = "INFO" | "WARN" | "ERROR";

export type LogStage =
  | "SYSTEM"
  | "AUTH"
  | "HEARTBEAT"
  | "SIGNAL"
  | "WEBRTC"
  | "DATACHANNEL"
  | "PROXY"
  | "HOST"
  | "VIEWER";

export interface ConnectionLogEntry {
  seq: number;
  isoTime: string;
  localTime: string;
  level: LogLevel;
  stage: LogStage;
  message: string;
  detail?: string;
}

export interface LogExportContext {
  appVersion: string;
  platform: string;
  role: string;
  deviceName?: string;
  deviceId?: string;
  peerDeviceName?: string;
  pairingId?: string;
  pairingStatus?: string;
  serverUrl?: string;
  connectionState?: string | null;
  dataChannelState?: string | null;
  iceTransportPolicy?: string;
}

const MAX_ENTRIES = 500;
const REDACT_PATTERN =
  /(credential|password|secret|token|authorization|private_?key)(["']?\s*[:=]\s*["']?)[^\s,"'}]+/gi;

function redactSensitive(text: string): string {
  return text.replace(REDACT_PATTERN, "$1$2[REDACTED]");
}

function formatLocalTime(d: Date): string {
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  const ms = String(d.getMilliseconds()).padStart(3, "0");
  return `${hh}:${mm}:${ss}.${ms}`;
}

class ConnectionLogger {
  private entries: ConnectionLogEntry[] = [];
  private seq = 0;
  private listeners = new Set<() => void>();

  log(level: LogLevel, stage: LogStage, message: string, detail?: unknown) {
    const now = new Date();
    let detailStr: string | undefined;
    if (detail !== undefined && detail !== null) {
      if (detail instanceof Error) {
        detailStr = redactSensitive(`${detail.name}: ${detail.message}`);
      } else if (typeof detail === "string") {
        detailStr = redactSensitive(detail);
      } else {
        try {
          detailStr = redactSensitive(JSON.stringify(detail));
        } catch {
          detailStr = redactSensitive(String(detail));
        }
      }
      if (detailStr.length > 600) {
        detailStr = `${detailStr.slice(0, 600)}…`;
      }
    }

    const entry: ConnectionLogEntry = {
      seq: ++this.seq,
      isoTime: now.toISOString(),
      localTime: formatLocalTime(now),
      level,
      stage,
      message: redactSensitive(message),
      detail: detailStr,
    };

    this.entries.push(entry);
    if (this.entries.length > MAX_ENTRIES) {
      this.entries.splice(0, this.entries.length - MAX_ENTRIES);
    }

    for (const listener of this.listeners) {
      listener();
    }
  }

  info(stage: LogStage, message: string, detail?: unknown) {
    this.log("INFO", stage, message, detail);
  }

  warn(stage: LogStage, message: string, detail?: unknown) {
    this.log("WARN", stage, message, detail);
  }

  error(stage: LogStage, message: string, detail?: unknown) {
    this.log("ERROR", stage, message, detail);
  }

  getEntries(): readonly ConnectionLogEntry[] {
    return this.entries;
  }

  clear() {
    this.entries = [];
    for (const listener of this.listeners) {
      listener();
    }
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  exportAsText(context: LogExportContext): string {
    const now = new Date();
    const header = [
      "============================================================",
      "TaiwanLink Connection Diagnostic Log",
      "============================================================",
      `Exported At (UTC): ${now.toISOString()}`,
      `Exported At (Local): ${now.toString()}`,
      `App Version: ${context.appVersion}`,
      `Platform: ${context.platform}`,
      `Role: ${context.role}`,
      `Device: ${context.deviceName ?? "-"} (${context.deviceId ?? "-"})`,
      `Peer Device: ${context.peerDeviceName ?? "-"}`,
      `Pairing: ${context.pairingId ?? "-"} [${context.pairingStatus ?? "-"}]`,
      `Server URL: ${context.serverUrl ?? "-"}`,
      `Connection State: ${context.connectionState ?? "-"}`,
      `DataChannel State: ${context.dataChannelState ?? "-"}`,
      `ICE Policy: ${context.iceTransportPolicy ?? "all"}`,
      `Total Entries: ${this.entries.length}`,
      "------------------------------------------------------------",
    ];
    const lines = this.entries.map((e) => {
      const base = `[${e.isoTime}] [${e.level}] [${e.stage}] ${e.message}`;
      return e.detail ? `${base} | ${e.detail}` : base;
    });
    return [...header, ...lines].join("\n");
  }
}

export const connLogger = new ConnectionLogger();

export function downloadTextFile(filename: string, content: string): boolean {
  if (typeof document === "undefined" || typeof URL === "undefined") {
    return false;
  }
  try {
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    window.setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 500);
    return true;
  } catch {
    return false;
  }
}

export function buildLogFilename(role: string): string {
  const d = new Date();
  const stamp = [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
    "-",
    String(d.getHours()).padStart(2, "0"),
    String(d.getMinutes()).padStart(2, "0"),
    String(d.getSeconds()).padStart(2, "0"),
  ].join("");
  const safeRole = role.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "client";
  return `twlink-log-${safeRole}-${stamp}.txt`;
}
