import type { Messages } from "../i18n/messages";
import {
  formatDeviceDateTime,
  isDeviceActuallyOnline,
} from "../services/egress-proxy";
import { summarizeHostControlStatus } from "../state/app-state";
import type { DesktopAppState } from "../state/app-state";

interface HostHomeProps {
  t: Messages;
  state: DesktopAppState;
  sharingScreen?: boolean;
  rtcConnectionState?: string | null;
  onToggleDesktopSharing?: () => void;
  onStartScreenShare?: () => void;
  onStopScreenShare?: () => void;
  onAcceptPairing: () => void;
  onRejectPairing: () => void;
  onAbortAll: () => void;
  onTestConnection?: () => void;
  testingConnection?: boolean;
  onUnbind: () => void;
  onRevoke: () => void;
}

export function HostHome({
  t,
  state,
  sharingScreen = false,
  rtcConnectionState = null,
  onToggleDesktopSharing,
  onStartScreenShare,
  onStopScreenShare,
  onAcceptPairing,
  onRejectPairing,
  onAbortAll,
  onTestConnection,
  testingConnection = false,
  onUnbind,
  onRevoke,
}: HostHomeProps) {
  const pairing = state.currentPairing;
  const peer = state.peerDevice;
  const peerOffline = !isDeviceActuallyOnline(peer?.presence, peer?.last_seen_at);
  const controlSummary = summarizeHostControlStatus(
    state.activeSessions,
    sharingScreen
  );
  const desktopAllowed = state.desktopSharingAllowed;

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {pairing?.status === "ACTIVE" &&
        (controlSummary.desktopActive || controlSummary.gatewayActive) && (
          <div
            style={{
              background: "#fff8c5",
              border: "1px solid #d4a72c",
              borderRadius: 8,
              padding: 12,
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 12,
              flexWrap: "wrap",
            }}
          >
            <div>
              <strong>{controlSummary.labelZh}</strong>
              {rtcConnectionState && controlSummary.desktopActive && (
                <div className="tw-muted" style={{ fontSize: 12, marginTop: 2 }}>
                  WebRTC 連線狀態：ICE {rtcConnectionState}
                </div>
              )}
            </div>
            <button
              type="button"
              className="tw-btn tw-btn-danger"
              onClick={onAbortAll}
            >
              {t.abortAllSessions}
            </button>
          </div>
        )}

      <section className="tw-card">
        <h2 style={{ marginTop: 0 }}>{t.currentPairing}</h2>
        {!pairing ? (
          <p className="tw-muted">{t.statusOnline} — 等待上海主控端發起配對...</p>
        ) : pairing.status === "PENDING" ? (
          <div>
            <p>
              {t.pairingPendingHost}（
              <strong>{peer?.device_name ?? pairing.controller_device_id}</strong>）
            </p>
            <div style={{ display: "flex", gap: 12 }}>
              <button
                type="button"
                className="tw-btn tw-btn-primary"
                onClick={onAcceptPairing}
              >
                {t.acceptPairing}
              </button>
              <button type="button" className="tw-btn" onClick={onRejectPairing}>
                {t.rejectPairing}
              </button>
            </div>
          </div>
        ) : (
          <div style={{ display: "grid", gap: 14 }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 12,
                flexWrap: "wrap",
                border: "1px solid #e1e4e8",
                borderRadius: 8,
                padding: "12px 14px",
              }}
            >
              <div>
                <strong>{peer?.device_name ?? pairing.controller_device_id}</strong>{" "}
                <span className="tw-muted" style={{ fontSize: 12 }}>
                  {formatDeviceDateTime(peer?.last_seen_at ?? pairing.activated_at ?? pairing.created_at)}
                </span>{" "}
                — {peerOffline ? t.peerOfflineWaiting : t.statusOnline}
                <div className="tw-muted" style={{ fontSize: 12, marginTop: 4 }}>
                  目前狀態：{controlSummary.labelZh}
                </div>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {onTestConnection && (
                  <button
                    type="button"
                    className="tw-btn"
                    disabled={testingConnection}
                    onClick={onTestConnection}
                  >
                    {testingConnection ? "測試中..." : "連線測試"}
                  </button>
                )}
                <button
                  type="button"
                  className="tw-btn tw-btn-danger"
                  onClick={onUnbind}
                >
                  {t.unbindButton}
                </button>
              </div>
            </div>

            <div
              style={{
                display: "flex",
                gap: 8,
                flexWrap: "wrap",
                alignItems: "center",
              }}
            >
              <span
                className={
                  controlSummary.desktopActive
                    ? "tw-badge tw-badge-warn"
                    : "tw-badge"
                }
              >
                使用電腦程式（遠端桌面）：
                {controlSummary.desktopActive ? "連線控制中" : "待機"}
              </span>
              <span
                className={
                  controlSummary.gatewayActive
                    ? "tw-badge tw-badge-warn"
                    : "tw-badge"
                }
              >
                台灣網路出口（上網）：
                {controlSummary.gatewayActive ? "連線上網中" : "待機"}
              </span>
            </div>

            <div
              style={{
                border: "1px solid #e1e4e8",
                borderRadius: 8,
                padding: "12px 14px",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 12,
                flexWrap: "wrap",
              }}
            >
              <div>
                <strong>遠端操控電腦共享</strong>{" "}
                <span
                  className={
                    desktopAllowed ? "tw-badge tw-badge-ok" : "tw-badge tw-badge-warn"
                  }
                >
                  {desktopAllowed ? "默認開啟" : "已手動關閉"}
                </span>
                <div className="tw-muted" style={{ fontSize: 12, marginTop: 4 }}>
                  {desktopAllowed
                    ? "主控端點擊遠端桌面預覽或操作時，本機將自動開始受控分享（僅針對遠端操控電腦）。"
                    : "已手動關閉電腦共享，主控端暫時無法觀看或操控此桌面（不影響台灣網路出口）。"}
                </div>
              </div>
              {onToggleDesktopSharing && (
                <button
                  type="button"
                  className={desktopAllowed ? "tw-btn" : "tw-btn tw-btn-primary"}
                  onClick={onToggleDesktopSharing}
                >
                  {desktopAllowed ? "手動關閉電腦共享" : "重新開啟電腦共享"}
                </button>
              )}
            </div>

            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              {desktopAllowed &&
                (!sharingScreen ? (
                  <button
                    type="button"
                    className="tw-btn tw-btn-primary"
                    onClick={onStartScreenShare}
                  >
                    立即啟動桌面分享
                  </button>
                ) : (
                  <button
                    type="button"
                    className="tw-btn"
                    onClick={onStopScreenShare}
                  >
                    停止分享桌面
                  </button>
                ))}
              <button type="button" className="tw-btn" onClick={onAbortAll}>
                {t.abortAllSessions}
              </button>
              <button
                type="button"
                className="tw-btn"
                onClick={onRevoke}
                style={{ color: "#cf222e" }}
              >
                {t.revokeDevice}
              </button>
            </div>
            <p className="tw-muted" style={{ margin: 0 }}>
              {t.roleLockedHint}
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
