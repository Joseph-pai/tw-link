import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_DESKTOP_CAPABILITIES,
  VIDEO_PRESETS,
  computeVideoContentRect,
  handleHostAbort,
  isInputEventAllowed,
  mapClientPointToVideoNormalized,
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

  it("maps pointer accurately inside letterboxed and pillarboxed video frames", () => {
    // Container 800x600 (4:3), remote video 1600x900 (16:9) -> letterboxed 800x450 at top=75
    const letterbox = computeVideoContentRect(
      { left: 0, top: 0, width: 800, height: 600 },
      1600,
      900
    );
    assert.deepEqual(letterbox, { left: 0, top: 75, width: 800, height: 450 });

    // Top edge of actual video frame (y=75) must map to normY=0, not 75/600=0.125
    const topEdge = mapClientPointToVideoNormalized(
      400,
      75,
      { left: 0, top: 0, width: 800, height: 600 },
      1600,
      900
    );
    assert.deepEqual(topEdge, { normX: 0.5, normY: 0 });

    // Container 1600x900 (16:9), remote video 1440x900 (16:10) -> pillarboxed 1440x900 at left=80
    const pillarbox = computeVideoContentRect(
      { left: 0, top: 0, width: 1600, height: 900 },
      1440,
      900
    );
    assert.deepEqual(pillarbox, { left: 80, top: 0, width: 1440, height: 900 });
  });
});
