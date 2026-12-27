import { useState } from "react";
import { MESSAGES } from "./i18n/messages";
import type { Locale } from "./i18n/messages";
import { ControllerHome } from "./pages/ControllerHome";
import { HostHome } from "./pages/HostHome";
import { SetupWizard } from "./pages/SetupWizard";
import {
  applyHostAbortAll,
  applyManualUnbind,
  createInitialDesktopState,
} from "./state/app-state";
import type { DesktopAppState } from "./state/app-state";
import type { PlatformKind } from "../../../packages/protocol/src/types";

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

  const t = MESSAGES[locale];
  const platform = detectPlatform();

  return (
    <main
      style={{
        fontFamily: "system-ui, -apple-system, sans-serif",
        maxWidth: 760,
        margin: "36px auto",
        padding: "0 24px",
        lineHeight: 1.6,
      }}
    >
      <header
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 20,
        }}
      >
        <div>
          <h1 style={{ margin: 0 }}>{t.appTitle}</h1>
          <p style={{ margin: "4px 0 0", color: "#57606a" }}>{t.appSubtitle}</p>
        </div>
        <button
          type="button"
          onClick={() => setLocale((prev) => (prev === "zh-Hant" ? "en" : "zh-Hant"))}
          style={{ padding: "6px 12px", borderRadius: 6, border: "1px solid #d0d7de" }}
        >
          {t.langSwitch}
        </button>
      </header>

      {!state.localDevice ? (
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
      ) : state.localDevice.role === "CONTROLLER" ? (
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
          onUnbind={() => setState((prev) => applyManualUnbind(prev))}
          onConnect={(mode) =>
            setState((prev) => ({
              ...prev,
              connectionState: "CONNECTING",
              activeMode: mode,
            }))
          }
          onDisconnect={() =>
            setState((prev) => ({
              ...prev,
              connectionState: "DISCONNECTED",
              activeMode: null,
            }))
          }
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
          onRejectPairing={() => setState((prev) => applyManualUnbind(prev))}
          onAbortAll={() => setState((prev) => applyHostAbortAll(prev))}
          onUnbind={() => setState((prev) => applyManualUnbind(prev))}
          onRevoke={() => setState(() => createInitialDesktopState())}
        />
      )}
    </main>
  );
}
