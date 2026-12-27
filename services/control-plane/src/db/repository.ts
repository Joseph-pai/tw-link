import { randomUUID } from "node:crypto";
import {
  ErrorCodes,
  ProtocolError,
  computeHeartbeatTimeout,
  isPairingLockedStatus,
  isRoleAllowedOnPlatform,
} from "../../../../packages/protocol/src/index.ts";
import type {
  AuditAction,
  AuditLog,
  Device,
  DeviceRole,
  DeviceSummary,
  Pairing,
  PlatformKind,
  Session,
  SessionDisconnectReason,
  SessionMode,
  User,
} from "../../../../packages/protocol/src/index.ts";
import {
  generateOpaqueToken,
  hashPassword,
  hashToken,
  sanitizeAuditMetadata,
  verifyPassword,
} from "../security/crypto.ts";
import { SignalingHub } from "../ws/signaling-hub.ts";

interface StoredUser extends User {
  password_hash: string;
}

interface StoredSession extends Session {
  session_token_hash: string;
}

function toDeviceSummary(device: Device): DeviceSummary {
  return {
    device_id: device.id,
    device_name: device.device_name,
    platform: device.platform,
    app_version: device.app_version,
    role: device.role,
    presence: device.presence,
    last_seen_at: device.last_seen_at,
    revoked_at: device.revoked_at,
  };
}

function toPublicSession(session: StoredSession): Session {
  const { session_token_hash: _omit, ...rest } = session;
  return rest;
}

export class ControlPlaneStore {
  private readonly users = new Map<string, StoredUser>();
  private readonly usersByEmail = new Map<string, string>();
  private readonly accessTokens = new Map<string, string>(); // token_hash -> user_id
  private readonly deviceTokens = new Map<string, string>(); // token_hash -> device_id
  private readonly devices = new Map<string, Device>();
  private readonly pairings = new Map<string, Pairing>();
  private readonly sessions = new Map<string, StoredSession>();
  private readonly auditLogs: AuditLog[] = [];
  private nextAuditId = 1;

  readonly signaling: SignalingHub;

  constructor(signaling = new SignalingHub()) {
    this.signaling = signaling;
  }

  private recordAudit(params: {
    actor_user_id?: string | null;
    actor_device_id?: string | null;
    target_id?: string | null;
    action: AuditAction;
    ip_address?: string | null;
    metadata?: Record<string, unknown>;
  }): AuditLog {
    const entry: AuditLog = {
      id: this.nextAuditId++,
      actor_user_id: params.actor_user_id ?? null,
      actor_device_id: params.actor_device_id ?? null,
      target_id: params.target_id ?? null,
      action: params.action,
      ip_address: params.ip_address ?? null,
      metadata: sanitizeAuditMetadata(params.metadata),
      created_at: new Date().toISOString(),
    };
    this.auditLogs.push(entry);
    return entry;
  }

  private findLockedPairingForDevice(deviceId: string): Pairing | undefined {
    for (const pairing of this.pairings.values()) {
      if (
        isPairingLockedStatus(pairing.status) &&
        (pairing.controller_device_id === deviceId ||
          pairing.host_device_id === deviceId)
      ) {
        return pairing;
      }
    }
    return undefined;
  }

  private stopActiveSessions(
    pairingId: string,
    reason: SessionDisconnectReason
  ): void {
    const now = new Date().toISOString();
    const pairing = this.pairings.get(pairingId);
    for (const session of this.sessions.values()) {
      if (
        session.pairing_id === pairingId &&
        (session.status === "CONNECTING" ||
          session.status === "CONNECTED" ||
          session.status === "RECONNECTING")
      ) {
        session.status = "DISCONNECTED";
        session.ended_at = now;
        session.disconnect_reason = reason;
        if (pairing) {
          this.signaling.emitToMany(
            [pairing.controller_device_id, pairing.host_device_id],
            {
              type: "SESSION_STOPPED",
              session_id: session.id,
              pairing_id: pairingId,
              reason,
            }
          );
        }
      }
    }
  }

