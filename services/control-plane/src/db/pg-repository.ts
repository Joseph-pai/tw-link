import { Pool } from "pg";
import { randomUUID } from "node:crypto";
import {
  ErrorCodes,
  ProtocolError,
  isRoleAllowedOnPlatform,
} from "../../../../packages/protocol/src/index.ts";
import type {
  DeviceRole,
  DeviceSummary,
  Pairing,
  PlatformKind,
  SessionMode,
} from "../../../../packages/protocol/src/index.ts";
import {
  hashPassword,
  hashToken,
  sanitizeAuditMetadata,
  verifyPassword,
} from "../security/crypto.ts";
import { signUserToken, verifyUserToken } from "../security/stateless-token.ts";

let sharedPool: Pool | null = null;

function getPool(): Pool {
  if (!sharedPool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error("DATABASE_URL is not configured");
    }
    sharedPool = new Pool({
      connectionString,
      max: 5,
      ssl: { rejectUnauthorized: false },
    });
  }
  return sharedPool;
}

function mapDeviceSummary(row: Record<string, unknown>): DeviceSummary {
  const lastSeenIso = new Date(String(row.last_seen_at)).toISOString();
  const lastSeenMs = Date.parse(lastSeenIso);
  // Treat device as OFFLINE when no heartbeat arrived in the last 5 minutes.
  // Paired with 2-minute host heartbeats and explicit offline updates on close/logout.
  const isFresh = Number.isFinite(lastSeenMs) && Date.now() - lastSeenMs < 300_000;
  const effectivePresence: "ONLINE" | "OFFLINE" =
    row.presence === "ONLINE" && isFresh ? "ONLINE" : "OFFLINE";
  return {
    device_id: String(row.id),
    device_name: String(row.device_name),
    platform: row.platform as PlatformKind,
    app_version: String(row.app_version),
    role: row.role as DeviceRole,
    presence: effectivePresence,
    last_seen_at: lastSeenIso,
    revoked_at: row.revoked_at ? new Date(String(row.revoked_at)).toISOString() : null,
  };
}

function mapPairing(row: Record<string, unknown>): Pairing {
  return {
    id: String(row.id),
    controller_device_id: String(row.controller_device_id),
    host_device_id: String(row.host_device_id),
    status: row.status as Pairing["status"],
    created_by: String(row.created_by),
    created_at: new Date(String(row.created_at)).toISOString(),
    activated_at: row.activated_at
      ? new Date(String(row.activated_at)).toISOString()
      : null,
    unbound_at: row.unbound_at
      ? new Date(String(row.unbound_at)).toISOString()
      : null,
    end_reason: (row.end_reason as Pairing["end_reason"]) ?? null,
  };
}

export class PostgresControlPlaneRepository {
  private readonly pool: Pool;

  constructor(pool = getPool()) {
    this.pool = pool;
  }

  private async audit(params: {
    actor_user_id?: string | null;
    actor_device_id?: string | null;
    target_id?: string | null;
    action: string;
    metadata?: Record<string, unknown>;
  }) {
    await this.pool.query(
      `INSERT INTO audit_logs (actor_user_id, actor_device_id, target_id, action, metadata)
       VALUES ($1, $2, $3, $4, $5::jsonb)`,
      [
        params.actor_user_id ?? null,
        params.actor_device_id ?? null,
        params.target_id ?? null,
        params.action,
        JSON.stringify(sanitizeAuditMetadata(params.metadata)),
      ]
    );
  }

  async registerUser(email: string, password: string) {
    const normalized = email.trim().toLowerCase();
    if (!normalized || !password || password.length < 8) {
      throw new ProtocolError(
        ErrorCodes.BAD_REQUEST,
        400,
        "Email is required and password must be at least 8 characters"
      );
    }
    const id = randomUUID();
    try {
      await this.pool.query(
        `INSERT INTO users (id, email, password_hash) VALUES ($1, $2, $3)`,
        [id, normalized, hashPassword(password)]
      );
    } catch (err) {
      if ((err as { code?: string }).code === "23505") {
        throw new ProtocolError(ErrorCodes.EMAIL_EXISTS, 409, "Email already registered");
      }
      throw err;
    }
    await this.audit({
      actor_user_id: id,
      target_id: id,
      action: "REGISTER",
      metadata: { email: normalized },
    });
    return {
      user_id: id,
      access_token: signUserToken(id, normalized),
    };
  }

