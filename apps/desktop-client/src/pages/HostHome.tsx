import type { Messages } from "../i18n/messages";
import type { DesktopAppState } from "../state/app-state";

interface HostHomeProps {
  t: Messages;
  state: DesktopAppState;
  sharingScreen?: boolean;
  rtcConnectionState?: string | null;
  onStartScreenShare?: () => void;
  onStopScreenShare?: () => void;
  onAcceptPairing: () => void;
  onRejectPairing: () => void;
  onAbortAll: () => void;
  onUnbind: () => void;
  onRevoke: () => void;
}

export function HostHome({
  t,
  state,
  sharingScreen = false,
  rtcConnectionState = null,
  onStartScreenShare,
  onStopScreenShare,
  onAcceptPairing,
  onRejectPairing,
  onAbortAll,
  onUnbind,
  onRevoke,
}: HostHomeProps) {
  const pairing = state.currentPairing;
  const peer = state.peerDevice;

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {(state.beingControlled || sharingScreen) && (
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
          <strong>
            {t.beingControlledBanner}
            {rtcConnectionState ? `（ICE: ${rtcConnectionState}）` : ""}
          </strong>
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
          <div>
            <p>
              <strong>{peer?.device_name ?? pairing.controller_device_id}</strong> —{" "}
              {peer?.presence === "OFFLINE"
                ? t.peerOfflineWaiting
                : t.statusOnline}
            </p>

            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 12 }}>
              {!sharingScreen ? (
                <button
                  type="button"
                  className="tw-btn tw-btn-primary"
                  onClick={onStartScreenShare}
                >
                  開始分享桌面畫面（WebRTC P2P 實測）
                </button>
              ) : (
                <button
                  type="button"
                  className="tw-btn"
                  onClick={onStopScreenShare}
                >
                  停止分享桌面
                </button>
              )}
              <button type="button" className="tw-btn" onClick={onAbortAll}>
                {t.abortAllSessions}
              </button>
              <button
                type="button"
                className="tw-btn"
                onClick={onUnbind}
                style={{ color: "#cf222e" }}
              >
                {t.unbindButton}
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
            <p className="tw-muted" style={{ marginTop: 10 }}>
              {t.roleLockedHint}
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