  // ---- Auth ----

  registerUser(
    email: string,
    password: string,
    ipAddress?: string | null
  ): { user_id: string; access_token: string } {
    const normalized = email.trim().toLowerCase();
    if (!normalized || !password || password.length < 8) {
      throw new ProtocolError(
        ErrorCodes.BAD_REQUEST,
        400,
        "Email is required and password must be at least 8 characters"
      );
    }
    if (this.usersByEmail.has(normalized)) {
      throw new ProtocolError(
        ErrorCodes.EMAIL_EXISTS,
        409,
        "Email is already registered"
      );
    }
    const id = randomUUID();
    const user: StoredUser = {
      id,
      email: normalized,
      password_hash: hashPassword(password),
      mfa_enabled: false,
      created_at: new Date().toISOString(),
    };
    this.users.set(id, user);
    this.usersByEmail.set(normalized, id);

    const token = generateOpaqueToken();
    this.accessTokens.set(hashToken(token), id);

    this.recordAudit({
      actor_user_id: id,
      target_id: id,
      action: "REGISTER",
      ip_address: ipAddress,
      metadata: { email: normalized },
    });

    return { user_id: id, access_token: token };
  }

  loginUser(
    email: string,
    password: string,
    ipAddress?: string | null
  ): { user_id: string; access_token: string } {
    const normalized = email.trim().toLowerCase();
    const userId = this.usersByEmail.get(normalized);
    if (!userId) {
      throw new ProtocolError(
        ErrorCodes.INVALID_CREDENTIALS,
        401,
        "Invalid email or password"
      );
    }
    const user = this.users.get(userId);
    if (!user || !verifyPassword(password, user.password_hash)) {
      throw new ProtocolError(
        ErrorCodes.INVALID_CREDENTIALS,
        401,
        "Invalid email or password"
      );
    }
    const token = generateOpaqueToken();
    this.accessTokens.set(hashToken(token), user.id);

    this.recordAudit({
      actor_user_id: user.id,
      target_id: user.id,
      action: "LOGIN",
      ip_address: ipAddress,
      metadata: { email: normalized },
    });

    return { user_id: user.id, access_token: token };
  }

  authenticateUser(bearerToken: string | undefined): User {
    if (!bearerToken) {
      throw new ProtocolError(
        ErrorCodes.UNAUTHORIZED,
        401,
        "Missing authorization token"
      );
    }
    const userId = this.accessTokens.get(hashToken(bearerToken));
    if (!userId) {
      throw new ProtocolError(
        ErrorCodes.UNAUTHORIZED,
        401,
        "Invalid or expired authorization token"
      );
    }
    const user = this.users.get(userId);
    if (!user) {
      throw new ProtocolError(ErrorCodes.UNAUTHORIZED, 401, "User not found");
    }
    const { password_hash: _omit, ...publicUser } = user;
    return publicUser;
  }

  // ---- Devices ----

