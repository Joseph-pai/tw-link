import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildLogFilename,
  connLogger,
} from "../src/services/connection-logger.ts";

describe("Connection diagnostic logger", () => {
  it("records entries, redacts secrets, and exports structured text", () => {
    connLogger.clear();
    connLogger.info("SIGNAL", "Sending offer", {
      pairingId: "p-1",
      token: "super-secret-value",
    });
    connLogger.error("WEBRTC", "ICE failed", "credential=my-turn-pass");

    const entries = connLogger.getEntries();
    assert.equal(entries.length, 2);
    assert.equal(entries[0].level, "INFO");
    assert.equal(entries[1].level, "ERROR");

    const exported = connLogger.exportAsText({
      appVersion: "v0.7.3",
      platform: "macos",
      role: "CONTROLLER",
      deviceName: "SH-MacBook-01",
    });
    assert.ok(exported.includes("TaiwanLink Connection Diagnostic Log"));
    assert.ok(exported.includes("Sending offer"));
    assert.ok(!exported.includes("super-secret-value"));
    assert.ok(!exported.includes("my-turn-pass"));
    assert.ok(exported.includes("[REDACTED]"));
  });

  it("generates safe role-tagged log filenames", () => {
    const name = buildLogFilename("CONTROLLER");
    assert.match(name, /^twlink-log-controller-\d{8}-\d{6}\.txt$/);
  });
});
