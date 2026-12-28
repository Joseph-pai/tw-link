import { useState } from "react";
import { MESSAGES } from "./i18n/messages";
import type { Locale } from "./i18n/messages";
import { ControllerHome } from "./pages/ControllerHome";
import { HostHome } from "./pages/HostHome";
import { NetworkDiagnosticsPage } from "./pages/NetworkDiagnosticsPage";
import { OnboardingGuide } from "./pages/OnboardingGuide";
import { RemoteDesktopViewer } from "./pages/RemoteDesktopViewer";
import { ServerConfigBar } from "./pages/ServerConfigBar";
import { SetupDependenciesPanel } from "./pages/SetupDependenciesPanel";
import { SetupWizard } from "./pages/SetupWizard";
import {
  buildFullTunnelConfig,
  recoverKillSwitchNetwork,
  updateKillSwitchState,
} from "./services/gateway-config";
import {
  createIdleDesktopViewer,
  startViewerSession,
} from "./services/webrtc-protocol";
import type { DesktopSessionSnapshot } from "./services/webrtc-protocol";
import {
  applyHostAbortAll,
  applyManualUnbind,
  createInitialDesktopState,
} from "./state/app-state";
import type { DesktopAppState } from "./state/app-state";
import type { PlatformKind } from "../../../packages/protocol/src/types";

type ActiveTab = "HOME" | "DESKTOP" | "DIAGNOSTICS" | "DEPENDENCIES";

export function detectPlatform(): PlatformKind {
  if (typeof navigator === "undefined") {
    return "macos";
  }
  const ua = navigator.userAgent.toLowerCase();
  return ua.includes("win") ? "windows" : "macos";
}

export function getSupportedRoles(platform: PlatformKind | "unknown"): string[] {
  if (platform === "windows") {
    return ["主控端 (CONTROLLER)", "受控端 (HOST)"];
  }
  if (platform === "macos") {
    return ["主控端 (CONTROLLER)"];
  }
  return [];
}

