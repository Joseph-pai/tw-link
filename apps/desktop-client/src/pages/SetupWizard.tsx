import { useState } from "react";
import type { Messages } from "../i18n/messages";
import type {
  DeviceRole,
  PlatformKind,
} from "../../../../packages/protocol/src/types";

interface SetupWizardProps {
  t: Messages;
  platform: PlatformKind;
  onComplete: (params: {
    role: DeviceRole;
    email: string;
    password: string;
    deviceName: string;
  }) => void;
}

export function SetupWizard({ t, platform, onComplete }: SetupWizardProps) {
  const [role, setRole] = useState<DeviceRole>("CONTROLLER");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [deviceName, setDeviceName] = useState(
    platform === "windows" ? "TPE-Win-01" : "SH-MacBook-01"
  );

  const hostAllowed = platform === "windows";

  return (
    <section
      style={{
        border: "1px solid #d0d7de",
        borderRadius: 10,
        padding: 20,
      }}
    >
      <h2 style={{ marginTop: 0 }}>{t.setupTitle}</h2>
      <p>
        {t.platformWindows} / {t.platformMacos}:{" "}
        <strong>{platform === "windows" ? t.platformWindows : t.platformMacos}</strong>
      </p>

      <div style={{ marginBottom: 16 }}>
        <strong>{t.stepRole}</strong>
        <div style={{ display: "flex", gap: 12, marginTop: 8 }}>
          <button
            type="button"
            onClick={() => setRole("CONTROLLER")}
            style={{
              padding: "8px 14px",
              fontWeight: role === "CONTROLLER" ? 700 : 400,
              border:
                role === "CONTROLLER"
                  ? "2px solid #0969da"
                  : "1px solid #d0d7de",
              borderRadius: 6,
            }}
          >
            {t.roleController}
          </button>
          <button
            type="button"
            disabled={!hostAllowed}
            onClick={() => setRole("HOST")}
            title={hostAllowed ? undefined : t.macHostDisabled}
            style={{
              padding: "8px 14px",
              fontWeight: role === "HOST" ? 700 : 400,
              border:
                role === "HOST" ? "2px solid #0969da" : "1px solid #d0d7de",
              borderRadius: 6,
              opacity: hostAllowed ? 1 : 0.5,
            }}
          >
            {t.roleHost}
          </button>
        </div>
        {!hostAllowed && (
          <p style={{ fontSize: 13, color: "#57606a", marginTop: 6 }}>
            {t.macHostDisabled}
          </p>
        )}
      </div>

      <div style={{ marginBottom: 16 }}>
        <strong>{t.stepAccount}</strong>
        <div style={{ display: "grid", gap: 8, marginTop: 8 }}>
          <label>
            {t.emailLabel}
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              style={{ display: "block", width: "100%", padding: 8, marginTop: 4 }}
            />
          </label>
          <label>
            {t.passwordLabel}
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              style={{ display: "block", width: "100%", padding: 8, marginTop: 4 }}
            />
          </label>
        </div>
      </div>

      <div style={{ marginBottom: 16 }}>
        <strong style={{ display: "block", marginBottom: 6 }}>
          {t.stepDeviceName}
        </strong>
        <label style={{ display: "block" }}>
          <span style={{ fontSize: 13, color: "#57606a" }}>
            {t.deviceNameLabel}
          </span>
          <input
            type="text"
            value={deviceName}
            onChange={(e) => setDeviceName(e.target.value)}
            style={{ display: "block", width: "100%", padding: 8, marginTop: 4 }}
          />
        </label>
      </div>

      <button
        type="button"
        disabled={!deviceName.trim() || !email.trim() || password.length < 8}
        onClick={() =>
          onComplete({
            role,
            email: email.trim(),
            password,
            deviceName: deviceName.trim(),
          })
        }
        style={{
          padding: "10px 16px",
          background: "#0969da",
          color: "#fff",
          border: "none",
          borderRadius: 6,
          cursor: "pointer",
        }}
      >
        {t.registerAndStart}
      </button>
    </section>
  );
}
