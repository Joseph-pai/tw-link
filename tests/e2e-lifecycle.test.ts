import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { ControlPlaneStore } from "../services/control-plane/src/db/repository.ts";
import { createControlPlaneServer } from "../services/control-plane/src/server.ts";

async function jsonRequest(
  baseUrl: string,
  method: string,
  path: string,
  token?: string,
  body?: Record<string, unknown>
) {
  const headers: Record<string, string> = {
    "content-type": "application/json",
  };
  if (token) {
    headers.authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json()) as Record<string, unknown>;
  return { status: res.status, data };
}

describe("Phase 6 E2E HTTP integration lifecycle", () => {
  const store = new ControlPlaneStore();
  const server: Server = createControlPlaneServer(store);
  let baseUrl = "";

  before(async () => {
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it("completes full register -> pair -> accept -> session -> offline -> manual unbind -> re-pair flow", async () => {
    // 1. Health check
    const health = await jsonRequest(baseUrl, "GET", "/health");
    assert.equal(health.status, 200);
    assert.equal(health.data.ok, true);

    // 2. Register user A and user B (tenant isolation)
    const userA = await jsonRequest(baseUrl, "POST", "/api/auth/register", undefined, {
      email: "e2e-owner@example.com",
      password: "VeryStrongPassword!1",
    });
    assert.equal(userA.status, 201);
    const tokenA = String(userA.data.access_token);

    const userB = await jsonRequest(baseUrl, "POST", "/api/auth/register", undefined, {
      email: "e2e-other@example.com",
      password: "VeryStrongPassword!2",
    });
    assert.equal(userB.status, 201);
    const tokenB = String(userB.data.access_token);

    // 3. Register SH macOS controller 1, SH Win controller 2, and TPE Win host
    const ctrl1Res = await jsonRequest(baseUrl, "POST", "/api/devices/register", tokenA, {
      device_name: "SH-MacBook-Pro",
      platform: "macos",
      role: "CONTROLLER",
      public_key: "pub-sh-1",
    });
    assert.equal(ctrl1Res.status, 201);
    const ctrl1Id = String((ctrl1Res.data.device as Record<string, unknown>).device_id);

    const ctrl2Res = await jsonRequest(baseUrl, "POST", "/api/devices/register", tokenA, {
      device_name: "SH-Win-Desktop",
      platform: "windows",
      role: "CONTROLLER",
      public_key: "pub-sh-2",
    });
    assert.equal(ctrl2Res.status, 201);
    const ctrl2Id = String((ctrl2Res.data.device as Record<string, unknown>).device_id);

    const hostRes = await jsonRequest(baseUrl, "POST", "/api/devices/register", tokenA, {
      device_name: "TPE-Win-Host",
      platform: "windows",
      role: "HOST",
      public_key: "pub-tpe-1",
    });
    assert.equal(hostRes.status, 201);
    const hostId = String((hostRes.data.device as Record<string, unknown>).device_id);

    // 4. Reject private key upload & cross-tenant access
    const badKey = await jsonRequest(baseUrl, "POST", "/api/devices/register", tokenA, {
      device_name: "Unsafe-Device",
      platform: "windows",
      role: "HOST",
      public_key: "pub-x",
      private_key: "NEVER_SEND_THIS",
    });
    assert.equal(badKey.status, 400);
    assert.equal(badKey.data.code, "PRIVATE_KEY_FORBIDDEN");

    const crossTenant = await jsonRequest(
      baseUrl,
      "PATCH",
      `/api/devices/${hostId}/role`,
      tokenB,
      { role: "CONTROLLER" }
    );
    assert.equal(crossTenant.status, 403);

    // 5. Controller 1 requests pairing; controller 2 gets 409 HOST_BUSY
    const p1 = await jsonRequest(baseUrl, "POST", "/api/pairings", tokenA, {
      controller_device_id: ctrl1Id,
      host_device_id: hostId,
    });
    assert.equal(p1.status, 201);
    assert.equal(p1.data.status, "PENDING");
    const pairingId = String(p1.data.id);

    const p2Conflict = await jsonRequest(baseUrl, "POST", "/api/pairings", tokenA, {
      controller_device_id: ctrl2Id,
      host_device_id: hostId,
    });
    assert.equal(p2Conflict.status, 409);
    assert.equal(p2Conflict.data.code, "HOST_BUSY");

    // 6. Host accepts pairing
    const accepted = await jsonRequest(
      baseUrl,
      "POST",
      `/api/pairings/${pairingId}/accept`,
      tokenA,
      { host_device_id: hostId }
    );
    assert.equal(accepted.status, 200);
    assert.equal(accepted.data.status, "ACTIVE");

    // 7. Start Gateway session
    const sess = await jsonRequest(baseUrl, "POST", "/api/sessions", tokenA, {
      pairing_id: pairingId,
      device_id: ctrl1Id,
      mode: "GATEWAY",
    });
    assert.equal(sess.status, 201);
    assert.ok(sess.data.session_token);

    // 8. Simulate host heartbeat timeout -> pairing stays ACTIVE
    const timeout = store.markDeviceHeartbeatTimeout(hostId);
    assert.equal(timeout.presence, "OFFLINE");
    assert.equal(timeout.pairingReleased, false);

    const currentAfterTimeout = await jsonRequest(
      baseUrl,
      "GET",
      `/api/pairings/current?device_id=${ctrl1Id}`,
      tokenA
    );
    assert.equal(currentAfterTimeout.status, 200);
    assert.equal(currentAfterTimeout.data.status, "ACTIVE");

    // 9. Controller manually unbinds while host is offline
    const unbound = await jsonRequest(
      baseUrl,
      "POST",
      `/api/pairings/${pairingId}/unbind`,
      tokenA,
      { device_id: ctrl1Id }
    );
    assert.equal(unbound.status, 200);
    assert.equal(unbound.data.status, "UNBOUND");

    // 10. Controller 2 can now pair with host
    const rePair = await jsonRequest(baseUrl, "POST", "/api/pairings", tokenA, {
      controller_device_id: ctrl2Id,
      host_device_id: hostId,
    });
    assert.equal(rePair.status, 201);
    assert.equal(rePair.data.status, "PENDING");

    // 11. Audit logs contain events without leaking secrets
    const audit = await jsonRequest(baseUrl, "GET", "/api/audit-logs", tokenA);
    assert.equal(audit.status, 200);
    const auditJson = JSON.stringify(audit.data);
    assert.equal(auditJson.includes("VeryStrongPassword"), false);
    assert.equal(auditJson.includes("NEVER_SEND_THIS"), false);
  });
});
