import type { PlatformKind } from "../../../../packages/protocol/src/types";

interface OnboardingGuideProps {
  platform: PlatformKind;
  onDismiss?: () => void;
}

export function OnboardingGuide({ platform, onDismiss }: OnboardingGuideProps) {
  const isWindows = platform === "windows";

  return (
    <section className="tw-card" style={{ marginBottom: 16 }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <div>
          <h2>快速上手使用導引（{isWindows ? "台北／上海 Windows" : "上海 macOS"}）</h2>
          <p className="tw-muted" style={{ margin: 0 }}>
            免手動下載第三方軟體，依照以下 4 步即可完成安全配對與連線測試。
          </p>
        </div>
        {onDismiss && (
          <button type="button" className="tw-btn" onClick={onDismiss}>
            收起導引
          </button>
        )}
      </div>

      <div className="tw-steps">
        <div className="tw-step">
          <span className="tw-step-num">1</span>
          <div style={{ fontWeight: 600 }}>確認安裝與授權</div>
          <div className="tw-muted">
            {isWindows
              ? "WebView2 與虛擬網卡元件已內建於 .exe；首次啟動若出現 SmartScreen 提示請選「仍要執行」，並允許 UAC 與防火牆。"
              : "macOS 內建 WKWebView 免額外安裝；首次開啟 .dmg 請右鍵「打開」，並於第一次啟動 VPN 時輸入密碼授權網路設定。"}
          </div>
        </div>

        <div className="tw-step">
          <span className="tw-step-num">2</span>
          <div style={{ fontWeight: 600 }}>選擇角色並登入</div>
          <div className="tw-muted">
            上海端請選「主控端 (CONTROLLER)」，台北端 Windows 請選「受控端 (HOST)」。設備私鑰僅存於本機安全區。
          </div>
        </div>

        <div className="tw-step">
          <span className="tw-step-num">3</span>
          <div style={{ fontWeight: 600 }}>1 對 1 同意配對</div>
          <div className="tw-muted">
            上海端選擇台北受控端發起請求，台北端點擊「同意配對」後才會鎖定。<strong>斷線會自動重連，唯有手動解綁才釋放。</strong>
          </div>
        </div>

        <div className="tw-step">
          <span className="tw-step-num">4</span>
          <div style={{ fontWeight: 600 }}>啟動遠端桌面或網路出口</div>
          <div className="tw-muted">
            可獨立啟用「遠端桌面 (WebRTC)」或「台灣網路出口 (WireGuard VPN)」。台北端可隨時點擊「一鍵中止」。
          </div>
        </div>
      </div>
    </section>
  );
}
