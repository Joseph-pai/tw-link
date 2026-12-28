import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  chooseTransportPath,
  computeBackoffDelayMs,
  generateTurnCredentials,
  redactWireGuardLog,
} from "../src/security/relay-credentials.ts";

describe("Phase 3 relay credentials, path selection & reconnect policy", () => {
  it("generates time-limited HMAC TURN credentials bound to pairing and device", () => {
    const nowMs = Date.UTC(2026, 11, 28, 1, 0, 0);
    const creds = generateTurnCredentials({
      secret: "super-strong-test-secret-key",
      pairingId: "pair-123",
      deviceId: "dev-456",
      urls: ["turn:relay.example.com:3478", "turns:relay.example.com:443"],
      ttlSeconds: 600,
      nowMs,
    });

    const expectedExpiry = Math.floor(nowMs / 1000) + 600;
    assert.equal(creds.username, `${expectedExpiry}:pair-123:dev-456`);
    assert.ok(creds.credential.length > 10);
    assert.equal(creds.urls.length, 2);
    assert.equal(
      creds.expires_at,
      new Date(expectedExpiry * 1000).toISOString()
    );
  });

  it("rejects weak TURN shared secrets", () => {
    assert.throws(() =>
      generateTurnCredentials({
        secret: "short",
        pairingId: "pair-1",
        deviceId: "dev-1",
        urls: ["turn:relay.example.com:3478"],
      })
    );
  });

  it("prefers P2P and falls back to Relay when P2P is unavailable", () => {
    assert.equal(chooseTransportPath(true, true), "P2P");
    assert.equal(chooseTransportPath(false, true), "RELAY");
    assert.equal(chooseTransportPath(false, false), null);
  });

  it("computes capped exponential backoff delays", () => {
    assert.equal(computeBackoffDelayMs(1), 1_000);
    assert.equal(computeBackoffDelayMs(2), 2_000);
    assert.equal(computeBackoffDelayMs(3), 4_000);
    assert.equal(computeBackoffDelayMs(10), 30_000);
  });

  it("never leaks WireGuard private keys in formatted log summaries", () => {
    const secret = "PRIVATE_KEY_MUST_NOT_APPEAR";
    const summary = redactWireGuardLog({
      interface_name: "twlink0",
      address_cidr: "10.99.0.2/24",
      mtu: 1420,
      peer_public_key: "PUBKEY123",
      endpoint: "1.2.3.4:51820",
      allowed_ips: ["0.0.0.0/0"],
      private_key: secret,
    });
    assert.equal(summary.includes(secret), false);
    assert.equal(summary.includes("PUBKEY123"), true);
  });
});
