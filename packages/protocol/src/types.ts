export type PlatformKind = "windows" | "macos";

export type DeviceRole = "UNASSIGNED" | "CONTROLLER" | "HOST";

export type PresenceStatus = "ONLINE" | "OFFLINE";

export type PairingStatus =
  | "PENDING"
  | "ACTIVE"
  | "UNBOUND"
  | "REVOKED"
  | "REJECTED";

export type PairingEndReason =
  | "USER_UNBIND"
  | "HOST_REJECT"
  | "DEVICE_REVOKED"
  | "ADMIN_FORCE";

export type SessionMode = "GATEWAY" | "DESKTOP";

export type SessionStatus =
  | "CONNECTING"
  | "CONNECTED"
  | "RECONNECTING"
  | "DISCONNECTED"
  | "FAILED";

export type SessionDisconnectReason =
  | "USER_STOP"
  | "HOST_ABORT"
  | "NETWORK_LOST"
  | "UNBOUND"
  | "REVOKED"
  | "ERROR";

export type TransportPath = "P2P" | "RELAY";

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

export type AuditAction =
  | "REGISTER"
  | "LOGIN"
  | "ROLE_CHANGE"
  | "PAIR_REQUEST"
  | "PAIR_ACCEPT"
  | "PAIR_REJECT"
  | "PAIR_DENIED"
  | "UNBIND"
  | "SESSION_START"
  | "SESSION_STOP"
  | "HOST_ABORT"
  | "REVOKE";

export interface User {
  id: string;
  email: string;
  mfa_enabled: boolean;
  created_at: string;
}

export interface Device {
  id: string;
  owner_user_id: string;
  device_name: string;
  platform: PlatformKind;
  app_version: string;
  role: DeviceRole;
  public_key: string;
  wg_public_key: string | null;
  presence: PresenceStatus;
  last_seen_at: string;
  created_at: string;
  revoked_at: string | null;
}

export interface DeviceSummary {
  device_id: string;
  device_name: string;
  platform: PlatformKind;
  app_version: string;
  role: DeviceRole;
  presence: PresenceStatus;
  last_seen_at: string;
  revoked_at: string | null;
}

export interface Pairing {
  id: string;
  controller_device_id: string;
  host_device_id: string;
  status: PairingStatus;
  created_by: string;
  created_at: string;
  activated_at: string | null;
  unbound_at: string | null;
  end_reason: PairingEndReason | null;
}

export interface Session {
  id: string;
  pairing_id: string;
  mode: SessionMode;
  status: SessionStatus;
  transport_path: TransportPath | null;
  token_expires_at: string;
  started_at: string;
  ended_at: string | null;
  disconnect_reason: SessionDisconnectReason | null;
}

export interface AuditLog {
  id: number;
  actor_device_id: string | null;
  actor_user_id: string | null;
  target_id: string | null;
  action: AuditAction;
  ip_address: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export type SignalingEvent =
  | { type: "HOST_LIST_UPDATED"; hosts: DeviceSummary[] }
  | { type: "PAIRING_REQUESTED"; pairing: Pairing }
  | { type: "PAIRING_ACTIVATED"; pairing: Pairing }
  | { type: "PAIRING_REJECTED"; pairing: Pairing }
  | { type: "PAIRING_UNBOUND"; pairing: Pairing }
  | { type: "PAIRING_REVOKED"; pairing: Pairing }
  | {
      type: "PEER_PRESENCE_CHANGED";
      device_id: string;
      presence: PresenceStatus;
      pairing_id: string;
    }
  | {
      type: "SESSION_STOPPED";
      session_id: string;
      pairing_id: string;
      reason: SessionDisconnectReason;
    }
  | {
      type: "WG_ENDPOINT_UPDATE";
      pairing_id: string;
      endpoint: string;
      transport_path: TransportPath;
    }
  | {
      type: "SIGNAL_OFFER" | "SIGNAL_ANSWER" | "SIGNAL_ICE";
      pairing_id: string;
      from_device_id: string;
      payload: Record<string, unknown>;
    };
