import type { PlatformKind } from "../../../../packages/protocol/src/types.ts";

export type DependencyStatus = "BUNDLED" | "PERMISSION_REQUIRED" | "OPTIONAL_BUILTIN";

export interface BundledDependencyItem {
  id: string;
  name: string;
  purposeZh: string;
  purposeEn: string;
  status: DependencyStatus;
  bundledInInstaller: boolean;
  userActionZh: string;
  userActionEn: string;
}

/**
 * Describes required runtime components and how they are delivered inside
 * the macOS .dmg and Windows .exe installers so users do not need to manually
 * download third-party tools.
 */
export function getPlatformDependencies(
  platform: PlatformKind
): BundledDependencyItem[] {
  if (platform === "windows") {
    return [
      {
        id: "webview2",
        name: "Microsoft Edge WebView2 Runtime",
        purposeZh: "顯示應用程式介面與原生 WebRTC 遠端桌面影像",
        purposeEn: "Renders app UI and native WebRTC remote desktop video",
        status: "BUNDLED",
        bundledInInstaller: true,
        userActionZh: "已內建於 .exe 安裝程式（自動偵測並引導安裝，無須手動下載）",
        userActionEn: "Included via NSIS embedBootstrapper; installed automatically",
      },
      {
        id: "wintun",
        name: "WireGuard / Wintun 虛擬網卡元件",
        purposeZh: "建立加密台灣網路出口隧道（支援全流量／分流與回滾）",
        purposeEn: "Creates encrypted Taiwan egress VPN interface",
        status: "PERMISSION_REQUIRED",
        bundledInInstaller: true,
        userActionZh: "隨安裝檔打包；首次啟用時請允許 Windows 管理員（UAC）授權",
        userActionEn: "Bundled with installer; approve Windows UAC prompt on first use",
      },
      {
        id: "host-service",
        name: "TaiwanLink Windows 背景服務",
        purposeZh: "提供台北端 DXGI 畫面擷取、NAT 備份復原與開機待命",
        purposeEn: "Provides DXGI capture, NAT backup/rollback, and startup standby",
        status: "PERMISSION_REQUIRED",
        bundledInInstaller: true,
        userActionZh: "安裝時自動註冊，並於防火牆提示時點選「允許存取」",
        userActionEn: "Registered during install; allow Windows Firewall prompt",
      },
      {
        id: "smartscreen",
        name: "Windows SmartScreen 首次啟動提示",
        purposeZh: "GitHub 測試版尚未加入付費程式碼簽章時之系統安全提醒",
        purposeEn: "OS warning for unsigned GitHub Actions test builds",
        status: "OPTIONAL_BUILTIN",
        bundledInInstaller: true,
        userActionZh: "若出現提示，點選「其他資訊」→「仍要執行」即可啟動測試版",
        userActionEn: "Click 'More info' -> 'Run anyway' for unsigned test builds",
      },
    ];
  }

  return [
    {
      id: "wkwebview",
      name: "macOS 系統 WKWebView",
      purposeZh: "顯示應用程式介面與原生 WebRTC 遠端桌面視訊",
      purposeEn: "Renders app UI and native WebRTC video stream",
      status: "BUNDLED",
      bundledInInstaller: true,
      userActionZh: "macOS 12+ 系統內建，無須任何額外下載",
      userActionEn: "Built into macOS 12+; no download required",
    },
    {
      id: "wg-helper",
      name: "WireGuard 虛擬介面與系統路由授權",
      purposeZh: "建立上海端加密隧道並導向台北台灣出口 IP",
      purposeEn: "Creates encrypted Shanghai tunnel to Taipei egress IP",
      status: "PERMISSION_REQUIRED",
      bundledInInstaller: true,
      userActionZh: "免裝第三方軟體；首次連線 VPN 時請輸入 Mac 管理員密碼允許網路設定",
      userActionEn: "No 3rd-party app needed; approve macOS admin/VPN prompt on first connect",
    },
    {
      id: "gatekeeper",
      name: "macOS Gatekeeper 首次開啟提醒",
      purposeZh: "GitHub 測試版 .dmg 未經 Apple 公證時的系統阻擋提示",
      purposeEn: "OS prompt for unnotarized test .dmg builds",
      status: "OPTIONAL_BUILTIN",
      bundledInInstaller: true,
      userActionZh: "首次開啟請對 TaiwanLink 圖示按右鍵 →「打開」，或在「系統設定 → 隱私權與安全性」允許",
      userActionEn: "Right-click TaiwanLink -> Open, or allow in Privacy & Security settings",
    },
  ];
}
