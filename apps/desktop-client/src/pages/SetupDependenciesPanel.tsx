import { getPlatformDependencies } from "../services/dependency-check";
import type { PlatformKind } from "../../../../packages/protocol/src/types";

interface SetupDependenciesPanelProps {
  platform: PlatformKind;
}

export function SetupDependenciesPanel({ platform }: SetupDependenciesPanelProps) {
  const deps = getPlatformDependencies(platform);

  return (
    <section className="tw-card">
      <h2>
        安裝元件與環境檢查（{platform === "windows" ? "Windows .exe" : "macOS .dmg"}）
      </h2>
      <p className="tw-muted" style={{ marginTop: 0 }}>
        所有必要元件皆規劃直接打包進安裝程式或使用系統內建元件，不需用戶自行前往第三方網站下載。
      </p>

      <div className="tw-dep-list">
        {deps.map((item) => (
          <div key={item.id} className="tw-dep-item">
            <div className="tw-dep-head">
              <strong>{item.name}</strong>
              <span
                className={
                  item.status === "BUNDLED"
                    ? "tw-badge tw-badge-ok"
                    : "tw-badge tw-badge-warn"
                }
              >
                {item.status === "BUNDLED"
                  ? "已內建免安裝"
                  : item.status === "PERMISSION_REQUIRED"
                    ? "已打包 · 需系統授權"
                    : "首次開啟引導"}
              </span>
            </div>
            <div className="tw-muted">{item.purposeZh}</div>
            <div style={{ fontSize: 13 }}>{item.userActionZh}</div>
          </div>
        ))}
      </div>
    </section>
  );
}
