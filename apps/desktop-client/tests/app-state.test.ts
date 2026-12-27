import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applyHostAbortAll,
  applyManualUnbind,
  applyPeerPresenceChange,
  canSelectRole,
  createInitialDesktopState,
  isRoleSwitchLocked,
} from "../src/state/app-state.ts";
import type { DesktopAppState } from "../src/state/app-state.ts";

function createPairedState(): DesktopAppState {
  const now = new Date().toISOString();
  return {
    ...createInitialDesktopState(),
    initialized: true,
    localDevice: {
      deviceId: "ctrl-1",
      deviceName: "SH-MacBook-01",
      platform: "macos",
      role: "CONTROLLER",
      publicKey: "pub-ctrl-1",
      presence: "ONLINE",
    },
    peerDevice: {
      device_id: "host-1",
      device_name: "TPE-Win-01",
      platform: "windows",
      app_version: "0.1.0",
      role: "HOST",
      presence: "ONLINE",
      last_seen_at: now,
      revoked_at: null,
    },
    currentPairing: {
      id: "pair-1",
      controller_device_id: "ctrl-1",
      host_device_id: "host-1",
      status: "ACTIVE",
      created_by: "ctrl-1",
      created_at: now,
      activated_at: now,
      unbound_at: null,
      end_reason: null,
    },
    connectionState: "CONNECTED",
    beingControlled: true,
    desktopEnabled: true,
    activeMode: "DESKTOP",
  };
}

describe("Phase 2 desktop app state", () => {
  it("prevents macOS from selecting HOST role", () => {
    const initial = createInitialDesktopState();
    assert.equal(canSelectRole("macos", "CONTROLLER", initial), true);
    assert.equal(canSelectRole("macos", "HOST", initial), false);
    assert.equal(canSelectRole("windows", "HOST", initial), true);
  });

  it("locks role switching while pairing is PENDING or ACTIVE", () => {
    const paired = createPairedState();
    assert.equal(isRoleSwitchLocked(paired), true);
    assert.equal(canSelectRole("windows", "UNASSIGNED", paired), false);
  });

  it("keeps pairing and transitions to RECONNECTING when peer drops offline", () => {
    const paired = createPairedState();
    const offlineState = applyPeerPresenceChange(paired, "OFFLINE");
    assert.equal(offlineState.currentPairing?.status, "ACTIVE");
    assert.equal(offlineState.peerDevice?.presence, "OFFLINE");
    assert.equal(offlineState.connectionState, "RECONNECTING");

    const backOnline = applyPeerPresenceChange(offlineState, "ONLINE");
    assert.equal(backOnline.peerDevice?.presence, "ONLINE");
    assert.equal(backOnline.connectionState, "CONNECTED");
  });

  it("host abort stops control immediately without releasing pairing", () => {
    const paired = createPairedState();
    const aborted = applyHostAbortAll(paired);
    assert.equal(aborted.beingControlled, false);
    assert.equal(aborted.desktopEnabled, false);
    assert.equal(aborted.connectionState, "DISCONNECTED");
    assert.equal(aborted.currentPairing?.status, "ACTIVE");
  });

  it("manual unbind clears pairing even while peer is offline", () => {
    const offline = applyPeerPresenceChange(createPairedState(), "OFFLINE");
    const unbound = applyManualUnbind(offline);
    assert.equal(unbound.currentPairing, null);
    assert.equal(unbound.peerDevice, null);
    assert.equal(unbound.connectionState, "IDLE");
    assert.equal(isRoleSwitchLocked(unbound), false);
  });
});
