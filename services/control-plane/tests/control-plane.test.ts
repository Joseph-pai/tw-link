import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ErrorCodes,
  ProtocolError,
} from "../../../packages/protocol/src/index.ts";
import { ControlPlaneStore } from "../src/db/repository.ts";
import { sanitizeAuditMetadata } from "../src/security/crypto.ts";

function setupUserWithDevices(store: ControlPlaneStore, email: string) {
  const user = store.registerUser(email, "StrongPass!123");
  const ctrl1 = store.registerDevice(user.user_id, {
    device_name: "SH-MacBook-01",
    platform: "macos",
    role: "CONTROLLER",
    public_key: "pub-ctrl-1",
  });
  const ctrl2 = store.registerDevice(user.user_id, {
    device_name: "SH-Win-02",
    platform: "windows",
    role: "CONTROLLER",
    public_key: "pub-ctrl-2",
  });
  const host1 = store.registerDevice(user.user_id, {
    device_name: "TPE-Win-01",
    platform: "windows",
    role: "HOST",
    public_key: "pub-host-1",
  });
  const host2 = store.registerDevice(user.user_id, {
    device_name: "TPE-Win-02",
    platform: "windows",
    role: "HOST",
    public_key: "pub-host-2",
  });
  return { user, ctrl1, ctrl2, host1, host2 };
}

