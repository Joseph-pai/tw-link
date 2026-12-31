export interface PolledSignalMessage {
  id: number;
  pairing_id: string;
  to_device_id: string;
  from_device_id: string | null;
  event_type: string;
  payload: Record<string, unknown>;
  created_at: string;
}

export interface PollResponse {
  messages: PolledSignalMessage[];
  next_after_id: number;
  poll_interval_ms: number;
}

export interface PollingSignalingClientOptions {
  baseUrl: string;
  getToken: () => string | null;
  pollIntervalMs?: number;
  requestTimeoutMs?: number;
}

/**
 * HTTP polling signaling client designed for Netlify Functions mode
 * (no WebSocket server required). Polls every ~2s by default and tracks
 * server clock offset from HTTP Date headers to prevent local clock skew bugs.
 */
export class PollingSignalingClient {
  private readonly baseUrl: string;
  private readonly getToken: () => string | null;
  readonly pollIntervalMs: number;
  private readonly requestTimeoutMs: number;
  private afterId = 0;
  private clockOffsetMs = 0;
  private hasServerClock = false;

  constructor(options: PollingSignalingClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/$/, "");
    this.getToken = options.getToken;
    this.pollIntervalMs = options.pollIntervalMs ?? 2000;
    this.requestTimeoutMs = options.requestTimeoutMs ?? 12_000;
  }

  private headers(): Record<string, string> {
    const token = this.getToken();
    const out: Record<string, string> = {
      "content-type": "application/json",
    };
    if (token) {
      out.authorization = `Bearer ${token}`;
    }
    return out;
  }

  private recordServerDate(res: Response) {
    const dateHeader = res.headers.get("date");
    if (!dateHeader) return;
    const serverMs = Date.parse(dateHeader);
    if (Number.isFinite(serverMs)) {
      this.clockOffsetMs = serverMs - Date.now();
      this.hasServerClock = true;
    }
  }

  /**
   * Returns current estimated server time (UTC ms) when available,
   * avoiding signal drops when a laptop's local clock is skewed.
   */
  getServerNowMs(): number | null {
    if (!this.hasServerClock) return null;
    return Date.now() + this.clockOffsetMs;
  }

  private async fetchWithTimeout(
    url: string,
    init: RequestInit
  ): Promise<Response> {
    const controller = new AbortController();
    const timer = globalThis.setTimeout(
      () => controller.abort(),
      this.requestTimeoutMs
    );
    try {
      const res = await fetch(url, { ...init, signal: controller.signal });
      this.recordServerDate(res);
      return res;
    } finally {
      globalThis.clearTimeout(timer);
    }
  }

  async sendSignal(params: {
    pairing_id: string;
    to_device_id: string;
    from_device_id: string;
    event_type: string;
    payload: Record<string, unknown>;
  }): Promise<PolledSignalMessage> {
    const res = await this.fetchWithTimeout(`${this.baseUrl}/api/signaling/send`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify(params),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(
        `Failed to send ${params.event_type}: HTTP ${res.status}${
          errText ? ` (${errText.slice(0, 120)})` : ""
        }`
      );
    }
    return (await res.json()) as PolledSignalMessage;
  }

  async pollOnce(
    deviceId: string,
    pairingId?: string
  ): Promise<PolledSignalMessage[]> {
    const query = new URLSearchParams({
      device_id: deviceId,
      after_id: String(this.afterId),
    });
    if (pairingId) {
      query.set("pairing_id", pairingId);
    }
    const url = `${this.baseUrl}/api/signaling/poll?${query.toString()}`;
    const res = await this.fetchWithTimeout(url, {
      headers: this.headers(),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(
        `Failed to poll signals: HTTP ${res.status}${
          errText ? ` (${errText.slice(0, 120)})` : ""
        }`
      );
    }
    const data = (await res.json()) as PollResponse;
    this.afterId = data.next_after_id;
    return data.messages;
  }
}
