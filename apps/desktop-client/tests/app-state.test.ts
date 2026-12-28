import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applyHostAbortAll,
  applyManualUnbind,
  applyPeerPresenceChange,
  canSelectRole,
  createInitialDesktopState,
  isRoleSwitchLocked,
  summarizeHostControlStatus,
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

  it("defaults desktopSharingAllowed to true and summarizes active host control modes", () => {
    const initial = createInitialDesktopState();
    assert.equal(initial.desktopSharingAllowed, true);

    const now = new Date().toISOString();
    const standby = summarizeHostControlStatus([]);
    assert.equal(standby.desktopActive, false);
    assert.equal(standby.gatewayActive, false);

    const gatewayOnly = summarizeHostControlStatus([
      {
        id: "s-gw",
        pairing_id: "p-1",
        mode: "GATEWAY",
        status: "CONNECTED",
        transport_path: "P2P",
        token_expires_at: now,
        started_at: now,
        ended_at: null,
        disconnect_reason: null,
      },
    ]);
    assert.equal(gatewayOnly.gatewayActive, true);
    assert.equal(gatewayOnly.desktopActive, false);
    assert.ok(gatewayOnly.labelZh.includes("台灣網路出口"));

    const both = summarizeHostControlStatus([
      {
        id: "s-gw",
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
        id: "s-dt",
        pairing_id: "p-1",
        mode: "DESKTOP",
        status: "CONNECTING",
        transport_path: "RELAY",
        token_expires_at: now,
        started_at: now,
        ended_at: null,
        disconnect_reason: null,
      },
    ]);
    assert.equal(both.desktopActive, true);
    assert.equal(both.gatewayActive, true);
    assert.ok(both.labelZh.includes("同時"));
  });
});