describe("ControlPlaneStore 1:1 pairing, security & disconnect semantics", () => {
  it("rejects uploading private keys during device registration", () => {
    const store = new ControlPlaneStore();
    const user = store.registerUser("a@example.com", "StrongPass!123");
    assert.throws(
      () =>
        store.registerDevice(user.user_id, {
          device_name: "bad-device",
          platform: "windows",
          role: "HOST",
          public_key: "pub",
          private_key: "SHOULD_NEVER_BE_UPLOADED",
        }),
      (err: unknown) =>
        err instanceof ProtocolError &&
        err.code === ErrorCodes.PRIVATE_KEY_FORBIDDEN
    );
  });

  it("enforces tenant isolation between different users", () => {
    const store = new ControlPlaneStore();
    const u1 = setupUserWithDevices(store, "u1@example.com");
    const u2 = store.registerUser("u2@example.com", "StrongPass!123");

    assert.throws(
      () => store.setDeviceRole(u2.user_id, u1.host1.device.device_id, "CONTROLLER"),
      (err: unknown) =>
        err instanceof ProtocolError && err.code === ErrorCodes.FORBIDDEN
    );
    assert.equal(store.listUserDevices(u2.user_id).length, 0);
  });

  it("enforces strict 1:1 pairing race condition (only 1 controller wins)", async () => {
    const store = new ControlPlaneStore();
    const { user, ctrl1, ctrl2, host1 } = setupUserWithDevices(
      store,
      "race@example.com"
    );

    const results = await Promise.allSettled([
      Promise.resolve().then(() =>
        store.requestPairing(
          user.user_id,
          ctrl1.device.device_id,
          host1.device.device_id
        )
      ),
      Promise.resolve().then(() =>
        store.requestPairing(
          user.user_id,
          ctrl2.device.device_id,
          host1.device.device_id
        )
      ),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    const reason = (rejected[0] as PromiseRejectedResult).reason;
    assert.ok(reason instanceof ProtocolError);
    assert.equal(reason.code, ErrorCodes.HOST_BUSY);
  });

  it("blocks role changes while paired and prevents controller from pairing a second host", () => {
    const store = new ControlPlaneStore();
    const { user, ctrl1, host1, host2 } = setupUserWithDevices(
      store,
      "lock@example.com"
    );

    const pairing = store.requestPairing(
      user.user_id,
      ctrl1.device.device_id,
      host1.device.device_id
    );
    assert.equal(pairing.status, "PENDING");

    assert.throws(
      () =>
        store.setDeviceRole(
          user.user_id,
          ctrl1.device.device_id,
          "UNASSIGNED"
        ),
      (err: unknown) =>
        err instanceof ProtocolError &&
        err.code === ErrorCodes.ROLE_LOCKED_WHILE_PAIRED
    );

    assert.throws(
      () =>
        store.requestPairing(
          user.user_id,
          ctrl1.device.device_id,
          host2.device.device_id
        ),
      (err: unknown) =>
        err instanceof ProtocolError &&
        err.code === ErrorCodes.ALREADY_PAIRED_CONTROLLER
    );
  });

  it("keeps pairing ACTIVE on heartbeat timeout and allows manual unbind while offline", () => {
    const store = new ControlPlaneStore();
    const { user, ctrl1, ctrl2, host1 } = setupUserWithDevices(
      store,
      "offline@example.com"
    );

    const pending = store.requestPairing(
      user.user_id,
      ctrl1.device.device_id,
      host1.device.device_id
    );
    const active = store.acceptPairing(
      user.user_id,
      pending.id,
      host1.device.device_id
    );
    assert.equal(active.status, "ACTIVE");

    const { session } = store.createSession(
      user.user_id,
      active.id,
      ctrl1.device.device_id,
      "GATEWAY"
    );
    assert.equal(session.status, "CONNECTING");

    // Host loses network beyond heartbeat TTL.
    const timeout = store.markDeviceHeartbeatTimeout(host1.device.device_id);
    assert.equal(timeout.presence, "OFFLINE");
    assert.equal(timeout.pairingReleased, false);
    assert.deepEqual(timeout.reconnectingSessionIds, [session.id]);

    // Pairing MUST remain ACTIVE and block ctrl2 from stealing host1.
    const current = store.getCurrentPairing(user.user_id, ctrl1.device.device_id);
    assert.equal(current?.status, "ACTIVE");
    assert.throws(
      () =>
        store.requestPairing(
          user.user_id,
          ctrl2.device.device_id,
          host1.device.device_id
        ),
      (err: unknown) =>
        err instanceof ProtocolError && err.code === ErrorCodes.HOST_BUSY
    );

    // Controller manually unbinds even though host is OFFLINE.
    const unbound = store.unbindPairing(
      user.user_id,
      active.id,
      ctrl1.device.device_id
    );
    assert.equal(unbound.status, "UNBOUND");

    // Now ctrl2 can pair with host1.
    const nextPairing = store.requestPairing(
      user.user_id,
      ctrl2.device.device_id,
      host1.device.device_id
    );
    assert.equal(nextPairing.status, "PENDING");
  });

  it("revokes device and terminates active pairing and sessions", () => {
    const store = new ControlPlaneStore();
    const { user, ctrl1, host1 } = setupUserWithDevices(
      store,
      "revoke@example.com"
    );
    const pending = store.requestPairing(
      user.user_id,
      ctrl1.device.device_id,
      host1.device.device_id
    );
    const active = store.acceptPairing(
      user.user_id,
      pending.id,
      host1.device.device_id
    );
    store.createSession(
      user.user_id,
      active.id,
      ctrl1.device.device_id,
      "DESKTOP"
    );

    store.revokeDevice(user.user_id, host1.device.device_id);

    assert.throws(
      () => store.heartbeat(user.user_id, host1.device.device_id),
      (err: unknown) =>
        err instanceof ProtocolError && err.code === ErrorCodes.DEVICE_REVOKED
    );
    assert.equal(
      store.getCurrentPairing(user.user_id, ctrl1.device.device_id),
      null
    );
  });

  it("scrubs secrets from audit metadata", () => {
    const cleaned = sanitizeAuditMetadata({
      device_name: "SH-01",
      private_key: "secret1",
      session_token: "secret2",
      password: "secret3",
      role: "CONTROLLER",
    });
    assert.deepEqual(cleaned, { device_name: "SH-01", role: "CONTROLLER" });
  });
});
