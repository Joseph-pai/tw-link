import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_DESKTOP_CAPABILITIES,
  VIDEO_PRESETS,
  handleHostAbort,
  isInputEventAllowed,
  mapNormalizedToScreen,
  startViewerSession,
} from "../src/services/webrtc-protocol.ts";

describe("Phase 4 WebRTC remote desktop protocol", () => {
  it("defines 720p/30fps and 1080p/30fps presets with H264 primary and VP8 fallback", () => {
    assert.equal(VIDEO_PRESETS.smooth_720p30.width, 1280);
    assert.equal(VIDEO_PRESETS.smooth_720p30.height, 720);
    assert.equal(VIDEO_PRESETS.smooth_720p30.preferredCodec, "H264");
    assert.equal(VIDEO_PRESETS.smooth_720p30.fallbackCodec, "VP8");

    assert.equal(VIDEO_PRESETS.crisp_1080p30.width, 1920);
    assert.equal(VIDEO_PRESETS.crisp_1080p30.height, 1080);
  });

  it("maps normalized pointer coordinates with DPI scaling and clamping", () => {
    const point = mapNormalizedToScreen(0.5, 0.5, {
      logicalWidth: 1280,
      logicalHeight: 720,
      dpiScale: 1.5,
    });
    // Physical size is 1920 x 1080 -> max indices 1919, 1079
    assert.deepEqual(point, { x: 960, y: 540 });

    const clamped = mapNormalizedToScreen(-0.2, 1.4, {
      logicalWidth: 1920,
      logicalHeight: 1080,
      dpiScale: 1,
    });
    assert.deepEqual(clamped, { x: 0, y: 1079 });
  });

  it("disables clipboard sync and file transfer by default", () => {
    assert.equal(DEFAULT_DESKTOP_CAPABILITIES.clipboardEnabled, false);
    assert.equal(DEFAULT_DESKTOP_CAPABILITIES.fileTransferEnabled, false);

    assert.equal(
      isInputEventAllowed({ type: "pointer_move", normX: 0.2, normY: 0.3 }),
      true
    );
    assert.equal(
      isInputEventAllowed({ type: "clipboard_sync", text: "secret" }),
      false
    );
    assert.equal(
      isInputEventAllowed({
        type: "file_transfer_offer",
        fileName: "a.pdf",
        sizeBytes: 1024,
      }),
      false
    );
    assert.equal(
      isInputEventAllowed(
        { type: "clipboard_sync", text: "allowed" },
        { clipboardEnabled: true, fileTransferEnabled: false }
      ),
      true
    );
  });

  it("rejects unauthorized viewer session creation without token", () => {
    assert.throws(() => startViewerSession("pair-1", "sess-1", ""));
  });

  it("immediately disconnects and clears token on host abort", () => {
    const active = startViewerSession(
      "pair-1",
      "sess-1",
      "short-lived-token",
      "crisp_1080p30"
    );
    assert.equal(active.hasValidToken, true);

    const aborted = handleHostAbort(active);
    assert.equal(aborted.status, "ABORTED_BY_HOST");
    assert.equal(aborted.hasValidToken, false);
    assert.equal(aborted.transportPath, null);
  });
});
