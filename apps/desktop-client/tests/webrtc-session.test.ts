import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_STUN_ICE_SERVERS,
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
});
