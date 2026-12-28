import { useState } from "react";
import type { Messages } from "../i18n/messages";
import type {
  DeviceRole,
  PlatformKind,
} from "../../../../packages/protocol/src/types";

export type AuthMode = "REGISTER" | "LOGIN";

interface SetupWizardProps {
  t: Messages;
  platform: PlatformKind;
  submitting?: boolean;
  onComplete: (params: {
    authMode: AuthMode;
    role: DeviceRole;
    email: string;
    password: string;
    deviceName: string;
  }) => void;
}

export function SetupWizard({
  t,
  platform,
  submitting = false,
  onComplete,
}: SetupWizardProps) {
  const [authMode, setAuthMode] = useState<AuthMode>("LOGIN");
  const [role, setRole] = useState<DeviceRole>("CONTROLLER");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [deviceName, setDeviceName] = useState(
    platform === "windows" ? "TPE-Win-01" : "SH-MacBook-01"
  );

  const hostAllowed = platform === "windows";
  const passwordMismatch =
    authMode === "REGISTER" &&
    confirmPassword.length > 0 &&
    password !== confirmPassword;
  const canSubmit =
    !submitting &&
    deviceName.trim().length > 0 &&
    email.trim().length > 0 &&
    password.length >= 8 &&
    (authMode === "LOGIN" || password === confirmPassword);

  return (
    <section className="tw-card">
      <h2 style={{ marginTop: 0 }}>{t.setupTitle}</h2>
      <p className="tw-muted" style={{ marginTop: 0 }}>
        目前偵測平台：
        <strong>{platform === "windows" ? t.platformWindows : t.platformMacos}</strong>
      </p>

      <div style={{ marginBottom: 16 }}>
        <strong style={{ display: "block", marginBottom: 8 }}>{t.stepRole}</strong>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
          <button
            type="button"
            className={`tw-btn ${role === "CONTROLLER" ? "tw-btn-primary" : ""}`}
            onClick={() => setRole("CONTROLLER")}
          >
            {t.roleController}
          </button>
          <button
            type="button"
            className={`tw-btn ${role === "HOST" ? "tw-btn-primary" : ""}`}
            disabled={!hostAllowed}
            onClick={() => setRole("HOST")}
            title={hostAllowed ? undefined : t.macHostDisabled}
          >
            {t.roleHost}
          </button>
        </div>
        {!hostAllowed && (
          <p className="tw-muted" style={{ marginTop: 6 }}>
            {t.macHostDisabled}
          </p>
        )}
      </div>

      <div style={{ marginBottom: 16 }}>
        <strong style={{ display: "block", marginBottom: 8 }}>
          {t.stepAccount}
        </strong>
        <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
          <button
            type="button"
            className={`tw-tab ${authMode === "LOGIN" ? "active" : ""}`}
            onClick={() => setAuthMode("LOGIN")}
          >
            登入現有帳號
          </button>
          <button
            type="button"
            className={`tw-tab ${authMode === "REGISTER" ? "active" : ""}`}
            onClick={() => setAuthMode("REGISTER")}
          >
            第一次使用：註冊新帳號
          </button>
        </div>

        <div style={{ display: "grid", gap: 10 }}>
          <label style={{ display: "block" }}>
            <span className="tw-muted">{t.emailLabel}</span>
            <input
              type="email"
              placeholder="name@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              style={{ display: "block", width: "100%", padding: 8, marginTop: 4 }}
            />
          </label>
          <label style={{ display: "block" }}>
            <span className="tw-muted">{t.passwordLabel}</span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              style={{ display: "block", width: "100%", padding: 8, marginTop: 4 }}
            />
          </label>
          {authMode === "REGISTER" && (
            <label style={{ display: "block" }}>
              <span className="tw-muted">確認密碼</span>
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                style={{ display: "block", width: "100%", padding: 8, marginTop: 4 }}
              />
              {passwordMismatch && (
                <span style={{ color: "#cf222e", fontSize: 12 }}>
                  兩次輸入的密碼不一致
                </span>
              )}
            </label>
          )}
        </div>
      </div>

      <div style={{ marginBottom: 16 }}>
        <strong style={{ display: "block", marginBottom: 6 }}>
          {t.stepDeviceName}
        </strong>
        <label style={{ display: "block" }}>
          <span className="tw-muted">{t.deviceNameLabel}</span>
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
        className="tw-btn tw-btn-primary"
        disabled={!canSubmit}
        onClick={() =>
          onComplete({
            authMode,
            role,
            email: email.trim(),
            password,
            deviceName: deviceName.trim(),
          })
        }
      >
        {submitting
          ? "連線處理中..."
          : authMode === "REGISTER"
            ? "註冊新帳號並產生金鑰"
            : "登入並產生金鑰"}
      </button>
    </section>
  );
}