  async loginUser(email: string, password: string) {
    const normalized = email.trim().toLowerCase();
    const res = await this.pool.query(
      `SELECT id, email, password_hash FROM users WHERE email = $1`,
      [normalized]
    );
    const row = res.rows[0] as { id: string; email: string; password_hash: string } | undefined;
    if (!row || !verifyPassword(password, row.password_hash)) {
      throw new ProtocolError(
        ErrorCodes.INVALID_CREDENTIALS,
        401,
        "Invalid email or password"
      );
    }
    await this.audit({
      actor_user_id: row.id,
      target_id: row.id,
      action: "LOGIN",
      metadata: { email: row.email },
    });
    return {
      user_id: row.id,
      access_token: signUserToken(row.id, row.email),
    };
  }

  authenticateUser(bearerToken: string | undefined): { id: string; email: string } {
    if (!bearerToken) {
      throw new ProtocolError(ErrorCodes.UNAUTHORIZED, 401, "Missing authorization token");
    }
    const verified = verifyUserToken(bearerToken);
    if (!verified) {
      throw new ProtocolError(
        ErrorCodes.UNAUTHORIZED,
        401,
        "Invalid or expired authorization token"
      );
    }
    return { id: verified.user_id, email: verified.email };
  }

  async registerDevice(ownerUserId: string, payload: Record<string, unknown>) {
    if ("private_key" in payload || "wg_private_key" in payload) {
      throw new ProtocolError(
        ErrorCodes.PRIVATE_KEY_FORBIDDEN,
        400,
        "Private keys must never be uploaded to the control plane"
      );
    }
    const deviceName = String(payload.device_name ?? "").trim();
    const platform = payload.platform as PlatformKind;
    const role = (payload.role ?? "UNASSIGNED") as DeviceRole;
    const appVersion = String(payload.app_version ?? "0.1.0").trim();
    const publicKey = String(payload.public_key ?? "").trim();

    if (!deviceName || !publicKey) {
      throw new ProtocolError(
        ErrorCodes.BAD_REQUEST,
        400,
        "device_name and public_key are required"
      );
    }
    if (platform !== "windows" && platform !== "macos") {
      throw new ProtocolError(ErrorCodes.BAD_REQUEST, 400, "Invalid platform");
    }
    if (!isRoleAllowedOnPlatform(platform, role)) {
      throw new ProtocolError(
        ErrorCodes.INVALID_PLATFORM_ROLE,
        400,
        `Role ${role} is not allowed on ${platform}`
      );
    }

    // Deduplicate same owner + device_name + platform + role so reinstalling
    // or re-logging in on the same PC does not leave stale duplicate entries.
    const existing = await this.pool.query(
      `SELECT id FROM devices
       WHERE owner_user_id = $1
         AND device_name = $2
         AND platform = $3
         AND role = $4
         AND revoked_at IS NULL
       ORDER BY last_seen_at DESC
       LIMIT 1`,
      [ownerUserId, deviceName, platform, role]
    );

    if (existing.rows[0]?.id) {
      const existingId = String(existing.rows[0].id);
      const updated = await this.pool.query(
        `UPDATE devices
         SET app_version = $2, public_key = $3, presence = 'ONLINE', last_seen_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [existingId, appVersion, publicKey]
      );
      return {
        device: mapDeviceSummary(updated.rows[0] as Record<string, unknown>),
        device_token: signUserToken(ownerUserId, `device:${existingId}`),
      };
    }

    const id = randomUUID();
    const res = await this.pool.query(
      `INSERT INTO devices (id, owner_user_id, device_name, platform, app_version, role, public_key, presence, last_seen_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'ONLINE', NOW())
       RETURNING *`,
      [id, ownerUserId, deviceName, platform, appVersion, role, publicKey]
    );
    await this.audit({
      actor_user_id: ownerUserId,
      actor_device_id: id,
      target_id: id,
      action: "REGISTER",
      metadata: { device_name: deviceName, platform, role },
    });
    return {
      device: mapDeviceSummary(res.rows[0] as Record<string, unknown>),
      device_token: signUserToken(ownerUserId, `device:${id}`),
    };
  }

  async listUserDevices(ownerUserId: string): Promise<DeviceSummary[]> {
    const res = await this.pool.query(
      `SELECT * FROM devices WHERE owner_user_id = $1 ORDER BY created_at DESC`,
      [ownerUserId]
    );
    return res.rows.map((r) => mapDeviceSummary(r as Record<string, unknown>));
  }

  async revokeDevice(ownerUserId: string, deviceId: string): Promise<{ revoked: true }> {
    const res = await this.pool.query(
      `UPDATE devices
       SET revoked_at = NOW(), presence = 'OFFLINE'
       WHERE id = $1 AND owner_user_id = $2
       RETURNING id`,
      [deviceId, ownerUserId]
    );
    if (res.rows.length === 0) {
      throw new ProtocolError(ErrorCodes.NOT_FOUND, 404, "Device not found");
    }
    await this.pool.query(
      `UPDATE pairings
       SET status = 'REVOKED', unbound_at = NOW(), end_reason = 'DEVICE_REVOKED'
       WHERE (controller_device_id = $1 OR host_device_id = $1)
         AND status IN ('PENDING', 'ACTIVE')`,
      [deviceId]
    );
    await this.audit({
      actor_user_id: ownerUserId,
      actor_device_id: deviceId,
      target_id: deviceId,
      action: "REVOKE",
    });
    return { revoked: true };
  }

  async markDeviceOffline(ownerUserId: string, deviceId: string): Promise<{ presence: "OFFLINE" }> {
    await this.pool.query(
      `UPDATE devices
       SET presence = 'OFFLINE'
       WHERE id = $1 AND owner_user_id = $2 AND revoked_at IS NULL`,
      [deviceId, ownerUserId]
    );
    return { presence: "OFFLINE" };
  }

  async heartbeat(ownerUserId: string, deviceId: string) {
    const dev = await this.pool.query(
      `UPDATE devices
       SET presence = 'ONLINE', last_seen_at = NOW()
       WHERE id = $1 AND owner_user_id = $2 AND revoked_at IS NULL
       RETURNING *`,
      [deviceId, ownerUserId]
    );
    if (dev.rows.length === 0) {
      throw new ProtocolError(ErrorCodes.NOT_FOUND, 404, "Device not found or revoked");
    }
    const localRole = String(dev.rows[0].role ?? "");
    const pairing = await this.getCurrentPairing(ownerUserId, deviceId);
    let activeSessions: unknown[] = [];
    let peerDevice: DeviceSummary | null = null;
    let availableHosts: DeviceSummary[] = [];

    if (pairing) {
      const sessRes = await this.pool.query(
        `SELECT id, pairing_id, mode, status, transport_path, token_expires_at, started_at, ended_at, disconnect_reason
         FROM sessions
         WHERE pairing_id = $1
           AND status IN ('CONNECTING', 'CONNECTED', 'RECONNECTING')
         ORDER BY started_at DESC`,
        [pairing.id]
      );
      activeSessions = sessRes.rows;
      const peerId =
        pairing.controller_device_id === deviceId
          ? pairing.host_device_id
          : pairing.controller_device_id;
      const peerRes = await this.pool.query(
        `SELECT * FROM devices WHERE id = $1 AND owner_user_id = $2 LIMIT 1`,
        [peerId, ownerUserId]
      );
      if (peerRes.rows[0]) {
        peerDevice = mapDeviceSummary(peerRes.rows[0] as Record<string, unknown>);
      }
    } else if (localRole === "CONTROLLER") {
      availableHosts = await this.listAvailableHosts(ownerUserId);
    }

    return {
      presence: "ONLINE" as const,
      pairing,
      active_sessions: activeSessions,
      peer_device: peerDevice,
      available_hosts: availableHosts,
    };
  }

  async listAvailableHosts(ownerUserId: string): Promise<DeviceSummary[]> {
    const res = await this.pool.query(
      `SELECT d.* FROM devices d
       WHERE d.owner_user_id = $1
         AND d.role = 'HOST'
         AND d.revoked_at IS NULL
         AND NOT EXISTS (
           SELECT 1 FROM pairings p
           WHERE p.host_device_id = d.id AND p.status IN ('PENDING', 'ACTIVE')
         )
       ORDER BY d.last_seen_at DESC`,
      [ownerUserId]
    );
    return res.rows.map((r) => mapDeviceSummary(r as Record<string, unknown>));
  }

  async getCurrentPairing(ownerUserId: string, deviceId: string): Promise<Pairing | null> {
    const res = await this.pool.query(
      `SELECT p.* FROM pairings p
       JOIN devices d ON d.id = $1
       WHERE d.owner_user_id = $2
         AND p.status IN ('PENDING', 'ACTIVE')
         AND (p.controller_device_id = $1 OR p.host_device_id = $1)
       LIMIT 1`,
      [deviceId, ownerUserId]
    );
    return res.rows[0] ? mapPairing(res.rows[0] as Record<string, unknown>) : null;
  }

  async requestPairing(ownerUserId: string, controllerDeviceId: string, hostDeviceId: string): Promise<Pairing> {
    if (controllerDeviceId === hostDeviceId) {
      throw new ProtocolError(ErrorCodes.SELF_PAIRING, 400, "Cannot pair device with itself");
    }
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const devs = await client.query(
        `SELECT id, owner_user_id, role, revoked_at FROM devices
         WHERE id IN ($1, $2) ORDER BY id FOR UPDATE`,
        [controllerDeviceId, hostDeviceId]
      );
      if (devs.rows.length !== 2) {
        throw new ProtocolError(ErrorCodes.NOT_FOUND, 404, "Device not found");
      }
      for (const row of devs.rows as Array<{ owner_user_id: string; revoked_at: string | null }>) {
        if (row.owner_user_id !== ownerUserId) {
          throw new ProtocolError(ErrorCodes.FORBIDDEN, 403, "Forbidden");
        }
        if (row.revoked_at) {
          throw new ProtocolError(ErrorCodes.DEVICE_REVOKED, 403, "Device revoked");
        }
      }

      const id = randomUUID();
      const inserted = await client.query(
        `INSERT INTO pairings (id, controller_device_id, host_device_id, status, created_by, created_at)
         VALUES ($1, $2, $3, 'PENDING', $2, NOW())
         RETURNING *`,
        [id, controllerDeviceId, hostDeviceId]
      );
      await client.query(
        `INSERT INTO audit_logs (actor_user_id, actor_device_id, target_id, action, metadata)
         VALUES ($1, $2, $3, 'PAIR_REQUEST', $4::jsonb)`,
        [ownerUserId, controllerDeviceId, id, JSON.stringify({ host_device_id: hostDeviceId })]
      );
      await client.query("COMMIT");
      return mapPairing(inserted.rows[0] as Record<string, unknown>);
    } catch (err) {
      await client.query("ROLLBACK");
      if ((err as { code?: string }).code === "23505") {
        throw new ProtocolError(
          ErrorCodes.HOST_BUSY,
          409,
          "Controller or host already has a PENDING or ACTIVE pairing"
        );
      }
      throw err;
    } finally {
      client.release();
    }
  }

  async acceptPairing(ownerUserId: string, pairingId: string, hostDeviceId: string): Promise<Pairing> {
    const res = await this.pool.query(
      `UPDATE pairings p
       SET status = 'ACTIVE', activated_at = NOW()
       FROM devices d
       WHERE p.id = $1 AND p.host_device_id = $2 AND p.status = 'PENDING'
         AND d.id = $2 AND d.owner_user_id = $3
       RETURNING p.*`,
      [pairingId, hostDeviceId, ownerUserId]
    );
    if (res.rows.length === 0) {
      throw new ProtocolError(ErrorCodes.INVALID_STATE, 409, "Cannot accept pairing");
    }
    await this.audit({
      actor_user_id: ownerUserId,
      actor_device_id: hostDeviceId,
      target_id: pairingId,
      action: "PAIR_ACCEPT",
    });
    return mapPairing(res.rows[0] as Record<string, unknown>);
  }

  async rejectPairing(ownerUserId: string, pairingId: string, hostDeviceId: string): Promise<Pairing> {
    const res = await this.pool.query(
      `UPDATE pairings p
       SET status = 'REJECTED', unbound_at = NOW(), end_reason = 'HOST_REJECT'
       FROM devices d
       WHERE p.id = $1 AND p.host_device_id = $2 AND p.status = 'PENDING'
         AND d.id = $2 AND d.owner_user_id = $3
       RETURNING p.*`,
      [pairingId, hostDeviceId, ownerUserId]
    );
    if (res.rows.length === 0) {
      throw new ProtocolError(ErrorCodes.INVALID_STATE, 409, "Cannot reject pairing");
    }
    return mapPairing(res.rows[0] as Record<string, unknown>);
  }

  async unbindPairing(ownerUserId: string, pairingId: string, actorDeviceId: string): Promise<Pairing> {
    const res = await this.pool.query(
      `UPDATE pairings p
       SET status = 'UNBOUND', unbound_at = NOW(), end_reason = 'USER_UNBIND'
       FROM devices d
       WHERE p.id = $1
         AND (p.controller_device_id = $2 OR p.host_device_id = $2)
         AND p.status IN ('PENDING', 'ACTIVE')
         AND d.id = $2 AND d.owner_user_id = $3
       RETURNING p.*`,
      [pairingId, actorDeviceId, ownerUserId]
    );
    if (res.rows.length === 0) {
      throw new ProtocolError(ErrorCodes.NOT_FOUND, 404, "Active pairing not found");
    }
    await this.pool.query(
      `UPDATE sessions SET status = 'DISCONNECTED', ended_at = NOW(), disconnect_reason = 'UNBOUND'
       WHERE pairing_id = $1 AND status IN ('CONNECTING', 'CONNECTED', 'RECONNECTING')`,
      [pairingId]
    );
    await this.pool.query(
      `DELETE FROM signaling_messages WHERE pairing_id = $1`,
      [pairingId]
    );
    await this.audit({
      actor_user_id: ownerUserId,
      actor_device_id: actorDeviceId,
      target_id: pairingId,
      action: "UNBIND",
    });
    return mapPairing(res.rows[0] as Record<string, unknown>);
  }

  async createSession(ownerUserId: string, pairingId: string, actorDeviceId: string, mode: SessionMode) {
    const pairing = await this.getCurrentPairing(ownerUserId, actorDeviceId);
    if (!pairing || pairing.id !== pairingId || pairing.status !== "ACTIVE") {
      throw new ProtocolError(ErrorCodes.PAIRING_NOT_ACTIVE, 403, "Pairing must be ACTIVE");
    }
    const id = randomUUID();
    const rawToken = randomUUID() + randomUUID();
    const res = await this.pool.query(
      `INSERT INTO sessions (id, pairing_id, mode, status, session_token_hash, token_expires_at)
       VALUES ($1, $2, $3, 'CONNECTING', $4, NOW() + INTERVAL '15 minutes')
       RETURNING id, pairing_id, mode, status, transport_path, token_expires_at, started_at, ended_at, disconnect_reason`,
      [id, pairingId, mode, hashToken(rawToken)]
    );
    return { session: res.rows[0], session_token: rawToken };
  }

  async stopSession(ownerUserId: string, sessionId: string, actorDeviceId: string) {
    const res = await this.pool.query(
      `UPDATE sessions s
       SET status = 'DISCONNECTED',
           ended_at = NOW(),
           disconnect_reason = CASE WHEN p.host_device_id = $3 THEN 'HOST_ABORT' ELSE 'USER_STOP' END
       FROM pairings p
       JOIN devices d ON d.id = $3
       WHERE s.id = $1
         AND s.pairing_id = p.id
         AND (p.controller_device_id = $3 OR p.host_device_id = $3)
         AND d.owner_user_id = $2
       RETURNING s.id, s.pairing_id, s.mode, s.status, s.transport_path, s.token_expires_at, s.started_at, s.ended_at, s.disconnect_reason`,
      [sessionId, ownerUserId, actorDeviceId]
    );
    if (res.rows.length === 0) {
      throw new ProtocolError(ErrorCodes.NOT_FOUND, 404, "Session not found");
    }
    await this.audit({
      actor_user_id: ownerUserId,
      actor_device_id: actorDeviceId,
      target_id: sessionId,
      action: "SESSION_STOP",
    });
    return res.rows[0];
  }

  async enqueueSignal(params: {
    pairing_id: string;
    to_device_id: string;
    from_device_id: string;
    event_type: string;
    payload: Record<string, unknown>;
  }) {
    // Best-effort cleanup of expired rows so polling stays fast.
    await this.pool
      .query(`DELETE FROM signaling_messages WHERE expires_at <= NOW()`)
      .catch(() => {});
    const res = await this.pool.query(
      `INSERT INTO signaling_messages (pairing_id, to_device_id, from_device_id, event_type, payload)
       VALUES ($1, $2, $3, $4, $5::jsonb)
       RETURNING id, pairing_id, to_device_id, from_device_id, event_type, payload, created_at`,
      [
        params.pairing_id,
        params.to_device_id,
        params.from_device_id,
        params.event_type,
        JSON.stringify(params.payload ?? {}),
      ]
    );
    return res.rows[0];
  }

  async pollSignals(toDeviceId: string, afterId: number, pairingId?: string) {
    if (pairingId) {
      const res = await this.pool.query(
        `SELECT id, pairing_id, to_device_id, from_device_id, event_type, payload, created_at
         FROM signaling_messages
         WHERE to_device_id = $1 AND pairing_id = $2 AND id > $3 AND expires_at > NOW()
         ORDER BY id ASC
         LIMIT 200`,
        [toDeviceId, pairingId, afterId]
      );
      return res.rows;
    }
    const res = await this.pool.query(
      `SELECT id, pairing_id, to_device_id, from_device_id, event_type, payload, created_at
       FROM signaling_messages
       WHERE to_device_id = $1 AND id > $2 AND expires_at > NOW()
       ORDER BY id ASC
       LIMIT 200`,
      [toDeviceId, afterId]
    );
    return res.rows;
  }
}
