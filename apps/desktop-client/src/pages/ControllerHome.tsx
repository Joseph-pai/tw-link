import type { Messages } from "../i18n/messages";
import type { DesktopAppState } from "../state/app-state";
import type { SessionMode } from "../../../../packages/protocol/src/types";

interface ControllerHomeProps {
  t: Messages;
  state: DesktopAppState;
  onRequestPairing: (hostDeviceId: string) => void;
  onRemoveHost?: (hostDeviceId: string) => void;
  onUnbind: () => void;
  onConnect: (mode: SessionMode) => void;
  onDisconnect: () => void;
}

export function ControllerHome({
  t,
  state,
  onRequestPairing,
  onRemoveHost,
  onUnbind,
  onConnect,
  onDisconnect,
}: ControllerHomeProps) {
  const pairing = state.currentPairing;
  const peer = state.peerDevice;
  const peerOffline = peer?.presence === "OFFLINE";

  return (
    <div style={{ display: "grid", gap: 16 }}>
      {pairing ? (
        <section className="tw-card">
          <h2 style={{ marginTop: 0 }}>{t.currentPairing}</h2>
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
              marginBottom: 14,
            }}
          >
            <div>
              <strong>{peer?.device_name ?? pairing.host_device_id}</strong>{" "}
              {peer && (
                <span className="tw-muted" style={{ fontSize: 12 }}>
                  #{peer.device_id.slice(0, 8)}
                </span>
              )}{" "}
              — {peerOffline ? t.peerOfflineWaiting : t.statusOnline}
            </div>
            <button
              type="button"
              className="tw-btn tw-btn-danger"
              onClick={() => {
                if (!peerOffline || window.confirm(t.unbindConfirmOffline)) {
                  onUnbind();
                }
              }}
            >
              {t.unbindButton}
            </button>
          </div>
          {pairing.status === "PENDING" && <p>{t.pairingPendingController}</p>}

          {pairing.status === "ACTIVE" && (
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
              <button
                type="button"
                className="tw-btn"
                disabled={peerOffline}
                onClick={() => onConnect("GATEWAY")}
              >
                {t.connect} · {t.modeGateway}
              </button>
              <button
                type="button"
                className="tw-btn tw-btn-primary"
                disabled={peerOffline}
                onClick={() => onConnect("DESKTOP")}
              >
                {t.connect} · {t.modeDesktop}
              </button>
              {state.connectionState === "CONNECTED" && (
                <button type="button" className="tw-btn" onClick={onDisconnect}>
                  {t.disconnect}
                </button>
              )}
            </div>
          )}

          <p className="tw-muted" style={{ marginTop: 12, marginBottom: 0 }}>
            {t.roleLockedHint}
          </p>
        </section>
      ) : (
        <section
          style={{
            border: "1px solid #d0d7de",
            borderRadius: 10,
            padding: 16,
          }}
        >
          <h2 style={{ marginTop: 0 }}>{t.availableHosts}</h2>
          {state.availableHosts.length === 0 ? (
            <p>{t.noAvailableHosts}</p>
          ) : (
            <ul style={{ listStyle: "none", padding: 0, display: "grid", gap: 8 }}>
              {state.availableHosts.map((host) => {
                const lastSeenMs = Date.parse(host.last_seen_at);
                const isActuallyOnline =
                  host.presence === "ONLINE" &&
                  Number.isFinite(lastSeenMs) &&
                  Date.now() - lastSeenMs < 30_000;
                const shortId = host.device_id.slice(0, 8);
                const lastSeenLabel = Number.isFinite(lastSeenMs)
                  ? new Date(lastSeenMs).toLocaleTimeString()
                  : "未知";

                return (
                  <li
                    key={host.device_id}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      border: "1px solid #e1e4e8",
                      borderRadius: 6,
                      padding: "8px 12px",
                      gap: 10,
                      flexWrap: "wrap",
                    }}
                  >
                    <div>
                      <div>
                        <strong>{host.device_name}</strong>{" "}
                        <span className="tw-muted" style={{ fontSize: 12 }}>
                          #{shortId}
                        </span>{" "}
                        ({host.platform}) ·{" "}
                        <span
                          style={{
                            color: isActuallyOnline ? "#116329" : "#57606a",
                            fontWeight: 600,
                          }}
                        >
                          {isActuallyOnline ? t.statusOnline : t.statusOffline}
                        </span>
                      </div>
                      <div className="tw-muted" style={{ fontSize: 12 }}>
                        最後在線：{lastSeenLabel}
                      </div>
                    </div>
                    <div style={{ display: "flex", gap: 8 }}>
                      <button
                        type="button"
                        className="tw-btn tw-btn-primary"
                        onClick={() => onRequestPairing(host.device_id)}
                      >
                        {t.requestPairing}
                      </button>
                      {onRemoveHost && (
                        <button
                          type="button"
                          className="tw-btn"
                          style={{ color: "#cf222e" }}
                          onClick={() => onRemoveHost(host.device_id)}
                        >
                          移除
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