  registerDevice(
    ownerUserId: string,
    payload: Record<string, unknown>,
    ipAddress?: string | null
  ): { device: DeviceSummary; device_token: string } {
    if ("private_key" in payload || "wg_private_key" in payload) {
      throw new ProtocolError(
        ErrorCodes.PRIVATE_KEY_FORBIDDEN,
        400,
        "Private keys must never be uploaded to the control plane"
      );
    }

    const deviceName = String(payload.device_name ?? "").trim();
    const platform = payload.platform as PlatformKind;
    const appVersion = String(payload.app_version ?? "0.1.0").trim();
    const publicKey = String(payload.public_key ?? "").trim();
    const wgPublicKey =
      typeof payload.wg_public_key === "string"
        ? payload.wg_public_key.trim()
        : null;
    const role = (payload.role ?? "UNASSIGNED") as DeviceRole;

    if (!deviceName || !publicKey) {
      throw new ProtocolError(
        ErrorCodes.BAD_REQUEST,
        400,
        "device_name and public_key are required"
      );
    }
    if (platform !== "windows" && platform !== "macos") {
      throw new ProtocolError(
        ErrorCodes.BAD_REQUEST,
        400,
        "platform must be windows or macos"
      );
    }
    if (!isRoleAllowedOnPlatform(platform, role)) {
      throw new ProtocolError(
        ErrorCodes.INVALID_PLATFORM_ROLE,
        400,
        `Role ${role} is not supported on platform ${platform}`
      );
    }

    const now = new Date().toISOString();
    const device: Device = {
      id: randomUUID(),
      owner_user_id: ownerUserId,
      device_name: deviceName,
      platform,
      app_version: appVersion,
      role,
      public_key: publicKey,
      wg_public_key: wgPublicKey,
      presence: "ONLINE",
      last_seen_at: now,
      created_at: now,
      revoked_at: null,
    };
    this.devices.set(device.id, device);

    const deviceToken = generateOpaqueToken();
    this.deviceTokens.set(hashToken(deviceToken), device.id);

    this.recordAudit({
      actor_user_id: ownerUserId,
      actor_device_id: device.id,
      target_id: device.id,
      action: "REGISTER",
      ip_address: ipAddress,
      metadata: { device_name: deviceName, platform, role },
    });

    return { device: toDeviceSummary(device), device_token: deviceToken };
  }

  private assertOwnedActiveDevice(ownerUserId: string, deviceId: string): Device {
    const device = this.devices.get(deviceId);
    if (!device) {
      throw new ProtocolError(ErrorCodes.NOT_FOUND, 404, "Device not found");
    }
    if (device.owner_user_id !== ownerUserId) {
      throw new ProtocolError(
        ErrorCodes.FORBIDDEN,
        403,
        "Not authorized to access this device"
      );
    }
    if (device.revoked_at !== null) {
      throw new ProtocolError(
        ErrorCodes.DEVICE_REVOKED,
        403,
        "Device has been revoked"
      );
    }
    return device;
  }

  listUserDevices(ownerUserId: string): DeviceSummary[] {
    const list: DeviceSummary[] = [];
    for (const device of this.devices.values()) {
      if (device.owner_user_id === ownerUserId) {
        list.push(toDeviceSummary(device));
      }
    }
    return list;
  }

  setDeviceRole(
    ownerUserId: string,
    deviceId: string,
    role: DeviceRole
  ): DeviceSummary {
    const device = this.assertOwnedActiveDevice(ownerUserId, deviceId);
    if (!isRoleAllowedOnPlatform(device.platform, role)) {
      throw new ProtocolError(
        ErrorCodes.INVALID_PLATFORM_ROLE,
        400,
        `Role ${role} is not supported on platform ${device.platform}`
      );
    }
    if (this.findLockedPairingForDevice(device.id)) {
      throw new ProtocolError(
        ErrorCodes.ROLE_LOCKED_WHILE_PAIRED,
        409,
        "Cannot change role while device has a PENDING or ACTIVE pairing"
      );
    }

    const previousRole = device.role;
    device.role = role;

    this.recordAudit({
      actor_user_id: ownerUserId,
      actor_device_id: device.id,
      target_id: device.id,
      action: "ROLE_CHANGE",
      metadata: { from: previousRole, to: role },
    });

    return toDeviceSummary(device);
  }

  listAvailableHosts(ownerUserId: string, controllerDeviceId: string): DeviceSummary[] {
    const controller = this.assertOwnedActiveDevice(ownerUserId, controllerDeviceId);
    if (controller.role !== "CONTROLLER") {
      throw new ProtocolError(
        ErrorCodes.FORBIDDEN,
        403,
        "Only CONTROLLER devices can list available hosts"
      );
    }
    const result: DeviceSummary[] = [];
    for (const device of this.devices.values()) {
      if (
        device.owner_user_id === ownerUserId &&
        device.role === "HOST" &&
        device.revoked_at === null &&
        device.id !== controller.id &&
        !this.findLockedPairingForDevice(device.id)
      ) {
        result.push(toDeviceSummary(device));
      }
    }
    return result;
  }

