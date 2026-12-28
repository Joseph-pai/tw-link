import { useEffect, useRef, useState } from "react";
import { VIDEO_PRESETS } from "../services/webrtc-protocol";
import type {
  DesktopSessionSnapshot,
  RemoteInputEvent,
  VideoPresetId,
} from "../services/webrtc-protocol";
import type { WebRtcDiagnostics } from "../services/webrtc-session";

interface RemoteDesktopViewerProps {
  snapshot: DesktopSessionSnapshot;
  remoteStream?: MediaStream | null;
  peerConnectionState?: string | null;
  rtcDiagnostics?: WebRtcDiagnostics | null;
  canReconnect?: boolean;
  onReconnect?: () => void;
  onPresetChange: (preset: VideoPresetId) => void;
  onDisconnect: () => void;
  onSendInput?: (event: RemoteInputEvent) => void;
}

function mapMouseButton(button: number): "left" | "middle" | "right" {
  if (button === 1) return "middle";
  if (button === 2) return "right";
  return "left";
}

export function RemoteDesktopViewer({
  snapshot,
  remoteStream = null,
  peerConnectionState = null,
  rtcDiagnostics = null,
  canReconnect = false,
  onReconnect,
  onPresetChange,
  onDisconnect,
  onSendInput,
}: RemoteDesktopViewerProps) {
  const [lastPointer, setLastPointer] = useState<{ x: number; y: number } | null>(
    null
  );
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lastMoveSentRef = useRef<number>(0);
  const preset = VIDEO_PRESETS[snapshot.preset];

  useEffect(() => {
    const video = videoRef.current;
    if (video && remoteStream) {
      video.srcObject = remoteStream;
      void video.play().catch(() => {
        // WKWebView autoplay requires muted=true (already set on <video>).
      });
    }
  }, [remoteStream]);

  const computeNormalizedPointer = (
    clientX: number,
    clientY: number,
    el: HTMLElement
  ): { normX: number; normY: number } | null => {
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const normX = Math.max(
      0,
      Math.min(1, Number(((clientX - rect.left) / rect.width).toFixed(4)))
    );
    const normY = Math.max(
      0,
      Math.min(1, Number(((clientY - rect.top) / rect.height).toFixed(4)))
    );
    return { normX, normY };
  };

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
          {canReconnect && onReconnect && !remoteStream && (
            <button
              type="button"
              className="tw-btn tw-btn-primary"
              onClick={onReconnect}
            >
              重新連線桌面
            </button>
          )}
          <button type="button" className="tw-btn" onClick={onDisconnect}>
            中斷桌面
          </button>
        </div>
      </div>

      <div
        tabIndex={0}
        onContextMenu={(e) => e.preventDefault()}
        onPointerMove={(e) => {
          const pt = computeNormalizedPointer(
            e.clientX,
            e.clientY,
            e.currentTarget
          );
          if (!pt) return;
          setLastPointer({ x: pt.normX, y: pt.normY });
          // Throttle pointer_move to ~40Hz to keep DataChannel responsive over TURN.
          const now = Date.now();
          if (now - lastMoveSentRef.current >= 25) {
            lastMoveSentRef.current = now;
            onSendInput?.({ type: "pointer_move", normX: pt.normX, normY: pt.normY });
          }
        }}
        onPointerDown={(e) => {
          e.currentTarget.focus();
          const pt = computeNormalizedPointer(
            e.clientX,
            e.clientY,
            e.currentTarget
          );
          if (!pt) return;
          onSendInput?.({
            type: "pointer_button",
            button: mapMouseButton(e.button),
            pressed: true,
            normX: pt.normX,
            normY: pt.normY,
          });
        }}
        onPointerUp={(e) => {
          const pt = computeNormalizedPointer(
            e.clientX,
            e.clientY,
            e.currentTarget
          );
          if (!pt) return;
          onSendInput?.({
            type: "pointer_button",
            button: mapMouseButton(e.button),
            pressed: false,
            normX: pt.normX,
            normY: pt.normY,
          });
        }}
        onWheel={(e) => {
          onSendInput?.({
            type: "wheel",
            deltaX: e.deltaX,
            deltaY: e.deltaY,
          });
        }}
        onKeyDown={(e) => {
          if (remoteStream) {
            e.preventDefault();
            onSendInput?.({ type: "key", code: e.code, pressed: true });
          }
        }}
        onKeyUp={(e) => {
          if (remoteStream) {
            e.preventDefault();
            onSendInput?.({ type: "key", code: e.code, pressed: false });
          }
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
          outline: "none",
          position: "relative",
          cursor: remoteStream ? "crosshair" : "default",
        }}
      >
        {snapshot.status === "ABORTED_BY_HOST" ? (
          <span>台北受控端已中止本次遠端控制</span>
        ) : peerConnectionState === "failed" ? (
          <div style={{ textAlign: "center", padding: 20, maxWidth: 560 }}>
            <div style={{ color: "#ff7b72", fontWeight: 700, marginBottom: 8 }}>
              WebRTC 連線失敗（ICE: failed）
            </div>
            <div style={{ fontSize: 13, color: "#c9d1d9" }}>
              請先確認雙端都是最新版本，並嘗試點擊「中斷桌面」後重新連線。若持續失敗，請檢查 TURN 憑證額度與兩端網路防火牆。
            </div>
          </div>
        ) : remoteStream ? (
          <video
            ref={videoRef}
            autoPlay
            muted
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
              {peerConnectionState === "new"
                ? "正在等待台北 Windows 端在彈出視窗確認共用螢幕（受 WebView2 安全限制，若逾時請點右上角「重新連線桌面」）。"
                : "請確認台北 Windows 端已開啟「遠端操控電腦共享」並允許螢幕分享"}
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
      {remoteStream && (
        <div className="tw-muted" style={{ fontSize: 12 }}>
          已啟用遠端操控：點擊畫面即可滑鼠移動／左右鍵／滾輪／鍵盤操作台北電腦（剪貼簿與檔案傳輸預設關閉）。
        </div>
      )}
      {rtcDiagnostics && (
        <div className="tw-muted" style={{ fontSize: 12 }}>
          握手診斷：offer={rtcDiagnostics.offerSent ? "已送" : "否"} · answer=
          {rtcDiagnostics.answerReceived ? "已收" : rtcDiagnostics.answerSent ? "已送" : "否"} ·
          本機候選(host:{rtcDiagnostics.localCandidates.host} / srflx:
          {rtcDiagnostics.localCandidates.srflx} / relay:
          {rtcDiagnostics.localCandidates.relay}) · 遠端候選:
          {rtcDiagnostics.remoteCandidates} · ice:{rtcDiagnostics.iceConnectionState}
        </div>
      )}
    </section>
  );
}
