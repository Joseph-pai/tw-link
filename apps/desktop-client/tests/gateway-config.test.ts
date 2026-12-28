import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildFullTunnelConfig,
  buildSplitTunnelConfig,
  evaluateDnsLeakCheck,
  isValidIpv4Cidr,
  recoverKillSwitchNetwork,
  updateKillSwitchState,
} from "../src/services/gateway-config.ts";

describe("Phase 5 WireGuard gateway policy, DNS check & Kill Switch", () => {
  it("builds Full Tunnel IPv4 config and never claims IPv6 is supported", () => {
    const cfg = buildFullTunnelConfig({ killSwitchEnabled: true });
    assert.equal(cfg.mode, "FULL_TUNNEL");
    assert.deepEqual(cfg.allowedIpv4Cidrs, ["0.0.0.0/0"]);
    assert.equal(cfg.ipv6Supported, false);
    assert.equal(cfg.ipv6Policy, "BLOCK_WITH_WARNING");
  });

  it("validates IPv4 CIDRs for Split Tunnel", () => {
    assert.equal(isValidIpv4Cidr("10.0.0.0/8"), true);
    assert.equal(isValidIpv4Cidr("203.0.113.1/32"), true);
    assert.equal(isValidIpv4Cidr("999.0.0.1/24"), false);
    assert.equal(isValidIpv4Cidr("not-a-cidr"), false);

    const cfg = buildSplitTunnelConfig(["10.0.0.0/8", "192.168.1.0/24"]);
    assert.equal(cfg.mode, "SPLIT_TUNNEL");
    assert.deepEqual(cfg.allowedIpv4Cidrs, ["10.0.0.0/8", "192.168.1.0/24"]);
    assert.throws(() => buildSplitTunnelConfig([]));
    assert.throws(() => buildSplitTunnelConfig(["bad-cidr"]));
  });

  it("detects unexpected DNS resolvers as leaks", () => {
    assert.deepEqual(
      evaluateDnsLeakCheck(["1.1.1.1", "8.8.8.8"], ["1.1.1.1", "8.8.8.8"]),
      { leaked: false, unexpectedResolvers: [] }
    );
    assert.deepEqual(
      evaluateDnsLeakCheck(["1.1.1.1", "223.5.5.5"], ["1.1.1.1", "8.8.8.8"]),
      { leaked: true, unexpectedResolvers: ["223.5.5.5"] }
    );
  });

  it("blocks traffic when Kill Switch is enabled and tunnel drops, and supports recovery", () => {
    const standby = updateKillSwitchState(true, true);
    assert.equal(standby.blockingTraffic, false);

    const blocking = updateKillSwitchState(true, false);
    assert.equal(blocking.blockingTraffic, true);
    assert.ok(blocking.recoveryHint);

    const recovered = recoverKillSwitchNetwork();
    assert.equal(recovered.enabled, false);
    assert.equal(recovered.blockingTraffic, false);
  });
});
