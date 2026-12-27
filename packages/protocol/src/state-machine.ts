import type {
  DeviceRole,
  PairingStatus,
  PlatformKind,
  PresenceStatus,
  Session,
  SessionStatus,
} from "./types.ts";

export function isPairingLockedStatus(status: PairingStatus): boolean {
  return status === "PENDING" || status === "ACTIVE";
}

export function isRoleAllowedOnPlatform(
  platform: PlatformKind,
  role: DeviceRole
): boolean {
  if (role === "UNASSIGNED" || role === "CONTROLLER") {
    return true;
  }
  // In v2.0, only Windows is allowed to act as a Taipei HOST.
  return platform === "windows";
}

const PAIRING_TRANSITIONS: Record<PairingStatus, readonly PairingStatus[]> = {
  PENDING: ["ACTIVE", "REJECTED", "UNBOUND", "REVOKED"],
  ACTIVE: ["UNBOUND", "REVOKED"],
  UNBOUND: [],
  REVOKED: [],
  REJECTED: [],
};

export function canTransitionPairing(
  from: PairingStatus,
  to: PairingStatus
): boolean {
  return PAIRING_TRANSITIONS[from].includes(to);
}

const SESSION_TRANSITIONS: Record<SessionStatus, readonly SessionStatus[]> = {
  CONNECTING: ["CONNECTED", "RECONNECTING", "DISCONNECTED", "FAILED"],
  CONNECTED: ["RECONNECTING", "DISCONNECTED", "FAILED"],
  RECONNECTING: ["CONNECTED", "DISCONNECTED", "FAILED"],
  DISCONNECTED: [],
  FAILED: [],
};

export function canTransitionSession(
  from: SessionStatus,
  to: SessionStatus
): boolean {
  return SESSION_TRANSITIONS[from].includes(to);
}

export interface HeartbeatTimeoutResult {
  presence: PresenceStatus;
  reconnectingSessionIds: string[];
  pairingReleased: false;
}

/**
 * Enforces the confirmed disconnect semantics:
 * Heartbeat timeout ONLY marks presence as OFFLINE and moves active sessions
 * into RECONNECTING. It NEVER releases the 1:1 pairing lock.
 */
export function computeHeartbeatTimeout(
  sessions: readonly Session[]
): HeartbeatTimeoutResult {
  const reconnectingSessionIds: string[] = [];
  for (const session of sessions) {
    if (session.status === "CONNECTING" || session.status === "CONNECTED") {
      reconnectingSessionIds.push(session.id);
    }
  }
  return {
    presence: "OFFLINE",
    reconnectingSessionIds,
    pairingReleased: false,
  };
}