  heartbeat(
    ownerUserId: string,
    deviceId: string
  ): {
    presence: "ONLINE";
    pairing: Pairing | null;
    active_sessions: Session[];
  } {
    const device = this.assertOwnedActiveDevice(ownerUserId, deviceId);
    const wasOffline = device.presence === "OFFLINE";
    device.presence = "ONLINE";
    device.last_seen_at = new Date().toISOString();

    const pairing = this.findLockedPairingForDevice(device.id) ?? null;
    if (wasOffline && pairing) {
      const peerId =
        pairing.controller_device_id === device.id
          ? pairing.host_device_id
          : pairing.controller_device_id;
      this.signaling.emitToDevice(peerId, {
        type: "PEER_PRESENCE_CHANGED",
        device_id: device.id,
        presence: "ONLINE",
        pairing_id: pairing.id,
      });
    }

    const activeSessions: Session[] = [];
    if (pairing) {
      for (const s of this.sessions.values()) {
        if (s.pairing_id === pairing.id && s.status !== "DISCONNECTED" && s.status !== "FAILED") {
          activeSessions.push(toPublicSession(s));
        }
      }
    }

    return {
      presence: "ONLINE",
      pairing,
      active_sessions: activeSessions,
    };
  }

  /**
   * Simulates/handles heartbeat monitor timeout.
   * CRITICAL INVARIANT: disconnect != unbind.
   * Marks presence OFFLINE and moves active sessions to RECONNECTING,
   * while preserving pairing.status === 'ACTIVE'.
   */
  markDeviceHeartbeatTimeout(deviceId: string): {
    presence: "OFFLINE";
    pairingReleased: false;
    reconnectingSessionIds: string[];
  } {
    const device = this.devices.get(deviceId);
    if (!device) {
      throw new ProtocolError(ErrorCodes.NOT_FOUND, 404, "Device not found");
    }
    device.presence = "OFFLINE";

    const pairing = this.findLockedPairingForDevice(deviceId);
    const relatedSessions: Session[] = [];
    if (pairing) {
      for (const s of this.sessions.values()) {
        if (s.pairing_id === pairing.id) {
          relatedSessions.push(s);
        }
      }
    }

    const outcome = computeHeartbeatTimeout(relatedSessions);
    for (const sid of outcome.reconnectingSessionIds) {
      const s = this.sessions.get(sid);
      if (s) {
        s.status = "RECONNECTING";
        s.disconnect_reason = "NETWORK_LOST";
      }
    }

    if (pairing) {
      const peerId =
        pairing.controller_device_id === deviceId
          ? pairing.host_device_id
          : pairing.controller_device_id;
      this.signaling.emitToDevice(peerId, {
        type: "PEER_PRESENCE_CHANGED",
        device_id: deviceId,
        presence: "OFFLINE",
        pairing_id: pairing.id,
      });
    }

    return outcome;
  }

  // ---- Pairings (strict 1:1 exclusive lock) ----

