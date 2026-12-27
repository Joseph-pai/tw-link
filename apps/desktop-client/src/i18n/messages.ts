export type Locale = "zh-Hant" | "en";

export interface Messages {
  appTitle: string;
  appSubtitle: string;
  langSwitch: string;
  setupTitle: string;
  stepRole: string;
  stepAccount: string;
  stepDeviceName: string;
  roleController: string;
  roleHost: string;
  roleLockedHint: string;
  emailLabel: string;
  passwordLabel: string;
  deviceNameLabel: string;
  registerAndStart: string;
  platformWindows: string;
  platformMacos: string;
  macHostDisabled: string;
  statusOnline: string;
  statusOffline: string;
  peerOfflineWaiting: string;
  availableHosts: string;
  noAvailableHosts: string;
  requestPairing: string;
  currentPairing: string;
  pairingPendingHost: string;
  pairingPendingController: string;
  acceptPairing: string;
  rejectPairing: string;
  unbindButton: string;
  unbindConfirmOffline: string;
  revokeDevice: string;
  modeGateway: string;
  modeDesktop: string;
  connect: string;
  disconnect: string;
  beingControlledBanner: string;
  abortAllSessions: string;
  logout: string;
}

export const MESSAGES: Record<Locale, Messages> = {
  "zh-Hant": {
    appTitle: "TaiwanLink",
    appSubtitle: "上海－台北雙端遠端連線與台灣網路出口系統",
    langSwitch: "EN",
    setupTitle: "首次啟動設定精靈",
    stepRole: "1. 選擇設備角色",
    stepAccount: "2. 登入或建立帳號",
    stepDeviceName: "3. 設定設備名稱",
    roleController: "主控端（上海端）",
    roleHost: "受控端（台北 Windows）",
    roleLockedHint: "目前處於待確認或已配對狀態，必須先解綁才能切換角色。",
    emailLabel: "電子郵件",
    passwordLabel: "密碼（至少 8 碼）",
    deviceNameLabel: "設備名稱",
    registerAndStart: "產生金鑰並進入主畫面",
    platformWindows: "Windows",
    platformMacos: "macOS",
    macHostDisabled: "目前版本 macOS 僅支援主控端角色",
    statusOnline: "線上",
    statusOffline: "離線",
    peerOfflineWaiting: "對方離線（已配對，等待重連）",
    availableHosts: "可配對受控端清單",
    noAvailableHosts: "目前沒有可配對的受控端",
    requestPairing: "發起配對",
    currentPairing: "目前配對",
    pairingPendingHost: "收到配對請求，是否同意？",
    pairingPendingController: "等待台北受控端同意配對...",
    acceptPairing: "同意配對",
    rejectPairing: "拒絕",
    unbindButton: "手動解綁",
    unbindConfirmOffline: "對方目前離線。確認立即手動解綁並釋放 1:1 鎖定嗎？",
    revokeDevice: "撤銷設備",
    modeGateway: "台灣網路出口（WireGuard VPN）",
    modeDesktop: "遠端桌面（WebRTC）",
    connect: "連線",
    disconnect: "中斷連線",
    beingControlledBanner: "注意：台北端桌面目前正在被遠端控制",
    abortAllSessions: "一鍵中止所有工作階段",
    logout: "登出",
  },
  en: {
    appTitle: "TaiwanLink",
    appSubtitle: "Shanghai-Taipei Remote Desktop & Taiwan Egress Gateway",
    langSwitch: "繁中",
    setupTitle: "Initial Setup Wizard",
    stepRole: "1. Select Device Role",
    stepAccount: "2. Sign In or Register",
    stepDeviceName: "3. Device Name",
    roleController: "Controller (Shanghai)",
    roleHost: "Host (Taipei Windows)",
    roleLockedHint:
      "Role switching is locked while a pairing is PENDING or ACTIVE. Unbind first.",
    emailLabel: "Email",
    passwordLabel: "Password (min 8 chars)",
    deviceNameLabel: "Device Name",
    registerAndStart: "Generate Key & Continue",
    platformWindows: "Windows",
    platformMacos: "macOS",
    macHostDisabled: "macOS supports CONTROLLER role only in this release",
    statusOnline: "Online",
    statusOffline: "Offline",
    peerOfflineWaiting: "Peer Offline (Paired, Waiting to Reconnect)",
    availableHosts: "Available Hosts",
    noAvailableHosts: "No available hosts to pair",
    requestPairing: "Request Pairing",
    currentPairing: "Current Pairing",
    pairingPendingHost: "Incoming pairing request. Accept?",
    pairingPendingController: "Waiting for host approval...",
    acceptPairing: "Accept",
    rejectPairing: "Reject",
    unbindButton: "Unbind",
    unbindConfirmOffline:
      "Peer is offline. Unbind now and release the 1:1 lock?",
    revokeDevice: "Revoke Device",
    modeGateway: "Taiwan Egress (WireGuard VPN)",
    modeDesktop: "Remote Desktop (WebRTC)",
    connect: "Connect",
    disconnect: "Disconnect",
    beingControlledBanner:
      "Warning: This Taipei desktop is currently being controlled remotely",
    abortAllSessions: "Abort All Sessions",
    logout: "Sign Out",
  },
};
