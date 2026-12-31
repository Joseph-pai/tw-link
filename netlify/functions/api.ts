import { ErrorCodes, ProtocolError } from "../../packages/protocol/src/index.ts";
import { PostgresControlPlaneRepository } from "../../services/control-plane/src/db/pg-repository.ts";
import { ControlPlaneStore } from "../../services/control-plane/src/db/repository.ts";
import { buildIceServers } from "../../services/control-plane/src/security/ice-servers.ts";
import { PollingSignalingQueue } from "../../services/control-plane/src/ws/polling-queue.ts";
import type { SessionMode } from "../../packages/protocol/src/index.ts";

/**
 * Netlify Functions v2 entrypoint:
 * - Uses real Neon PostgreSQL (`DATABASE_URL`) when configured so data persists
 *   across serverless cold starts.
 * - Falls back to in-memory store for local dry-runs without DATABASE_URL.
 */
const memStore = new ControlPlaneStore();
const memQueue = new PollingSignalingQueue();
let pgRepo: PostgresControlPlaneRepository | null = null;

function getPgRepo(): PostgresControlPlaneRepository | null {
  if (!process.env.DATABASE_URL) return null;
  if (!pgRepo) {
    pgRepo = new PostgresControlPlaneRepository();
  }
  return pgRepo;
}

const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "content-type, authorization",
  "access-control-allow-methods": "GET, POST, PATCH, OPTIONS",
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      ...CORS_HEADERS,
    },
  });
}

function getBearer(req: Request): string | undefined {
  const header = req.headers.get("authorization");
  if (!header || !header.startsWith("Bearer ")) return undefined;
  return header.slice("Bearer ".length).trim();
}