export function App() {
  const [locale, setLocale] = useState<Locale>("zh-Hant");
  const [state, setState] = useState<DesktopAppState>(() =>
    createInitialDesktopState()
  );
  const [showGuide, setShowGuide] = useState(true);
  const [serverUrl, setServerUrl] = useState("");
  const [activeTab, setActiveTab] = useState<ActiveTab>("HOME");
  const [desktopSnapshot, setDesktopSnapshot] = useState<DesktopSessionSnapshot>(
    () => createIdleDesktopViewer()
  );
  const [gatewayConfig] = useState(() => buildFullTunnelConfig());
  const [killSwitch, setKillSwitch] = useState(() =>
    updateKillSwitchState(false, false)
  );

  const t = MESSAGES[locale];
  const platform = detectPlatform();

  return (
    <main className="tw-shell">
      <header className="tw-header">
        <div className="tw-brand">
          <div className="tw-logo">TW</div>
          <div>
            <h1 className="tw-title">{t.appTitle}</h1>
            <p className="tw-subtitle">{t.appSubtitle}</p>
          </div>
        </div>
        <div className="tw-actions">
          <button
            type="button"
            className="tw-btn"
            onClick={() => setShowGuide((prev) => !prev)}
          >
            {showGuide ? "隱藏導引" : "使用導引"}
          </button>
          <button
            type="button"
            className="tw-btn"
            onClick={() =>
              setLocale((prev) => (prev === "zh-Hant" ? "en" : "zh-Hant"))
            }
          >
            {t.langSwitch}
          </button>
        </div>
      </header>

      {showGuide && (
        <OnboardingGuide
          platform={platform}
          onDismiss={() => setShowGuide(false)}
        />
      )}

      <ServerConfigBar serverUrl={serverUrl} onSave={setServerUrl} />

      {!state.localDevice ? (
        <div style={{ display: "grid", gap: 16 }}>
          <SetupWizard
            t={t}
            platform={platform}
            onComplete={({ role, deviceName }) =>
              setState((prev) => ({
                ...prev,
                initialized: true,
                localDevice: {
                  deviceId: "local-pending-registration",
                  deviceName,
                  platform,
                  role,
                  publicKey: "generated-on-device",
                  presence: "ONLINE",
                },
              }))
            }
          />
          <SetupDependenciesPanel platform={platform} />
        </div>
      ) : (
        <>
          <nav className="tw-tabs" aria-label="主要功能選單">
            <button
              type="button"
              className={`tw-tab ${activeTab === "HOME" ? "active" : ""}`}
              onClick={() => setActiveTab("HOME")}
            >
              連線與配對總覽
            </button>
            <button
              type="button"
              className={`tw-tab ${activeTab === "DESKTOP" ? "active" : ""}`}
              onClick={() => setActiveTab("DESKTOP")}
            >
              遠端桌面預覽
            </button>
            <button
              type="button"
              className={`tw-tab ${activeTab === "DIAGNOSTICS" ? "active" : ""}`}
              onClick={() => setActiveTab("DIAGNOSTICS")}
            >
              網路與連線診斷
            </button>
            <button
              type="button"
              className={`tw-tab ${activeTab === "DEPENDENCIES" ? "active" : ""}`}
              onClick={() => setActiveTab("DEPENDENCIES")}
            >
              安裝元件與授權
            </button>
          </nav>

          {activeTab === "HOME" &&
            (state.localDevice.role === "CONTROLLER" ? (
              <ControllerHome
                t={t}
                state={state}
                onRequestPairing={(hostDeviceId) =>
                  setState((prev) => ({
                    ...prev,
                    connectionState: "PAIRING",
                    currentPairing: {
                      id: `pending-${hostDeviceId}`,
                      controller_device_id: prev.localDevice?.deviceId ?? "",
                      host_device_id: hostDeviceId,
                      status: "PENDING",
                      created_by: prev.localDevice?.deviceId ?? "",
                      created_at: new Date().toISOString(),
                      activated_at: null,
                      unbound_at: null,
                      end_reason: null,
                    },
                  }))
                }
                onUnbind={() => {
                  setState((prev) => applyManualUnbind(prev));
                  setDesktopSnapshot(createIdleDesktopViewer());
                }}
                onConnect={(mode) => {
                  setState((prev) => ({
                    ...prev,
                    connectionState: "CONNECTING",
                    activeMode: mode,
                  }));
                  if (mode === "DESKTOP" && state.currentPairing) {
                    setDesktopSnapshot(
                      startViewerSession(
                        state.currentPairing.id,
                        "pending-session",
                        "pending-token"
                      )
                    );
                    setActiveTab("DESKTOP");
                  }
                }}
                onDisconnect={() => {
                  setState((prev) => ({
                    ...prev,
                    connectionState: "DISCONNECTED",
                    activeMode: null,
                  }));
                  setDesktopSnapshot(createIdleDesktopViewer());
                }}
              />
            ) : (
              <HostHome
                t={t}
                state={state}
                onAcceptPairing={() =>
                  setState((prev) =>
                    prev.currentPairing
                      ? {
                          ...prev,
                          currentPairing: {
                            ...prev.currentPairing,
                            status: "ACTIVE",
                            activated_at: new Date().toISOString(),
                          },
                        }
                      : prev
                  )
                }
                onRejectPairing={() =>
                  setState((prev) => applyManualUnbind(prev))
                }
                onAbortAll={() => setState((prev) => applyHostAbortAll(prev))}
                onUnbind={() => setState((prev) => applyManualUnbind(prev))}
                onRevoke={() => setState(() => createInitialDesktopState())}
              />
            ))}

          {activeTab === "DESKTOP" && (
            <RemoteDesktopViewer
              snapshot={desktopSnapshot}
              onPresetChange={(preset) =>
                setDesktopSnapshot((prev) => ({ ...prev, preset }))
              }
              onDisconnect={() => {
                setDesktopSnapshot(createIdleDesktopViewer());
                setActiveTab("HOME");
              }}
            />
          )}

          {activeTab === "DIAGNOSTICS" && (
            <NetworkDiagnosticsPage
              config={gatewayConfig}
              killSwitch={killSwitch}
              transportPath={null}
              exitIp={null}
              dnsLeakStatus="PENDING"
              windowsNatHealthy={false}
              onRecoverNetwork={() => setKillSwitch(recoverKillSwitchNetwork())}
            />
          )}

          {activeTab === "DEPENDENCIES" && (
            <SetupDependenciesPanel platform={platform} />
          )}
        </>
      )}
    </main>
  );
}
