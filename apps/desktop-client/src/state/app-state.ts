import { isRoleAllowedOnPlatform } from "../../../../packages/protocol/src/state-machine.ts";
import type {
  ConnectionState,
  DeviceRole,
  DeviceSummary,
  Pairing,
  PlatformKind,
  PresenceStatus,
  SessionMode,
} from "../../../../packages/protocol/src/types.ts";

export interface LocalDeviceProfile {
  deviceId: string;
  deviceName: string;
  platform: PlatformKind;
  role: DeviceRole;
  publicKey: string;
  presence: PresenceStatus;
}

export interface DesktopAppState {
  initialized: boolean;
  localDevice: LocalDeviceProfile | null;
  currentPairing: Pairing | null;
  peerDevice: DeviceSummary | null;
  availableHosts: DeviceSummary[];
  connectionState: ConnectionState;
  gatewayEnabled: boolean;
  desktopEnabled: boolean;
  beingControlled: boolean;
  activeMode: SessionMode | null;
  lastError: string | null;
}

export function createInitialDesktopState(): DesktopAppState {
  return {
    initialized: false,
    localDevice: null,
    currentPairing: null,
    peerDevice: null,
    availableHosts: [],
    connectionState: "IDLE",
    gatewayEnabled: false,
    desktopEnabled: false,
    beingControlled: false,
    activeMode: null,
    lastError: null,
  };
}

export function isRoleSwitchLocked(state: DesktopAppState): boolean {
  const status = state.currentPairing?.status;
  return status === "PENDING" || status === "ACTIVE";
}

export function canSelectRole(
  platform: PlatformKind,
  role: DeviceRole,
  state: DesktopAppState
): boolean {
  if (isRoleSwitchLocked(state)) {
    return false;
  }
  return isRoleAllowedOnPlatform(platform, role);
}

/**
 * Transitions client UI state when peer drops offline.
 * Preserves currentPairing (disconnect != unbind) and enters RECONNECTING.
 */
export function applyPeerPresenceChange(
  state: DesktopAppState,
  peerPresence: PresenceStatus
): DesktopAppState {
  if (!state.peerDevice || !state.currentPairing) {
    return state;
  }
  const nextPeer: DeviceSummary = {
    ...state.peerDevice,
    presence: peerPresence,
  };
  let nextConnectionState = state.connectionState;
  if (peerPresence === "OFFLINE" && state.connectionState === "CONNECTED") {
    nextConnectionState = "RECONNECTING";
  } else if (
    peerPresence === "ONLINE" &&
    state.connectionState === "RECONNECTING"
  ) {
    nextConnectionState = "CONNECTED";
  }

  return {
    ...state,
    peerDevice: nextPeer,
    connectionState: nextConnectionState,
  };
}

/**
 * Handles manual unbind (allowed even when peer is OFFLINE).
 */
export function applyManualUnbind(state: DesktopAppState): DesktopAppState {
  return {
    ...state,
    currentPairing: null,
    peerDevice: null,
    connectionState: "IDLE",
    gatewayEnabled: false,
    desktopEnabled: false,
    beingControlled: false,
    activeMode: null,
    lastError: null,
  };
}

/**
 * Host one-click abort immediately terminates active control without releasing pairing.
 */
export function applyHostAbortAll(state: DesktopAppState): DesktopAppState {
  return {
    ...state,
    connectionState: "DISCONNECTED",
    beingControlled: false,
    desktopEnabled: false,
    gatewayEnabled: false,
    activeMode: null,
  };
}

export function getDeviceDisplayLabel(
  profile: LocalDeviceProfile | null
): string {
  if (!profile) return "—";
  return `${profile.deviceName} (${profile.role})`;
}
