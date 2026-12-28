import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getPlatformDependencies } from "../src/services/dependency-check.ts";

describe("Bundled installer dependency guidance", () => {
  it("bundles WebView2, Wintun, and Host Service info for Windows EXE", () => {
    const deps = getPlatformDependencies("windows");
    assert.ok(deps.some((d) => d.id === "webview2" && d.bundledInInstaller));
    assert.ok(deps.some((d) => d.id === "wintun" && d.bundledInInstaller));
    assert.ok(deps.some((d) => d.id === "host-service" && d.bundledInInstaller));
    assert.ok(deps.some((d) => d.id === "smartscreen"));
  });

  it("uses built-in WKWebView and includes Gatekeeper guidance for macOS DMG", () => {
    const deps = getPlatformDependencies("macos");
    assert.ok(deps.some((d) => d.id === "wkwebview" && d.status === "BUNDLED"));
    assert.ok(deps.some((d) => d.id === "wg-helper" && d.bundledInInstaller));
    assert.ok(deps.some((d) => d.id === "gatekeeper"));
  });
});
