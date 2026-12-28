import { ErrorCodes, ProtocolError } from "../../packages/protocol/src/index.ts";
import { ControlPlaneStore } from "../../services/control-plane/src/db/repository.ts";
import { buildIceServers } from "../../services/control-plane/src/security/ice-servers.ts";
import { PollingSignalingQueue } from "../../services/control-plane/src/ws/polling-queue.ts";
import type {
  DeviceRole,
  SessionMode,
} from "../../packages/protocol/src/index.ts";

/**
 * Netlify Functions v2 entrypoint for HTTP REST + Polling Signaling mode.
 *
 * NOTE: In production Netlify deployment, set DATABASE_URL to your free
 * PostgreSQL instance (e.g. Neon / Supabase) and run migrations
 * `001_init.sql` and `002_signaling_queue.sql`.
 */
const store = new ControlPlaneStore();
const signalingQueue = new PollingSignalingQueue();

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "content-type, authorization",
      "access-control-allow-methods": "GET, POST, PATCH, OPTIONS",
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
    return json(204, {});
  }

  try {
    const url = new URL(req.url);
    const path = url.pathname;
    const method = req.method;

    if (method === "GET" && (path === "/health" || path === "/.netlify/functions/api/health")) {
      return json(200, {
        ok: true,
        mode: "netlify-polling",
        postgresConfigured: Boolean(process.env.DATABASE_URL),
        iceMode: "public-stun-first",
      });
    }

    if (method === "POST" && path === "/api/auth/register") {
      const body = await readJson(req);
      return json(
        201,
        store.registerUser(String(body.email ?? ""), String(body.password ?? ""))
      );
    }

    if (method === "POST" && path === "/api/auth/login") {
      const body = await readJson(req);
      return json(
        200,
        store.loginUser(String(body.email ?? ""), String(body.password ?? ""))
      );
    }

    const user = store.authenticateUser(getBearer(req));

    if (method === "POST" && path === "/api/devices/register") {
      const body = await readJson(req);
      return json(201, store.registerDevice(user.id, body));
    }

    if (method === "GET" && path === "/api/devices") {
      return json(200, store.listUserDevices(user.id));
    }

    const roleMatch = path.match(/^\/api\/devices\/([^/]+)\/role$/);
    if (method === "PATCH" && roleMatch?.[1]) {
      const body = await readJson(req);
      return json(
        200,
        store.setDeviceRole(
          user.id,
          roleMatch[1],
          String(body.role ?? "") as DeviceRole
        )
      );
    }

    const hbMatch = path.match(/^\/api\/devices\/([^/]+)\/heartbeat$/);
    if (method === "POST" && hbMatch?.[1]) {
      return json(200, store.heartbeat(user.id, hbMatch[1]));
    }

    if (method === "GET" && path === "/api/hosts/available") {
      const ctrlId = url.searchParams.get("controller_device_id") ?? "";
      return json(200, store.listAvailableHosts(user.id, ctrlId));
    }

    if (method === "POST" && path === "/api/pairings") {
      const body = await readJson(req);
      return json(
        201,
        store.requestPairing(
          user.id,
          String(body.controller_device_id ?? ""),
          String(body.host_device_id ?? "")
        )
      );
    }

    if (method === "GET" && path === "/api/pairings/current") {
      const deviceId = url.searchParams.get("device_id") ?? "";
      return json(200, store.getCurrentPairing(user.id, deviceId));
    }

    const acceptMatch = path.match(/^\/api\/pairings\/([^/]+)\/accept$/);
    if (method === "POST" && acceptMatch?.[1]) {
      const body = await readJson(req);
      return json(
        200,
        store.acceptPairing(user.id, acceptMatch[1], String(body.host_device_id ?? ""))
      );
    }

    const rejectMatch = path.match(/^\/api\/pairings\/([^/]+)\/reject$/);
    if (method === "POST" && rejectMatch?.[1]) {
      const body = await readJson(req);
      return json(
        200,
        store.rejectPairing(user.id, rejectMatch[1], String(body.host_device_id ?? ""))
      );
    }

    const unbindMatch = path.match(/^\/api\/pairings\/([^/]+)\/unbind$/);
    if (method === "POST" && unbindMatch?.[1]) {
      const body = await readJson(req);
      return json(
        200,
        store.unbindPairing(user.id, unbindMatch[1], String(body.device_id ?? ""))
      );
    }

    if (method === "POST" && path === "/api/sessions") {
      const body = await readJson(req);
      const pairingId = String(body.pairing_id ?? "");
      const deviceId = String(body.device_id ?? "");
      const created = store.createSession(
        user.id,
        pairingId,
        deviceId,
        String(body.mode ?? "") as SessionMode
      );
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
        }),
      });
    }

    if (method === "POST" && path === "/api/signaling/send") {
      const body = await readJson(req);
      const msg = signalingQueue.enqueue({
        pairing_id: String(body.pairing_id ?? ""),
        to_device_id: String(body.to_device_id ?? ""),
        from_device_id: String(body.from_device_id ?? ""),
        event_type: String(body.event_type ?? ""),
        payload: (body.payload as Record<string, unknown>) ?? {},
      });
      return json(201, msg);
    }

    if (method === "GET" && path === "/api/signaling/poll") {
      const deviceId = url.searchParams.get("device_id") ?? "";
      const afterId = Number(url.searchParams.get("after_id") ?? 0);
      const messages = signalingQueue.poll(deviceId, Number.isFinite(afterId) ? afterId : 0);
      const nextAfterId =
        messages.length > 0 ? messages[messages.length - 1]!.id : afterId;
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
    return json(500, { code: "INTERNAL_ERROR", message: "Internal server error" });
  }
}
