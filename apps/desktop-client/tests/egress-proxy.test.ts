import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  extractExitIpFromResponse,
  formatDeviceDateTime,
  formatHeartbeatAge,
  isDeviceActuallyOnline,
  isProxyHttpRequest,
  isProxyHttpResponse,
  isProxyTunnelPacket,
  validateEgressTestUrl,
} from "../src/services/egress-proxy.ts";

describe("WebRTC DataChannel egress proxy helpers", () => {
  it("accepts public HTTPS URLs and blocks loopback/private LAN targets", () => {
    assert.equal(
      validateEgressTestUrl("https://api.ipify.org?format=json").ok,
      true
    );
    assert.equal(validateEgressTestUrl("http://127.0.0.1:8080").ok, false);
    assert.equal(validateEgressTestUrl("http://localhost:3000").ok, false);
    assert.equal(validateEgressTestUrl("http://192.168.1.1").ok, false);
    assert.equal(validateEgressTestUrl("http://10.0.0.1").ok, false);
    assert.equal(validateEgressTestUrl("file:///etc/passwd").ok, false);
  });

  it("validates proxy request and response shapes", () => {
    assert.equal(
      isProxyHttpRequest({
        type: "proxy_http_get",
        id: "req-1",
        url: "https://api.ipify.org?format=json",
      }),
      true
    );
    assert.equal(isProxyHttpRequest({ type: "pointer_move" }), false);
    assert.equal(
      isProxyHttpResponse({
        type: "proxy_http_response",
        id: "req-1",
        ok: true,
        elapsedMs: 120,
      }),
      true
    );
  });

  it("extracts exit IP from JSON and plain-text responses", () => {
    assert.equal(
      extractExitIpFromResponse('{"ip":"203.0.113.10"}'),
      "203.0.113.10"
    );
    assert.equal(
      extractExitIpFromResponse('{"origin":"198.51.100.7"}'),
      "198.51.100.7"
    );
    assert.equal(extractExitIpFromResponse("192.0.2.5\n"), "192.0.2.5");
    assert.equal(extractExitIpFromResponse("<html>hello</html>"), null);
  });

  it("validates proxy tunnel TCP packet shapes", () => {
    assert.equal(
      isProxyTunnelPacket({
        type: "tcp_open",
        id: "st-1",
        host: "api.ipify.org",
        port: 443,
      }),
      true
    );
    assert.equal(isProxyTunnelPacket({ type: "tcp_opened", id: "st-1" }), true);
    assert.equal(
      isProxyTunnelPacket({ type: "tcp_data", id: "st-1", data_b64: "AQID" }),
      true
    );
    assert.equal(isProxyTunnelPacket({ type: "tcp_close", id: "st-1" }), true);
    assert.equal(isProxyTunnelPacket({ type: "tcp_open", id: "" }), false);
    assert.equal(isProxyTunnelPacket({ type: "pointer_move", id: "st-1" }), false);
  });

  it("formats ISO timestamp into readable date-time string", () => {
    const label = formatDeviceDateTime("2026-12-28T11:40:12.000Z");
    assert.ok(label.includes("2026"));
    assert.ok(label.includes("12"));
    assert.ok(label.includes("28"));
    assert.equal(formatDeviceDateTime(null), "未知時間");
  });

  it("treats stale ONLINE records as offline and formats heartbeat age", () => {
    const now = Date.UTC(2026, 11, 30, 6, 0, 0);
    const fresh = new Date(now - 120_000).toISOString();
    const stale = new Date(now - 3600_000).toISOString();
    assert.equal(isDeviceActuallyOnline("ONLINE", fresh, now), true);
    assert.equal(isDeviceActuallyOnline("ONLINE", stale, now), false);
    assert.equal(isDeviceActuallyOnline("OFFLINE", fresh, now), false);
    assert.equal(formatHeartbeatAge(fresh, now), "2 分鐘前");
    assert.equal(formatHeartbeatAge(stale, now), "1 小時 0 分鐘前");
  });
});
