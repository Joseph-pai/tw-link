import type {
  DeviceRole,
  DeviceSummary,
  Pairing,
  PlatformKind,
  Session,
  SessionMode,
} from "../../../../packages/protocol/src/index.ts";

export interface ApiClientOptions {
  baseUrl: string;
  getToken: () => string | null;
}

export class ControlPlaneApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ControlPlaneApiError";
    this.status = status;
    this.code = code;
  }
}

export class ControlPlaneApiClient {
  private readonly baseUrl: string;
  private readonly getToken: () => string | null;

  constructor(options: ApiClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/$/, "");
    this.getToken = options.getToken;
  }

  private async request<T>(
    method: string,
    path: string,
    body?: Record<string, unknown>
  ): Promise<T> {
    const token = this.getToken();
    const headers: Record<string, string> = {
      "content-type": "application/json",
    };
    if (token) {
      headers.authorization = `Bearer ${token}`;
    }

    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });

    const data = (await res.json()) as Record<string, unknown>;
    if (!res.ok) {
      throw new ControlPlaneApiError(
        res.status,
        String(data.code ?? "UNKNOWN_ERROR"),
        String(data.message ?? res.statusText)
      );
    }
    return data as T;
  }

  register(email: string, password: string) {
    return this.request<{ user_id: string; access_token: string }>(
      "POST",
      "/api/auth/register",
      { email, password }
    );
  }

  login(email: string, password: string) {
    return this.request<{ user_id: string; access_token: string }>(
      "POST",
      "/api/auth/login",
      { email, password }
    );
  }

  registerDevice(params: {
    device_name: string;
    platform: PlatformKind;
    role: DeviceRole;
    public_key: string;
    app_version?: string;
  }) {
    // Only public_key is ever transmitted; private keys remain inside OS secure storage.
    return this.request<{ device: DeviceSummary; device_token: string }>(
      "POST",
      "/api/devices/register",
      params
    );
  }

  setDeviceRole(deviceId: string, role: DeviceRole) {
    return this.request<DeviceSummary>(
      "PATCH",
      `/api/devices/${encodeURIComponent(deviceId)}/role`,
      { role }
    );
  }

  listAvailableHosts(controllerDeviceId: string) {
    return this.request<DeviceSummary[]>(
      "GET",
      `/api/hosts/available?controller_device_id=${encodeURIComponent(controllerDeviceId)}`
    );
  }

  requestPairing(controllerDeviceId: string, hostDeviceId: string) {
    return this.request<Pairing>("POST", "/api/pairings", {
      controller_device_id: controllerDeviceId,
      host_device_id: hostDeviceId,
    });
  }

  acceptPairing(pairingId: string, hostDeviceId: string) {
    return this.request<Pairing>(
      "POST",
      `/api/pairings/${encodeURIComponent(pairingId)}/accept`,
      { host_device_id: hostDeviceId }
    );
  }

  rejectPairing(pairingId: string, hostDeviceId: string) {
    return this.request<Pairing>(
      "POST",
      `/api/pairings/${encodeURIComponent(pairingId)}/reject`,
      { host_device_id: hostDeviceId }
    );
  }

  unbindPairing(pairingId: string, deviceId: string) {
    return this.request<Pairing>(
      "POST",
      `/api/pairings/${encodeURIComponent(pairingId)}/unbind`,
      { device_id: deviceId }
    );
  }

  createSession(pairingId: string, deviceId: string, mode: SessionMode) {
    return this.request<{ session: Session; session_token: string }>(
      "POST",
      "/api/sessions",
      { pairing_id: pairingId, device_id: deviceId, mode }
    );
  }

  stopSession(sessionId: string, deviceId: string) {
    return this.request<Session>(
      "POST",
      `/api/sessions/${encodeURIComponent(sessionId)}/stop`,
      { device_id: deviceId }
    );
  }

  revokeDevice(deviceId: string) {
    return this.request<{ revoked: true }>(
      "POST",
      `/api/devices/${encodeURIComponent(deviceId)}/revoke`
    );
  }
}