  requestPairing(
    ownerUserId: string,
    controllerDeviceId: string,
    hostDeviceId: string
  ): Pairing {
    if (controllerDeviceId === hostDeviceId) {
      throw new ProtocolError(
        ErrorCodes.SELF_PAIRING,
        400,
        "A device cannot pair with itself"
      );
    }

    const controller = this.assertOwnedActiveDevice(
      ownerUserId,
      controllerDeviceId
    );
    const host = this.assertOwnedActiveDevice(ownerUserId, hostDeviceId);

    if (controller.role !== "CONTROLLER") {
      throw new ProtocolError(
        ErrorCodes.FORBIDDEN,
        403,
        "Requesting device must have role CONTROLLER"
      );
    }
    if (host.role !== "HOST") {
      throw new ProtocolError(
        ErrorCodes.BAD_REQUEST,
        400,
        "Target device must have role HOST"
      );
    }

    // Mirrors PostgreSQL Partial Unique Index checks inside a single synchronous critical section.
    if (this.findLockedPairingForDevice(controller.id)) {
      this.recordAudit({
        actor_user_id: ownerUserId,
        actor_device_id: controller.id,
        target_id: host.id,
        action: "PAIR_DENIED",
        metadata: { reason: ErrorCodes.ALREADY_PAIRED_CONTROLLER },
      });
      throw new ProtocolError(
        ErrorCodes.ALREADY_PAIRED_CONTROLLER,
        409,
        "Controller already has a PENDING or ACTIVE pairing"
      );
    }

    if (this.findLockedPairingForDevice(host.id)) {
      this.recordAudit({
        actor_user_id: ownerUserId,
        actor_device_id: controller.id,
        target_id: host.id,
        action: "PAIR_DENIED",
        metadata: { reason: ErrorCodes.HOST_BUSY },
      });
      throw new ProtocolError(
        ErrorCodes.HOST_BUSY,
        409,
        "Target host is already paired or has a pending pairing request"
      );
    }

    const pairing: Pairing = {
      id: randomUUID(),
      controller_device_id: controller.id,
      host_device_id: host.id,
      status: "PENDING",
      created_by: controller.id,
      created_at: new Date().toISOString(),
      activated_at: null,
      unbound_at: null,
      end_reason: null,
    };
    this.pairings.set(pairing.id, pairing);

    this.recordAudit({
      actor_user_id: ownerUserId,
      actor_device_id: controller.id,
      target_id: pairing.id,
      action: "PAIR_REQUEST",
      metadata: { host_device_id: host.id },
    });

    this.signaling.emitToDevice(host.id, {
      type: "PAIRING_REQUESTED",
      pairing,
    });

    return pairing;
  }

  acceptPairing(
    ownerUserId: string,
    pairingId: string,
    hostDeviceId: string
  ): Pairing {
    this.assertOwnedActiveDevice(ownerUserId, hostDeviceId);
    const pairing = this.pairings.get(pairingId);
    if (!pairing) {
      throw new ProtocolError(ErrorCodes.NOT_FOUND, 404, "Pairing not found");
    }
    if (pairing.host_device_id !== hostDeviceId) {
      throw new ProtocolError(
        ErrorCodes.FORBIDDEN,
        403,
        "Only the target HOST can accept this pairing request"
      );
    }
    if (pairing.status !== "PENDING") {
      throw new ProtocolError(
        ErrorCodes.INVALID_STATE,
        409,
        `Cannot accept pairing in state ${pairing.status}`
      );
    }

    pairing.status = "ACTIVE";
    pairing.activated_at = new Date().toISOString();

    this.recordAudit({
      actor_user_id: ownerUserId,
      actor_device_id: hostDeviceId,
      target_id: pairing.id,
      action: "PAIR_ACCEPT",
      metadata: { controller_device_id: pairing.controller_device_id },
    });

    this.signaling.emitToMany(
      [pairing.controller_device_id, pairing.host_device_id],
      {
        type: "PAIRING_ACTIVATED",
        pairing,
      }
    );

    return pairing;
  }

