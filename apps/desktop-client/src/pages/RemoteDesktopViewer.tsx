import { useEffect, useRef, useState } from "react";
import {
  VIDEO_PRESETS,
  mapClientPointToVideoNormalized,
} from "../services/webrtc-protocol";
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

type ZoomMode = "FIT" | "100" | "125" | "150";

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
  const [isPoppedOut, setIsPoppedOut] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [zoomMode, setZoomMode] = useState<ZoomMode>("FIT");
  const [hideLocalCursor, setHideLocalCursor] = useState(false);
  const [hasVideoFrame, setHasVideoFrame] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lastMoveSentRef = useRef<number>(0);
  const preset = VIDEO_PRESETS[snapshot.preset];

  useEffect(() => {
    setHasVideoFrame(false);
  }, [remoteStream]);

  // Only auto-open the pop-out viewer once a real video frame has arrived.
  useEffect(() => {
    if (hasVideoFrame && remoteStream) {
      setIsPoppedOut(true);
    }
  }, [hasVideoFrame, remoteStream]);

  useEffect(() => {
    const video = videoRef.current;
    if (video && remoteStream) {
      video.srcObject = remoteStream;
      void video.play().catch(() => {
        // WKWebView autoplay requires muted=true (already set on <video>).
      });
    }
  }, [remoteStream, isPoppedOut]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const computeNormalizedPointer = (
    clientX: number,
    clientY: number,
    fallbackEl: HTMLElement
  ): { normX: number; normY: number } | null => {
    const video = videoRef.current;
    if (video && video.videoWidth > 0 && video.videoHeight > 0) {
      return mapClientPointToVideoNormalized(
        clientX,
        clientY,
        video.getBoundingClientRect(),
        video.videoWidth,
        video.videoHeight
      );
    }
    const rect = fallbackEl.getBoundingClientRect();
    return mapClientPointToVideoNormalized(
      clientX,
      clientY,
      rect,
      preset.width,
      preset.height
    );
  };

  const handleToggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (stageRef.current?.requestFullscreen) {
        await stageRef.current.requestFullscreen();
      }
    } catch {
      // Fallback gracefully to pop-out modal if Fullscreen API is unavailable.
      setIsPoppedOut(true);
    }
  };

  const handleOpenExtendedScreen = () => {
    if (!remoteStream) return;
    const popup = window.open(
      "",
      "TaiwanLink-Extended-Screen",
      "width=1280,height=800,menubar=no,toolbar=no,location=no,status=no"
    );
    if (!popup) return;
    popup.document.title = "TaiwanLink 擴展螢幕 — 台北遠端桌面";
    popup.document.body.style.margin = "0";
    popup.document.body.style.background = "#0d1117";
    popup.document.body.style.overflow = "hidden";
    const extVideo = popup.document.createElement("video");
    extVideo.autoplay = true;
    extVideo.muted = true;
    extVideo.playsInline = true;
    extVideo.style.width = "100vw";
    extVideo.style.height = "100vh";
    extVideo.style.objectFit = "contain";
    extVideo.srcObject = remoteStream;
    popup.document.body.innerHTML = "";
    popup.document.body.appendChild(extVideo);
    void extVideo.play().catch(() => {});
  };

  const zoomScale =
    zoomMode === "100"
      ? 1
      : zoomMode === "125"
        ? 1.25
        : zoomMode === "150"
          ? 1.5
          : null;

  const videoContainerStyle: React.CSSProperties =
    isPoppedOut || isFullscreen
      ? {
          position: "fixed",
          inset: 0,
          zIndex: 9999,
          background: "#0d1117",
          display: "grid",
          gridTemplateRows: "auto 1fr auto",
          padding: 12,
          gap: 10,
        }
      : { display: "grid", gap: 12 };

  return (
    <section
      ref={stageRef}
      className={isPoppedOut || isFullscreen ? undefined : "tw-card"}
      style={videoContainerStyle}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 8,
          background: isPoppedOut || isFullscreen ? "#161b22" : undefined,
          color: isPoppedOut || isFullscreen ? "#f0f6fc" : undefined,
          padding: isPoppedOut || isFullscreen ? "8px 12px" : undefined,
          borderRadius: isPoppedOut || isFullscreen ? 8 : undefined,
        }}
      >
        <div>
          <strong>WebRTC 遠端桌面</strong>{" "}
          <span
            style={{
              fontSize: 12,
              color: isPoppedOut || isFullscreen ? "#8b949e" : "#57606a",
            }}
          >
            ({snapshot.status}
            {peerConnectionState ? ` · ICE: ${peerConnectionState}` : ""}
            {snapshot.transportPath ? ` · ${snapshot.transportPath}` : ""})
          </span>
        </div>

        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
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

          <select
            aria-label="畫面縮放"
            value={zoomMode}
            onChange={(e) => setZoomMode(e.target.value as ZoomMode)}
          >
            <option value="FIT">縮放：自動適應</option>
            <option value="100">縮放：100%</option>
            <option value="125">縮放：125%</option>
            <option value="150">縮放：150%</option>
          </select>

          <label style={{ fontSize: 12, display: "flex", alignItems: "center", gap: 4 }}>
            <input
              type="checkbox"
              checked={hideLocalCursor}
              onChange={(e) => setHideLocalCursor(e.target.checked)}
            />
            隱藏本機游標
          </label>

          <button
            type="button"
            className="tw-btn"
            onClick={() => setIsPoppedOut((prev) => !prev)}
          >
            {isPoppedOut ? "縮小回視窗" : "彈窗放大"}
          </button>

          <button
            type="button"
            className="tw-btn"
            onClick={() => void handleToggleFullscreen()}
          >
            {isFullscreen ? "退出全螢幕" : "全螢幕"}
          </button>

          {remoteStream && hasVideoFrame && (
            <button
              type="button"
              className="tw-btn"
              onClick={handleOpenExtendedScreen}
            >
              擴展螢幕顯示
            </button>
          )}

          {canReconnect &&
            onReconnect &&
            (!hasVideoFrame ||
              peerConnectionState === "failed" ||
              peerConnectionState === "disconnected") && (
              <button
                type="button"
                className="tw-btn tw-btn-primary"
                onClick={() => {
                  setIsPoppedOut(false);
                  onReconnect();
                }}
              >
                重新連線桌面
              </button>
            )}

          <button
            type="button"
            className="tw-btn tw-btn-danger"
            onClick={() => {
              setIsPoppedOut(false);
              if (document.fullscreenElement) {
                void document.exitFullscreen().catch(() => {});
              }
              onDisconnect();
            }}
          >
            中斷桌面
          </button>
        </div>
      </div>

      <div
        style={{
          background: "#0d1117",
          borderRadius: 8,
          overflow: zoomScale !== null ? "auto" : "hidden",
          display: "grid",
          placeItems: "center",
          minHeight: isPoppedOut || isFullscreen ? 0 : undefined,
          aspectRatio:
            isPoppedOut || isFullscreen
              ? undefined
              : `${preset.width} / ${preset.height}`,
          width: "100%",
          height: isPoppedOut || isFullscreen ? "100%" : undefined,
        }}
      >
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
            if (zoomScale === null) {
              onSendInput?.({
                type: "wheel",
                deltaX: e.deltaX,
                deltaY: e.deltaY,
              });
            }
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
            width:
              zoomScale !== null && videoRef.current?.videoWidth
                ? `${Math.round(videoRef.current.videoWidth * zoomScale)}px`
                : "100%",
            height:
              zoomScale !== null && videoRef.current?.videoHeight
                ? `${Math.round(videoRef.current.videoHeight * zoomScale)}px`
                : "100%",
            display: "grid",
            placeItems: "center",
            color: "#c9d1d9",
            fontSize: 14,
            userSelect: "none",
            outline: "none",
            cursor: remoteStream
              ? hideLocalCursor
                ? "none"
                : "crosshair"
              : "default",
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
            <div
              style={{
                position: "relative",
                width: "100%",
                height: "100%",
                display: "grid",
                placeItems: "center",
              }}
            >
              <video
                ref={videoRef}
                autoPlay
                muted
                playsInline
                onLoadedData={(e) => {
                  if (e.currentTarget.videoWidth > 0) {
                    setHasVideoFrame(true);
                  }
                }}
                onPlaying={(e) => {
                  if (e.currentTarget.videoWidth > 0) {
                    setHasVideoFrame(true);
                  }
                }}
                style={{
                  width: "100%",
                  height: "100%",
                  objectFit: "contain",
                  display: "block",
                }}
              />
              {!hasVideoFrame && (
                <div
                  style={{
                    position: "absolute",
                    inset: 0,
                    display: "grid",
                    placeItems: "center",
                    textAlign: "center",
                    padding: 20,
                    pointerEvents: "none",
                    background: "rgba(13, 17, 23, 0.82)",
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 600, marginBottom: 6 }}>
                      已收到視訊軌道，等待台北端畫面進入（conn:{" "}
                      {peerConnectionState ?? "new"} · ice:{" "}
                      {rtcDiagnostics?.iceConnectionState ?? "new"}）
                    </div>
                    <div style={{ fontSize: 12, color: "#8b949e" }}>
                      若停留超過 10 秒，請點右上角「重新連線桌面」並確認台北端已允許共用螢幕。
                    </div>
                  </div>
                </div>
              )}
            </div>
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
      </div>

      <div
        style={{
          fontSize: 12,
          color: isPoppedOut || isFullscreen ? "#8b949e" : "#57606a",
          display: "grid",
          gap: 4,
        }}
      >
        {remoteStream && (
          <div>
            已啟用遠端操控：游標座標已依實際視訊畫面比例校準（排除黑邊偏移）。可用上方按鈕「彈窗放大 / 全螢幕 / 擴展螢幕顯示」或調整縮放比例。
          </div>
        )}
        {rtcDiagnostics && (
          <div>
            握手診斷：offer={rtcDiagnostics.offerSent ? "已送" : "否"} · answer=
            {rtcDiagnostics.answerReceived
              ? "已收"
              : rtcDiagnostics.answerSent
                ? "已送"
                : "否"}{" "}
            · 本機候選(host:{rtcDiagnostics.localCandidates.host} / srflx:
            {rtcDiagnostics.localCandidates.srflx} / relay:
            {rtcDiagnostics.localCandidates.relay}) · 遠端候選:
            {rtcDiagnostics.remoteCandidates} · conn:
            {rtcDiagnostics.connectionState} · ice:
            {rtcDiagnostics.iceConnectionState}
          </div>
        )}
      </div>
    </section>
  );
}
