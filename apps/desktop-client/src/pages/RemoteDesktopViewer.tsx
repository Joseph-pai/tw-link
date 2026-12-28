import { useEffect, useRef, useState } from "react";
import { VIDEO_PRESETS } from "../services/webrtc-protocol";
import type {
  DesktopSessionSnapshot,
  VideoPresetId,
} from "../services/webrtc-protocol";

interface RemoteDesktopViewerProps {
  snapshot: DesktopSessionSnapshot;
  remoteStream?: MediaStream | null;
  peerConnectionState?: string | null;
  onPresetChange: (preset: VideoPresetId) => void;
  onDisconnect: () => void;
  onSendPointer?: (normX: number, normY: number) => void;
}

export function RemoteDesktopViewer({
  snapshot,
  remoteStream = null,
  peerConnectionState = null,
  onPresetChange,
  onDisconnect,
  onSendPointer,
}: RemoteDesktopViewerProps) {
  const [lastPointer, setLastPointer] = useState<{ x: number; y: number } | null>(
    null
  );
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const preset = VIDEO_PRESETS[snapshot.preset];

  useEffect(() => {
    if (videoRef.current && remoteStream) {
      videoRef.current.srcObject = remoteStream;
    }
  }, [remoteStream]);

  return (
    <section className="tw-card" style={{ display: "grid", gap: 12 }}>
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
          <span className="tw-muted">
            ({snapshot.status}
            {peerConnectionState ? ` · ICE: ${peerConnectionState}` : ""}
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
          <button type="button" className="tw-btn" onClick={onDisconnect}>
            中斷桌面
          </button>
        </div>
      </div>

      <div
        onPointerMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return;
          const normX = Number(((e.clientX - rect.left) / rect.width).toFixed(3));
          const normY = Number(((e.clientY - rect.top) / rect.height).toFixed(3));
          setLastPointer({ x: normX, y: normY });
          onSendPointer?.(normX, normY);
        }}
        style={{
          background: "#0d1117",
          color: "#c9d1d9",
          borderRadius: 8,
          aspectRatio: `${preset.width} / ${preset.height}`,
          display: "grid",
          placeItems: "center",
          fontSize: 14,
          overflow: "hidden",
          userSelect: "none",
          position: "relative",
        }}
      >
        {snapshot.status === "ABORTED_BY_HOST" ? (
          <span>台北受控端已中止本次遠端控制</span>
        ) : remoteStream ? (
          <video
            ref={videoRef}
            autoPlay
            playsInline
            style={{ width: "100%", height: "100%", objectFit: "contain" }}
          />
        ) : (
          <div style={{ textAlign: "center", padding: 16 }}>
            <div>
              等待台北端 WebRTC 視訊串流（{preset.width}×{preset.height} @{" "}
              {preset.fps}fps · {preset.preferredCodec}/{preset.fallbackCodec}）
            </div>
            <div style={{ fontSize: 12, color: "#8b949e", marginTop: 8 }}>
              請確認台北 Windows 端已點擊「<strong>開始分享桌面畫面（WebRTC P2P 實測）</strong>」並選擇要分享的螢幕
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