  rejectPairing(
    ownerUserId: string,
    pairingId: string,
    hostDeviceId: string
  ): Pairing {
    this.assertOwnedActiveDevice(ownerUserId, hostDeviceId);
    const pairing = this.pairings.get(pairingId);
    if (!pairing) {
      throw new ProtocolError(ErrorCodes.NOT_FOUND, 404, "Pairing not found");
    }
    if (pairing.host_device_id !== hostDeviceId) {
      throw new ProtocolError(
        ErrorCodes.FORBIDDEN,
        403,
        "Only the target HOST can reject this pairing request"
      );
    }
    if (pairing.status !== "PENDING") {
      throw new ProtocolError(
        ErrorCodes.INVALID_STATE,
        409,
        `Cannot reject pairing in state ${pairing.status}`
      );
    }

    pairing.status = "REJECTED";
    pairing.unbound_at = new Date().toISOString();
    pairing.end_reason = "HOST_REJECT";

    this.recordAudit({
      actor_user_id: ownerUserId,
      actor_device_id: hostDeviceId,
      target_id: pairing.id,
      action: "PAIR_REJECT",
    });

    this.signaling.emitToMany(
      [pairing.controller_device_id, pairing.host_device_id],
      {
        type: "PAIRING_REJECTED",
        pairing,
      }
    );

    return pairing;
  }

  getCurrentPairing(ownerUserId: string, deviceId: string): Pairing | null {
    this.assertOwnedActiveDevice(ownerUserId, deviceId);
    return this.findLockedPairingForDevice(deviceId) ?? null;
  }

  /**
   * Either side may manually unbind at any time, even when the peer is OFFLINE.
   */
  unbindPairing(
    ownerUserId: string,
    pairingId: string,
    actorDeviceId: string
  ): Pairing {
    this.assertOwnedActiveDevice(ownerUserId, actorDeviceId);
    const pairing = this.pairings.get(pairingId);
    if (!pairing) {
      throw new ProtocolError(ErrorCodes.NOT_FOUND, 404, "Pairing not found");
    }
    if (
      pairing.controller_device_id !== actorDeviceId &&
      pairing.host_device_id !== actorDeviceId
    ) {
      throw new ProtocolError(
        ErrorCodes.FORBIDDEN,
        403,
        "Only paired devices can unbind"
      );
    }
    if (!isPairingLockedStatus(pairing.status)) {
      throw new ProtocolError(
        ErrorCodes.INVALID_STATE,
        409,
        `Cannot unbind pairing in state ${pairing.status}`
      );
    }

    pairing.status = "UNBOUND";
    pairing.unbound_at = new Date().toISOString();
    pairing.end_reason = "USER_UNBIND";

    this.stopActiveSessions(pairing.id, "UNBOUND");

    this.recordAudit({
      actor_user_id: ownerUserId,
      actor_device_id: actorDeviceId,
      target_id: pairing.id,
      action: "UNBIND",
    });

    this.signaling.emitToMany(
      [pairing.controller_device_id, pairing.host_device_id],
      {
        type: "PAIRING_UNBOUND",
        pairing,
      }
    );

    return pairing;
  }

  revokeDevice(ownerUserId: string, deviceId: string): { revoked: true } {
    const device = this.devices.get(deviceId);
    if (!device) {
      throw new ProtocolError(ErrorCodes.NOT_FOUND, 404, "Device not found");
    }
    if (device.owner_user_id !== ownerUserId) {
      throw new ProtocolError(ErrorCodes.FORBIDDEN, 403, "Forbidden");
    }

    device.revoked_at = new Date().toISOString();
    device.presence = "OFFLINE";

    // Invalidate all tokens belonging to this device.
    for (const [tokenHash, mappedDeviceId] of this.deviceTokens.entries()) {
      if (mappedDeviceId === device.id) {
        this.deviceTokens.delete(tokenHash);
      }
    }

    const activePairing = this.findLockedPairingForDevice(device.id);
    if (activePairing) {
      activePairing.status = "REVOKED";
      activePairing.unbound_at = new Date().toISOString();
      activePairing.end_reason = "DEVICE_REVOKED";
      this.stopActiveSessions(activePairing.id, "REVOKED");
      this.signaling.emitToMany(
        [activePairing.controller_device_id, activePairing.host_device_id],
        {
          type: "PAIRING_REVOKED",
          pairing: activePairing,
        }
      );
    }

    this.recordAudit({
      actor_user_id: ownerUserId,
      actor_device_id: device.id,
      target_id: device.id,
      action: "REVOKE",
    });

    return { revoked: true };
  }

