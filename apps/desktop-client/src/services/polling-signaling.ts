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
}

/**
 * HTTP polling signaling client designed for Netlify Functions mode
 * (no WebSocket server required). Polls every ~2s by default.
 */
export class PollingSignalingClient {
  private readonly baseUrl: string;
  private readonly getToken: () => string | null;
  readonly pollIntervalMs: number;
  private afterId = 0;

  constructor(options: PollingSignalingClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/$/, "");
    this.getToken = options.getToken;
    this.pollIntervalMs = options.pollIntervalMs ?? 2000;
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

  async sendSignal(params: {
    pairing_id: string;
    to_device_id: string;
    from_device_id: string;
    event_type: string;
    payload: Record<string, unknown>;
  }): Promise<PolledSignalMessage> {
    const res = await fetch(`${this.baseUrl}/api/signaling/send`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify(params),
    });
    if (!res.ok) {
      throw new Error(`Failed to send signal: ${res.status}`);
    }
    return (await res.json()) as PolledSignalMessage;
  }

  async pollOnce(deviceId: string): Promise<PolledSignalMessage[]> {
    const url = `${this.baseUrl}/api/signaling/poll?device_id=${encodeURIComponent(
      deviceId
    )}&after_id=${this.afterId}`;
    const res = await fetch(url, { headers: this.headers() });
    if (!res.ok) {
      throw new Error(`Failed to poll signals: ${res.status}`);
    }
    const data = (await res.json()) as PollResponse;
    this.afterId = data.next_after_id;
    return data.messages;
  }
}
