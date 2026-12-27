import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  canTransitionPairing,
  canTransitionSession,
  computeHeartbeatTimeout,
  isPairingLockedStatus,
  isRoleAllowedOnPlatform,
} from "../src/index.ts";
import type { Session } from "../src/index.ts";

describe("protocol state machine invariants", () => {
  it("restricts HOST role to Windows only", () => {
    assert.equal(isRoleAllowedOnPlatform("windows", "HOST"), true);
    assert.equal(isRoleAllowedOnPlatform("macos", "HOST"), false);
    assert.equal(isRoleAllowedOnPlatform("macos", "CONTROLLER"), true);
    assert.equal(isRoleAllowedOnPlatform("windows", "CONTROLLER"), true);
  });

  it("treats PENDING and ACTIVE pairings as locked", () => {
    assert.equal(isPairingLockedStatus("PENDING"), true);
    assert.equal(isPairingLockedStatus("ACTIVE"), true);
    assert.equal(isPairingLockedStatus("UNBOUND"), false);
    assert.equal(isPairingLockedStatus("REVOKED"), false);
    assert.equal(isPairingLockedStatus("REJECTED"), false);
  });

  it("enforces valid pairing transitions", () => {
    assert.equal(canTransitionPairing("PENDING", "ACTIVE"), true);
    assert.equal(canTransitionPairing("PENDING", "REJECTED"), true);
    assert.equal(canTransitionPairing("ACTIVE", "UNBOUND"), true);
    assert.equal(canTransitionPairing("ACTIVE", "REVOKED"), true);
    assert.equal(canTransitionPairing("UNBOUND", "ACTIVE"), false);
    assert.equal(canTransitionPairing("REJECTED", "ACTIVE"), false);
  });

  it("enforces valid session transitions", () => {
    assert.equal(canTransitionSession("CONNECTING", "CONNECTED"), true);
    assert.equal(canTransitionSession("CONNECTED", "RECONNECTING"), true);
    assert.equal(canTransitionSession("RECONNECTING", "CONNECTED"), true);
    assert.equal(canTransitionSession("DISCONNECTED", "CONNECTED"), false);
  });

  it("never releases pairing on heartbeat timeout", () => {
    const now = new Date().toISOString();
    const sessions: Session[] = [
      {
        id: "s-1",
        pairing_id: "p-1",
        mode: "GATEWAY",
        status: "CONNECTED",
        transport_path: "P2P",
        token_expires_at: now,
        started_at: now,
        ended_at: null,
        disconnect_reason: null,
      },
      {
        id: "s-2",
        pairing_id: "p-1",
        mode: "DESKTOP",
        status: "DISCONNECTED",
        transport_path: "RELAY",
        token_expires_at: now,
        started_at: now,
        ended_at: now,
        disconnect_reason: "USER_STOP",
      },
    ];

    const result = computeHeartbeatTimeout(sessions);
    assert.equal(result.presence, "OFFLINE");
    assert.equal(result.pairingReleased, false);
    assert.deepEqual(result.reconnectingSessionIds, ["s-1"]);
  });
});
