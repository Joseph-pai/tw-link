import type { Messages } from "../i18n/messages";
import type { DesktopAppState } from "../state/app-state";

interface HostHomeProps {
  t: Messages;
  state: DesktopAppState;
  onAcceptPairing: () => void;
  onRejectPairing: () => void;
  onAbortAll: () => void;
  onUnbind: () => void;
  onRevoke: () => void;
}

export function HostHome({
  t,
  state,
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
      {state.beingControlled && (
        <div
          style={{
            background: "#fff8c5",
            border: "1px solid #d4a72c",
            borderRadius: 8,
            padding: 12,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <strong>{t.beingControlledBanner}</strong>
          <button
            type="button"
            onClick={onAbortAll}
            style={{
              background: "#cf222e",
              color: "#fff",
              border: "none",
              borderRadius: 6,
              padding: "6px 12px",
              cursor: "pointer",
            }}
          >
            {t.abortAllSessions}
          </button>
        </div>
      )}

      <section
        style={{
          border: "1px solid #d0d7de",
          borderRadius: 10,
          padding: 16,
        }}
      >
        <h2 style={{ marginTop: 0 }}>{t.currentPairing}</h2>
        {!pairing ? (
          <p>{t.statusOnline}</p>
        ) : pairing.status === "PENDING" ? (
          <div>
            <p>
              {t.pairingPendingHost} ({peer?.device_name ?? pairing.controller_device_id})
            </p>
            <div style={{ display: "flex", gap: 12 }}>
              <button type="button" onClick={onAcceptPairing}>
                {t.acceptPairing}
              </button>
              <button type="button" onClick={onRejectPairing}>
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
            <div style={{ display: "flex", gap: 12, marginTop: 12 }}>
              <button type="button" onClick={onAbortAll}>
                {t.abortAllSessions}
              </button>
              <button type="button" onClick={onUnbind} style={{ color: "#cf222e" }}>
                {t.unbindButton}
              </button>
              <button type="button" onClick={onRevoke} style={{ color: "#cf222e" }}>
                {t.revokeDevice}
              </button>
            </div>
            <p style={{ fontSize: 12, color: "#57606a", marginTop: 8 }}>
              {t.roleLockedHint}
            </p>
          </div>
        )}
      </section>
    </div>
  );
}