async function readJson(req: Request): Promise<Record<string, unknown>> {
  const text = (await req.text()).trim();
  if (!text) return {};
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new ProtocolError(ErrorCodes.BAD_REQUEST, 400, "Invalid JSON body");
  }
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  try {
    const url = new URL(req.url);
    const path = url.pathname;
    const method = req.method;
    const pg = getPgRepo();

    if (method === "GET" && (path === "/health" || path === "/.netlify/functions/api/health")) {
      return json(200, {
        ok: true,
        mode: "netlify-polling",
        postgresConfigured: Boolean(pg),
        iceMode: "public-stun-first",
      });
    }

    if (method === "POST" && path === "/api/auth/register") {
      const body = await readJson(req);
      const email = String(body.email ?? "");
      const password = String(body.password ?? "");
      return json(
        201,
        pg ? await pg.registerUser(email, password) : memStore.registerUser(email, password)
      );
    }

    if (method === "POST" && path === "/api/auth/login") {
      const body = await readJson(req);
      const email = String(body.email ?? "");
      const password = String(body.password ?? "");
      return json(
        200,
        pg ? await pg.loginUser(email, password) : memStore.loginUser(email, password)
      );
    }

    const user = pg
      ? pg.authenticateUser(getBearer(req))
      : memStore.authenticateUser(getBearer(req));

    if (method === "POST" && path === "/api/devices/register") {
      const body = await readJson(req);
      return json(
        201,
        pg ? await pg.registerDevice(user.id, body) : memStore.registerDevice(user.id, body)
      );
    }

    if (method === "GET" && path === "/api/devices") {
      return json(
        200,
        pg ? await pg.listUserDevices(user.id) : memStore.listUserDevices(user.id)
      );
    }

    const hbMatch = path.match(/^\/api\/devices\/([^/]+)\/heartbeat$/);
    if (method === "POST" && hbMatch?.[1]) {
      return json(
        200,
        pg ? await pg.heartbeat(user.id, hbMatch[1]) : memStore.heartbeat(user.id, hbMatch[1])
      );
    }

    const offlineMatch = path.match(/^\/api\/devices\/([^/]+)\/offline$/);
    if (method === "POST" && offlineMatch?.[1]) {
      return json(
        200,
        pg
          ? await pg.markDeviceOffline(user.id, offlineMatch[1])
          : { presence: "OFFLINE" }
      );
    }

    const revokeMatch = path.match(/^\/api\/devices\/([^/]+)\/revoke$/);
    if (method === "POST" && revokeMatch?.[1]) {
      return json(
        200,
        pg
          ? await pg.revokeDevice(user.id, revokeMatch[1])
          : memStore.revokeDevice(user.id, revokeMatch[1])
      );
    }

    if (method === "GET" && path === "/api/hosts/available") {
      const ctrlId = url.searchParams.get("controller_device_id") ?? "";
      return json(
        200,
        pg
          ? await pg.listAvailableHosts(user.id)
          : memStore.listAvailableHosts(user.id, ctrlId)
      );
    }

    if (method === "POST" && path === "/api/pairings") {
      const body = await readJson(req);
      const ctrlId = String(body.controller_device_id ?? "");
      const hostId = String(body.host_device_id ?? "");
      return json(
        201,
        pg
          ? await pg.requestPairing(user.id, ctrlId, hostId)
          : memStore.requestPairing(user.id, ctrlId, hostId)
      );
    }

    if (method === "GET" && path === "/api/pairings/current") {
      const deviceId = url.searchParams.get("device_id") ?? "";
      return json(
        200,
        pg
          ? await pg.getCurrentPairing(user.id, deviceId)
          : memStore.getCurrentPairing(user.id, deviceId)
      );
    }

    const acceptMatch = path.match(/^\/api\/pairings\/([^/]+)\/accept$/);
    if (method === "POST" && acceptMatch?.[1]) {
      const body = await readJson(req);
      const hostId = String(body.host_device_id ?? "");
      return json(
        200,
        pg
          ? await pg.acceptPairing(user.id, acceptMatch[1], hostId)
          : memStore.acceptPairing(user.id, acceptMatch[1], hostId)
      );
    }

    const rejectMatch = path.match(/^\/api\/pairings\/([^/]+)\/reject$/);
    if (method === "POST" && rejectMatch?.[1]) {
      const body = await readJson(req);
      const hostId = String(body.host_device_id ?? "");
      return json(
        200,
        pg
          ? await pg.rejectPairing(user.id, rejectMatch[1], hostId)
          : memStore.rejectPairing(user.id, rejectMatch[1], hostId)
      );
    }

    const unbindMatch = path.match(/^\/api\/pairings\/([^/]+)\/unbind$/);
    if (method === "POST" && unbindMatch?.[1]) {
      const body = await readJson(req);
      const devId = String(body.device_id ?? "");
      return json(
        200,
        pg
          ? await pg.unbindPairing(user.id, unbindMatch[1], devId)
          : memStore.unbindPairing(user.id, unbindMatch[1], devId)
      );
    }

    if (method === "GET" && path === "/api/ice-servers") {
      const pairingId = url.searchParams.get("pairing_id") ?? "default";
      const deviceId = url.searchParams.get("device_id") ?? "default";
      const turnUrls = process.env.TURN_URLS
        ? process.env.TURN_URLS.split(",").map((s) => s.trim()).filter(Boolean)
        : [];
      return json(200, {
        ice_servers: buildIceServers({
          pairingId,
          deviceId,
          turnUrls,
          turnSharedSecret: process.env.TURN_SHARED_SECRET,
          turnUsername: process.env.TURN_USERNAME,
          turnCredential: process.env.TURN_CREDENTIAL,
        }),
      });
    }

    if (method === "POST" && path === "/api/sessions") {
      const body = await readJson(req);
      const pairingId = String(body.pairing_id ?? "");
      const deviceId = String(body.device_id ?? "");
      const mode = String(body.mode ?? "") as SessionMode;
      const created = pg
        ? await pg.createSession(user.id, pairingId, deviceId, mode)
        : memStore.createSession(user.id, pairingId, deviceId, mode);
      const turnUrls = process.env.TURN_URLS
        ? process.env.TURN_URLS.split(",").map((s) => s.trim()).filter(Boolean)
        : [];
      return json(201, {
        ...created,
        ice_servers: buildIceServers({
          pairingId,
          deviceId,
          turnUrls,
          turnSharedSecret: process.env.TURN_SHARED_SECRET,
          turnUsername: process.env.TURN_USERNAME,
          turnCredential: process.env.TURN_CREDENTIAL,
        }),
      });
    }

    const stopSessionMatch = path.match(/^\/api\/sessions\/([^/]+)\/stop$/);
    if (method === "POST" && stopSessionMatch?.[1]) {
      const body = await readJson(req);
      const devId = String(body.device_id ?? "");
      return json(
        200,
        pg
          ? await pg.stopSession(user.id, stopSessionMatch[1], devId)
          : memStore.stopSession(user.id, stopSessionMatch[1], devId)
      );
    }

    if (method === "POST" && path === "/api/signaling/send") {
      const body = await readJson(req);
      const msg = {
        pairing_id: String(body.pairing_id ?? ""),
        to_device_id: String(body.to_device_id ?? ""),
        from_device_id: String(body.from_device_id ?? ""),
        event_type: String(body.event_type ?? ""),
        payload: (body.payload as Record<string, unknown>) ?? {},
      };
      return json(201, pg ? await pg.enqueueSignal(msg) : memQueue.enqueue(msg));
    }

    if (method === "GET" && path === "/api/signaling/poll") {
      const deviceId = url.searchParams.get("device_id") ?? "";
      const pairingId = url.searchParams.get("pairing_id") ?? "";
      const afterId = Number(url.searchParams.get("after_id") ?? 0);
      const safeAfter = Number.isFinite(afterId) ? afterId : 0;
      const rawMessages = pg
        ? await pg.pollSignals(deviceId, safeAfter, pairingId || undefined)
        : memQueue.poll(deviceId, safeAfter);
      const messages =
        !pg && pairingId
          ? rawMessages.filter(
              (m) => (m as { pairing_id?: string }).pairing_id === pairingId
            )
          : rawMessages;
      const nextAfterId =
        rawMessages.length > 0
          ? Number((rawMessages[rawMessages.length - 1] as { id: number }).id)
          : safeAfter;
      return json(200, {
        messages,
        next_after_id: nextAfterId,
        poll_interval_ms: 2000,
      });
    }

    return json(404, { code: ErrorCodes.NOT_FOUND, message: "Route not found" });
  } catch (err) {
    if (err instanceof ProtocolError) {
      return json(err.status, { code: err.code, message: err.message });
    }
    return json(500, {
      code: "INTERNAL_ERROR",
      message: err instanceof Error ? err.message : "Internal server error",
    });
  }
}
