import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_PUBLIC_STUN_SERVERS,
  buildIceServers,
} from "../src/security/ice-servers.ts";

describe("Public STUN defaults and optional TURN ICE server builder", () => {
  it("returns free public STUN servers when no TURN secret is configured", () => {
    const servers = buildIceServers({
      pairingId: "pair-1",
      deviceId: "dev-1",
    });
    assert.equal(servers.length, DEFAULT_PUBLIC_STUN_SERVERS.length);
    assert.ok(
      servers.some((s) => String(s.urls).includes("stun.l.google.com:19302"))
    );
  });

  it("appends short-lived TURN credentials when env values are provided", () => {
    const servers = buildIceServers({
      pairingId: "pair-1",
      deviceId: "dev-1",
      turnUrls: ["turn:relay.example.com:3478"],
      turnSharedSecret: "strong-turn-secret-12345",
      ttlSeconds: 300,
    });
    assert.equal(servers.length, DEFAULT_PUBLIC_STUN_SERVERS.length + 1);
    const turn = servers[servers.length - 1]!;
    assert.ok(turn.username?.includes(":pair-1:dev-1"));
    assert.ok(turn.credential && turn.credential.length > 5);
  });

  it("supports static TURN username/credential providers like Metered", () => {
    const servers = buildIceServers({
      pairingId: "pair-1",
      deviceId: "dev-1",
      turnUrls: ["turn:a.relay.metered.ca:80", "turns:a.relay.metered.ca:443"],
      turnUsername: "static-user",
      turnCredential: "static-pass",
    });
    assert.equal(servers.length, DEFAULT_PUBLIC_STUN_SERVERS.length + 1);
    const turn = servers[servers.length - 1]!;
    assert.equal(turn.username, "static-user");
    assert.equal(turn.credential, "static-pass");
  });
});
