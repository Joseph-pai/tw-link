import { isRoleAllowedOnPlatform } from "../../../../packages/protocol/src/state-machine.ts";
import type {
  ConnectionState,
  DeviceRole,
  DeviceSummary,
  Pairing,
  PlatformKind,
  PresenceStatus,
  Session,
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
  activeSessions: Session[];
  connectionState: ConnectionState;
  gatewayEnabled: boolean;
  desktopEnabled: boolean;
  /** Host-side toggle: defaults to true so controller can connect immediately. */
  desktopSharingAllowed: boolean;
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
    activeSessions: [],
    connectionState: "IDLE",
    gatewayEnabled: false,
    desktopEnabled: false,
    desktopSharingAllowed: true,
    beingControlled: false,
    activeMode: null,
    lastError: null,
  };
}

export interface HostControlSummary {
  desktopActive: boolean;
  gatewayActive: boolean;
  labelZh: string;
}

/**
 * Summarizes what the Shanghai controller is currently doing on the Taipei host:
 * remote desktop (using apps), gateway (routing Internet), both, or standby.
 */
export function summarizeHostControlStatus(
  activeSessions: readonly Session[],
  sharingScreen = false
): HostControlSummary {
  const desktopActive =
    sharingScreen ||
    activeSessions.some(
      (s) =>
        s.mode === "DESKTOP" &&
        (s.status === "CONNECTING" ||
          s.status === "CONNECTED" ||
          s.status === "RECONNECTING")
    );
  const gatewayActive = activeSessions.some(
    (s) =>
      s.mode === "GATEWAY" &&
      (s.status === "CONNECTING" ||
        s.status === "CONNECTED" ||
        s.status === "RECONNECTING")
  );

  let labelZh = "已配對待機（主控端目前未連線任何功能）";
  if (desktopActive && gatewayActive) {
    labelZh = "主控端連線中：同時使用受控端電腦程式 ＋ 台灣網路出口上網";
  } else if (desktopActive) {
    labelZh = "主控端連線中：正在使用受控端電腦程式（遠端桌面 / WebRTC）";
  } else if (gatewayActive) {
    labelZh = "主控端連線中：正在透過受控端連線上網（台灣網路出口 / WireGuard VPN）";
  }

  return { desktopActive, gatewayActive, labelZh };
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
    activeSessions: [],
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
    activeSessions: [],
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
