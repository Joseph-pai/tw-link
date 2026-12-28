import { useState } from "react";
import { VIDEO_PRESETS } from "../services/webrtc-protocol";
import type {
  DesktopSessionSnapshot,
  VideoPresetId,
} from "../services/webrtc-protocol";

interface RemoteDesktopViewerProps {
  snapshot: DesktopSessionSnapshot;
  onPresetChange: (preset: VideoPresetId) => void;
  onDisconnect: () => void;
}

export function RemoteDesktopViewer({
  snapshot,
  onPresetChange,
  onDisconnect,
}: RemoteDesktopViewerProps) {
  const [lastPointer, setLastPointer] = useState<{ x: number; y: number } | null>(
    null
  );
  const preset = VIDEO_PRESETS[snapshot.preset];

  return (
    <section
      style={{
        border: "1px solid #d0d7de",
        borderRadius: 10,
        padding: 16,
        display: "grid",
        gap: 12,
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 8,
        }}
      >
        <div>
          <strong>WebRTC 遠端桌面</strong>{" "}
          <span style={{ color: "#57606a", fontSize: 13 }}>
            ({snapshot.status}
            {snapshot.transportPath ? ` · ${snapshot.transportPath}` : ""})
          </span>
        </div>

        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <select
            aria-label="畫質預設"
            value={snapshot.preset}
            onChange={(e) => onPresetChange(e.target.value as VideoPresetId)}
          >
            {Object.values(VIDEO_PRESETS).map((item) => (
              <option key={item.id} value={item.id}>
                {item.labelZh}
              </option>
            ))}
          </select>
          <button type="button" onClick={onDisconnect}>
            中斷桌面
          </button>
        </div>
      </div>

      <div
        onPointerMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return;
          setLastPointer({
            x: Number(((e.clientX - rect.left) / rect.width).toFixed(3)),
            y: Number(((e.clientY - rect.top) / rect.height).toFixed(3)),
          });
        }}
        style={{
          background: "#0d1117",
          color: "#c9d1d9",
          borderRadius: 8,
          aspectRatio: `${preset.width} / ${preset.height}`,
          display: "grid",
          placeItems: "center",
          fontSize: 14,
          userSelect: "none",
        }}
      >
        {snapshot.status === "ABORTED_BY_HOST" ? (
          <span>台北受控端已中止本次遠端控制</span>
        ) : (
          <div style={{ textAlign: "center" }}>
            <div>
              WebRTC 視訊畫布（{preset.width}×{preset.height} @ {preset.fps}fps ·{" "}
              {preset.preferredCodec}/{preset.fallbackCodec}）
            </div>
            <div style={{ fontSize: 12, color: "#8b949e", marginTop: 6 }}>
              剪貼簿同步：{snapshot.capabilities.clipboardEnabled ? "開啟" : "預設關閉"}
              {" · "}
              檔案傳輸：
              {snapshot.capabilities.fileTransferEnabled ? "開啟" : "預設關閉"}
              {lastPointer ? ` · Pointer (${lastPointer.x}, ${lastPointer.y})` : ""}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
