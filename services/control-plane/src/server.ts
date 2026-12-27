import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import {
  ErrorCodes,
  ProtocolError,
} from "../../../packages/protocol/src/index.ts";
import type {
  DeviceRole,
  SessionMode,
} from "../../../packages/protocol/src/index.ts";
import { ControlPlaneStore } from "./db/repository.ts";

function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown
): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

function getBearerToken(req: IncomingMessage): string | undefined {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) return undefined;
  return header.slice("Bearer ".length).trim();
}

async function readJsonBody(
  req: IncomingMessage
): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    throw new ProtocolError(ErrorCodes.BAD_REQUEST, 400, "Invalid JSON body");
  }
}

export function createControlPlaneServer(
  store = new ControlPlaneStore()
): Server {
  return createServer(async (req, res) => {
    try {
      const method = req.method ?? "GET";
      const url = new URL(req.url ?? "/", "http://localhost");
      const path = url.pathname;
      const ip = req.socket.remoteAddress ?? null;

      if (method === "GET" && path === "/health") {
        sendJson(res, 200, { ok: true, service: "taiwanlink-control-plane" });
        return;
      }

      if (method === "POST" && path === "/api/auth/register") {
        const body = await readJsonBody(req);
        const result = store.registerUser(
          String(body.email ?? ""),
          String(body.password ?? ""),
          ip
        );
        sendJson(res, 201, result);
        return;
      }

      if (method === "POST" && path === "/api/auth/login") {
        const body = await readJsonBody(req);
        const result = store.loginUser(
          String(body.email ?? ""),
          String(body.password ?? ""),
          ip
        );
        sendJson(res, 200, result);
        return;
      }

      // All endpoints below require a valid authenticated user.
      const user = store.authenticateUser(getBearerToken(req));

      if (method === "POST" && path === "/api/devices/register") {
        const body = await readJsonBody(req);
        const result = store.registerDevice(user.id, body, ip);
        sendJson(res, 201, result);
        return;
      }

      if (method === "GET" && path === "/api/devices") {
        sendJson(res, 200, store.listUserDevices(user.id));
        return;
      }

      const roleMatch = path.match(/^\/api\/devices\/([^/]+)\/role$/);
      if (method === "PATCH" && roleMatch?.[1]) {
        const body = await readJsonBody(req);
        const updated = store.setDeviceRole(
          user.id,
          roleMatch[1],
          String(body.role ?? "") as DeviceRole
        );
        sendJson(res, 200, updated);
        return;
      }

      const heartbeatMatch = path.match(/^\/api\/devices\/([^/]+)\/heartbeat$/);
      if (method === "POST" && heartbeatMatch?.[1]) {
        sendJson(res, 200, store.heartbeat(user.id, heartbeatMatch[1]));
        return;
      }

      const revokeMatch = path.match(/^\/api\/devices\/([^/]+)\/revoke$/);
      if (method === "POST" && revokeMatch?.[1]) {
        sendJson(res, 200, store.revokeDevice(user.id, revokeMatch[1]));
        return;
      }

      if (method === "GET" && path === "/api/hosts/available") {
        const controllerDeviceId = url.searchParams.get("controller_device_id") ?? "";
        sendJson(res, 200, store.listAvailableHosts(user.id, controllerDeviceId));
        return;
      }

      if (method === "POST" && path === "/api/pairings") {
        const body = await readJsonBody(req);
        const pairing = store.requestPairing(
          user.id,
          String(body.controller_device_id ?? ""),
          String(body.host_device_id ?? "")
        );
        sendJson(res, 201, pairing);
        return;
      }

      if (method === "GET" && path === "/api/pairings/current") {
        const deviceId = url.searchParams.get("device_id") ?? "";
        sendJson(res, 200, store.getCurrentPairing(user.id, deviceId));
        return;
      }

      const acceptMatch = path.match(/^\/api\/pairings\/([^/]+)\/accept$/);
      if (method === "POST" && acceptMatch?.[1]) {
        const body = await readJsonBody(req);
        const pairing = store.acceptPairing(
          user.id,
          acceptMatch[1],
          String(body.host_device_id ?? "")
        );
        sendJson(res, 200, pairing);
        return;
      }

      const rejectMatch = path.match(/^\/api\/pairings\/([^/]+)\/reject$/);
      if (method === "POST" && rejectMatch?.[1]) {
        const body = await readJsonBody(req);
        const pairing = store.rejectPairing(
          user.id,
          rejectMatch[1],
          String(body.host_device_id ?? "")
        );
        sendJson(res, 200, pairing);
        return;
      }

      const unbindMatch = path.match(/^\/api\/pairings\/([^/]+)\/unbind$/);
      if (method === "POST" && unbindMatch?.[1]) {
        const body = await readJsonBody(req);
        const pairing = store.unbindPairing(
          user.id,
          unbindMatch[1],
          String(body.device_id ?? "")
        );
        sendJson(res, 200, pairing);
        return;
      }

      if (method === "POST" && path === "/api/sessions") {
        const body = await readJsonBody(req);
        const result = store.createSession(
          user.id,
          String(body.pairing_id ?? ""),
          String(body.device_id ?? ""),
          String(body.mode ?? "") as SessionMode
        );
        sendJson(res, 201, result);
        return;
      }

      const stopMatch = path.match(/^\/api\/sessions\/([^/]+)\/stop$/);
      if (method === "POST" && stopMatch?.[1]) {
        const body = await readJsonBody(req);
        const stopped = store.stopSession(
          user.id,
          stopMatch[1],
          String(body.device_id ?? "")
        );
        sendJson(res, 200, stopped);
        return;
      }

      if (method === "GET" && path === "/api/audit-logs") {
        sendJson(res, 200, store.listAuditLogsForUser(user.id));
        return;
      }

      sendJson(res, 404, { code: ErrorCodes.NOT_FOUND, message: "Route not found" });
    } catch (err) {
      if (err instanceof ProtocolError) {
        sendJson(res, err.status, { code: err.code, message: err.message });
        return;
      }
      sendJson(res, 500, {
        code: "INTERNAL_ERROR",
        message: "Internal server error",
      });
    }
  });
}
