export type VideoPresetId = "smooth_720p30" | "crisp_1080p30";

export interface VideoPresetSpec {
  id: VideoPresetId;
  labelZh: string;
  labelEn: string;
  width: number;
  height: number;
  fps: number;
  preferredCodec: "H264";
  fallbackCodec: "VP8";
}

export const VIDEO_PRESETS: Record<VideoPresetId, VideoPresetSpec> = {
  smooth_720p30: {
    id: "smooth_720p30",
    labelZh: "流暢優先 (720p / 30fps)",
    labelEn: "Smooth (720p / 30fps)",
    width: 1280,
    height: 720,
    fps: 30,
    preferredCodec: "H264",
    fallbackCodec: "VP8",
  },
  crisp_1080p30: {
    id: "crisp_1080p30",
    labelZh: "清晰優先 (1080p / 30fps)",
    labelEn: "Crisp (1080p / 30fps)",
    width: 1920,
    height: 1080,
    fps: 30,
    preferredCodec: "H264",
    fallbackCodec: "VP8",
  },
};

export interface DesktopCapabilities {
  clipboardEnabled: boolean;
  fileTransferEnabled: boolean;
}

export const DEFAULT_DESKTOP_CAPABILITIES: DesktopCapabilities = {
  clipboardEnabled: false,
  fileTransferEnabled: false,
};

export interface ScreenGeometry {
  logicalWidth: number;
  logicalHeight: number;
  dpiScale: number;
}

export interface PhysicalPoint {
  x: number;
  y: number;
}

/**
 * Maps normalized pointer coordinates [0..1] into physical screen coordinates
 * taking Windows DPI scaling into account and clamping to valid display bounds.
 */
export function mapNormalizedToScreen(
  normX: number,
  normY: number,
  geometry: ScreenGeometry
): PhysicalPoint {
  if (!Number.isFinite(normX) || !Number.isFinite(normY)) {
    throw new Error("Pointer coordinates must be finite numbers");
  }
  const scale = geometry.dpiScale > 0 ? geometry.dpiScale : 1;
  const physicalWidth = Math.max(1, Math.round(geometry.logicalWidth * scale));
  const physicalHeight = Math.max(1, Math.round(geometry.logicalHeight * scale));
  const clampedX = Math.max(0, Math.min(1, normX));
  const clampedY = Math.max(0, Math.min(1, normY));

  return {
    x: Math.round(clampedX * (physicalWidth - 1)),
    y: Math.round(clampedY * (physicalHeight - 1)),
  };
}

export type RemoteInputEvent =
  | {
      type: "pointer_move";
      normX: number;
      normY: number;
    }
  | {
      type: "pointer_button";
      button: "left" | "middle" | "right";
      pressed: boolean;
      normX: number;
      normY: number;
    }
  | {
      type: "wheel";
      deltaX: number;
      deltaY: number;
    }
  | {
      type: "key";
      code: string;
      pressed: boolean;
    }
  | {
      type: "clipboard_sync";
      text: string;
    }
  | {
      type: "file_transfer_offer";
      fileName: string;
      sizeBytes: number;
    };

export function isInputEventAllowed(
  event: RemoteInputEvent,
  capabilities: DesktopCapabilities = DEFAULT_DESKTOP_CAPABILITIES
): boolean {
  if (event.type === "clipboard_sync") {
    return capabilities.clipboardEnabled;
  }
  if (event.type === "file_transfer_offer") {
    return capabilities.fileTransferEnabled;
  }
  return true;
}

export type DesktopViewerStatus =
  | "IDLE"
  | "CONNECTING"
  | "STREAMING"
  | "RECONNECTING"
  | "ABORTED_BY_HOST"
  | "DISCONNECTED";

export interface DesktopSessionSnapshot {
  status: DesktopViewerStatus;
  sessionId: string | null;
  pairingId: string | null;
  preset: VideoPresetId;
  transportPath: "P2P" | "RELAY" | null;
  capabilities: DesktopCapabilities;
  hasValidToken: boolean;
}

export function createIdleDesktopViewer(): DesktopSessionSnapshot {
  return {
    status: "IDLE",
    sessionId: null,
    pairingId: null,
    preset: "smooth_720p30",
    transportPath: null,
    capabilities: { ...DEFAULT_DESKTOP_CAPABILITIES },
    hasValidToken: false,
  };
}

export function startViewerSession(
  pairingId: string,
  sessionId: string,
  sessionToken: string,
  preset: VideoPresetId = "smooth_720p30"
): DesktopSessionSnapshot {
  if (!pairingId || !sessionId || !sessionToken) {
    throw new Error("Unauthorized: pairingId, sessionId, and sessionToken are required");
  }
  return {
    status: "CONNECTING",
    sessionId,
    pairingId,
    preset,
    transportPath: null,
    capabilities: { ...DEFAULT_DESKTOP_CAPABILITIES },
    hasValidToken: true,
  };
}

/**
 * Immediately terminates remote desktop control when the Taipei host triggers
 * one-click abort. Clears token reference so stale commands cannot be sent.
 */
export function handleHostAbort(
  snapshot: DesktopSessionSnapshot
): DesktopSessionSnapshot {
  return {
    ...snapshot,
    status: "ABORTED_BY_HOST",
    transportPath: null,
    hasValidToken: false,
  };
}
