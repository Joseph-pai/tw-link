import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_STUN_ICE_SERVERS,
  isFreshSignalMessage,
  isWebRtcSignalEvent,
} from "../src/services/webrtc-session.ts";

describe("WebRTC polling bridge helpers", () => {
  it("recognizes valid SDP and ICE signaling event types", () => {
    assert.equal(isWebRtcSignalEvent("SIGNAL_OFFER"), true);
    assert.equal(isWebRtcSignalEvent("SIGNAL_ANSWER"), true);
    assert.equal(isWebRtcSignalEvent("SIGNAL_ICE"), true);
    assert.equal(isWebRtcSignalEvent("PAIRING_REQUESTED"), false);
  });

  it("includes free public STUN servers by default", () => {
    assert.ok(DEFAULT_STUN_ICE_SERVERS.length >= 2);
    assert.ok(
      DEFAULT_STUN_ICE_SERVERS.some((s) =>
        String(s.urls).includes("stun.l.google.com:19302")
      )
    );
  });

  it("filters out stale signaling messages from previous sessions", () => {
    const startedAt = Date.UTC(2026, 11, 28, 8, 0, 0);
    const fresh = new Date(startedAt - 5_000).toISOString();
    const stale = new Date(startedAt - 60_000).toISOString();
    assert.equal(isFreshSignalMessage(fresh, startedAt, 30_000), true);
    assert.equal(isFreshSignalMessage(stale, startedAt, 30_000), false);
  });
});