  // ---- Sessions ----

  createSession(
    ownerUserId: string,
    pairingId: string,
    actorDeviceId: string,
    mode: SessionMode
  ): { session: Session; session_token: string } {
    this.assertOwnedActiveDevice(ownerUserId, actorDeviceId);
    const pairing = this.pairings.get(pairingId);
    if (!pairing) {
      throw new ProtocolError(ErrorCodes.NOT_FOUND, 404, "Pairing not found");
    }
    if (
      pairing.controller_device_id !== actorDeviceId &&
      pairing.host_device_id !== actorDeviceId
    ) {
      throw new ProtocolError(ErrorCodes.FORBIDDEN, 403, "Forbidden");
    }
    if (pairing.status !== "ACTIVE") {
      throw new ProtocolError(
        ErrorCodes.PAIRING_NOT_ACTIVE,
        403,
        "Pairing must be ACTIVE before starting a session"
      );
    }
    const host = this.devices.get(pairing.host_device_id);
    if (!host || host.presence !== "ONLINE") {
      throw new ProtocolError(
        ErrorCodes.HOST_OFFLINE,
        409,
        "Host is currently offline; pairing remains ACTIVE and waiting for reconnect"
      );
    }

    const sessionToken = generateOpaqueToken();
    const now = Date.now();
    const session: StoredSession = {
      id: randomUUID(),
      pairing_id: pairing.id,
      mode,
      status: "CONNECTING",
      transport_path: null,
      session_token_hash: hashToken(sessionToken),
      token_expires_at: new Date(now + 15 * 60 * 1000).toISOString(),
      started_at: new Date(now).toISOString(),
      ended_at: null,
      disconnect_reason: null,
    };
    this.sessions.set(session.id, session);

    this.recordAudit({
      actor_user_id: ownerUserId,
      actor_device_id: actorDeviceId,
      target_id: session.id,
      action: "SESSION_START",
      metadata: { pairing_id: pairing.id, mode },
    });

    return { session: toPublicSession(session), session_token: sessionToken };
  }

  stopSession(
    ownerUserId: string,
    sessionId: string,
    actorDeviceId: string
  ): Session {
    this.assertOwnedActiveDevice(ownerUserId, actorDeviceId);
    const session = this.sessions.get(sessionId);
    if (!session) {
      throw new ProtocolError(ErrorCodes.NOT_FOUND, 404, "Session not found");
    }
    const pairing = this.pairings.get(session.pairing_id);
    if (
      !pairing ||
      (pairing.controller_device_id !== actorDeviceId &&
        pairing.host_device_id !== actorDeviceId)
    ) {
      throw new ProtocolError(ErrorCodes.FORBIDDEN, 403, "Forbidden");
    }

    const isHostAbort = pairing.host_device_id === actorDeviceId;
    const reason: SessionDisconnectReason = isHostAbort
      ? "HOST_ABORT"
      : "USER_STOP";

    session.status = "DISCONNECTED";
    session.ended_at = new Date().toISOString();
    session.disconnect_reason = reason;

    this.recordAudit({
      actor_user_id: ownerUserId,
      actor_device_id: actorDeviceId,
      target_id: session.id,
      action: isHostAbort ? "HOST_ABORT" : "SESSION_STOP",
      metadata: { pairing_id: pairing.id },
    });

    this.signaling.emitToMany(
      [pairing.controller_device_id, pairing.host_device_id],
      {
        type: "SESSION_STOPPED",
        session_id: session.id,
        pairing_id: pairing.id,
        reason,
      }
    );

    return toPublicSession(session);
  }

  listAuditLogsForUser(ownerUserId: string): AuditLog[] {
    return this.auditLogs.filter((entry) => entry.actor_user_id === ownerUserId);
  }
}
