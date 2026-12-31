import { useEffect, useMemo, useRef, useState } from "react";
import appIcon from "./assets/twlink.png";
import { MESSAGES } from "./i18n/messages";
import type { Locale } from "./i18n/messages";
import { ControllerHome } from "./pages/ControllerHome";
import { ConnectionLogPanel } from "./pages/ConnectionLogPanel";
import { HostHome } from "./pages/HostHome";
import { NetworkDiagnosticsPage } from "./pages/NetworkDiagnosticsPage";
import { OnboardingGuide } from "./pages/OnboardingGuide";
import { RemoteDesktopViewer } from "./pages/RemoteDesktopViewer";
import { ServerConfigBar } from "./pages/ServerConfigBar";
import { SetupDependenciesPanel } from "./pages/SetupDependenciesPanel";
import { SetupWizard } from "./pages/SetupWizard";
import type { AuthMode } from "./pages/SetupWizard";
import { startBackgroundInterval } from "./services/background-timer";
import { connLogger } from "./services/connection-logger";
import { ControlPlaneApiClient } from "./services/api-client";
import {
  extractExitIpFromResponse,
  formatHeartbeatAge,
  isDeviceActuallyOnline,
  isProxyHttpRequest,
  isProxyHttpResponse,
  isProxyTunnelPacket,
} from "./services/egress-proxy";
import type { EgressMode, ProxyHttpResponse } from "./services/egress-proxy";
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
import { PollingSignalingClient } from "./services/polling-signaling";
import {
  invokeDrainHostTx,
  invokeDrainProxyTx,
  invokeFetchEgressUrl,
  invokeHostTcpClose,
  invokeHostTcpOpen,
  invokeHostTcpWrite,
  invokeProxyCloseStream,
  invokeProxyPushData,
  invokeProxyStreamOpened,
  invokeRemoteInputInjection,
  invokeStartLocalProxy,
  invokeStopLocalProxy,
} from "./services/tauri-bridge";
import {
  DEFAULT_STUN_ICE_SERVERS,
  WebRtcPollingBridge,
} from "./services/webrtc-session";
import type { WebRtcDiagnostics } from "./services/webrtc-session";
import {
  applyHostAbortAll,
  applyManualUnbind,
  createInitialDesktopState,
} from "./state/app-state";
import type { DesktopAppState, LocalDeviceProfile } from "./state/app-state";
import type {
  Pairing,
  PlatformKind,
  Session,
} from "../../../packages/protocol/src/types";

type ActiveTab = "HOME" | "DESKTOP" | "DIAGNOSTICS" | "DEPENDENCIES";

const STORAGE_KEYS = {
  serverUrl: "twlink.serverUrl",
  accessToken: "twlink.accessToken",
  localDevice: "twlink.localDevice",
  desktopSharingAllowed: "twlink.desktopSharingAllowed",
};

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

function loadStoredDevice(): LocalDeviceProfile | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.localDevice);
    return raw ? (JSON.parse(raw) as LocalDeviceProfile) : null;
  } catch {
    return null;
  }
}

function generateLocalPublicKeyPlaceholder(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function App() {
  const [locale, setLocale] = useState<Locale>("zh-Hant");
  const [serverUrl, setServerUrl] = useState<string>(() =>
    localStorage.getItem(STORAGE_KEYS.serverUrl) ?? ""
  );
  const [accessToken, setAccessToken] = useState<string | null>(() =>
    localStorage.getItem(STORAGE_KEYS.accessToken)
  );
  const [state, setState] = useState<DesktopAppState>(() => {
    const saved = loadStoredDevice();
    const savedAllow = localStorage.getItem(STORAGE_KEYS.desktopSharingAllowed);
    return {
      ...createInitialDesktopState(),
      initialized: Boolean(saved),
      localDevice: saved,
      desktopSharingAllowed: savedAllow === null ? true : savedAllow === "true",
    };
  });
  const autoStartedDesktopSessionRef = useRef<string | null>(null);
  const autoStartedGatewaySessionRef = useRef<string | null>(null);
  const streamChainsRef = useRef<Map<string, Promise<void>>>(new Map());
  const activeBridgeRef = useRef<WebRtcPollingBridge | null>(null);
  const hostRestartTimerRef = useRef<number | null>(null);
  const hostDisconnectTimerRef = useRef<number | null>(null);
  const hostRestartAttemptsRef = useRef<number>(0);
  const localShareStreamRef = useRef<MediaStream | null>(null);
  const lastPairingIdRef = useRef<string | null>(null);
  const desktopAnswerTimerRef = useRef<number | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveTab>("HOME");
  const [desktopSnapshot, setDesktopSnapshot] = useState<DesktopSessionSnapshot>(
    () => createIdleDesktopViewer()
  );
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [localShareStream, setLocalShareStream] = useState<MediaStream | null>(null);
  const [rtcConnectionState, setRtcConnectionState] = useState<string | null>(null);
  const [dataChannelState, setDataChannelState] = useState<string | null>(null);
  const [rtcBridge, setRtcBridge] = useState<WebRtcPollingBridge | null>(null);
  const [rtcDiagnostics, setRtcDiagnostics] = useState<WebRtcDiagnostics | null>(null);
  const [egressMode, setEgressMode] = useState<EgressMode>("WEBRTC_PROXY");
  const [proxyExitIp, setProxyExitIp] = useState<string | null>(null);
  const [proxyLastResponse, setProxyLastResponse] =
    useState<ProxyHttpResponse | null>(null);
  const [proxyBusy, setProxyBusy] = useState(false);
  const [localProxyPort, setLocalProxyPort] = useState(10808);
  const [localProxyRunning, setLocalProxyRunning] = useState(false);
  const [testingConnection, setTestingConnection] = useState(false);
  // Default to "all" so direct P2P and TURN relay race together (matches working Remote Desktop).
  const [forceRelayMode, setForceRelayMode] = useState(false);
  const [gatewayConfig, setGatewayConfig] = useState(() => buildFullTunnelConfig());
  const [detectedExitIp, setDetectedExitIp] = useState<string | null>(null);
  const [killSwitch, setKillSwitch] = useState(() =>
    updateKillSwitchState(false, false)
  );

  const t = MESSAGES[locale];
  const platform = detectPlatform();

  const api = useMemo(() => {
    if (!serverUrl) return null;
    return new ControlPlaneApiClient({
      baseUrl: serverUrl,
      getToken: () => accessToken,
    });
  }, [serverUrl, accessToken]);

  const saveServerUrl = (nextUrl: string, silent = false) => {
    const trimmed = nextUrl.trim().replace(/\/$/, "");
    const normalized =
      trimmed && !/^https?:\/\//i.test(trimmed) ? `https://${trimmed}` : trimmed;
    setServerUrl(normalized);
    localStorage.setItem(STORAGE_KEYS.serverUrl, normalized);
    if (!silent) {
      setErrorNotice(null);
      setStatusNotice(normalized ? `已設定信令伺服器：${normalized}` : null);
    }
  };

  // On-demand single-API sync (replaces aggressive 3s polling to save Netlify quota).
  // - Uses merged POST /heartbeat (returns pairing, active_sessions, peer_device, available_hosts).
  // - Host writes a low-frequency heartbeat every 2 minutes (120s).
  // - Controller syncs on startup, tab switch to HOME, pairing/unbind, connect, or "連線測試".
  // - Marks device OFFLINE on window close / logout.
  const runHeartbeatSync = async (source = "manual") => {
    if (!serverUrl || !accessToken || !state.localDevice) return null;
    const localDevice = state.localDevice;
    try {
      const hb = await fetch(
        `${serverUrl}/api/devices/${encodeURIComponent(localDevice.deviceId)}/heartbeat`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${accessToken}`,
          },
        }
      );
      if (!hb.ok) return null;
      const hbData = (await hb.json()) as {
        pairing: Pairing | null;
        active_sessions?: Session[];
        peer_device?: DesktopAppState["peerDevice"];
        available_hosts?: DesktopAppState["availableHosts"];
      };
      const activeSessions = Array.isArray(hbData.active_sessions)
        ? hbData.active_sessions
        : [];
      const peerDevice = hbData.peer_device ?? null;
      const availableHosts = Array.isArray(hbData.available_hosts)
        ? hbData.available_hosts
        : [];

      const nextPairingId = hbData.pairing?.id ?? null;
      if (lastPairingIdRef.current !== null && lastPairingIdRef.current !== nextPairingId) {
        connLogger.warn(
          "SYSTEM",
          `配對已變更 (${lastPairingIdRef.current.slice(0, 8)} → ${nextPairingId?.slice(0, 8) ?? "null"})，重置舊的 WebRTC 橋接`
        );
        stopAllRtcAndShare();
        autoStartedDesktopSessionRef.current = null;
        autoStartedGatewaySessionRef.current = null;
      }
      lastPairingIdRef.current = nextPairingId;

      setState((prev) => {
        if (
          prev.currentPairing?.status === "PENDING" &&
          hbData.pairing?.status === "ACTIVE"
        ) {
          setStatusNotice("配對成功！對方已同意連線，現在可啟動遠端桌面或網路出口。");
        }
        return {
          ...prev,
          currentPairing: hbData.pairing,
          peerDevice: hbData.pairing ? (peerDevice ?? prev.peerDevice) : null,
          availableHosts: hbData.pairing ? [] : availableHosts,
          activeSessions,
        };
      });
      if (source !== "host-bg") {
        connLogger.info("HEARTBEAT", `狀態已同步 (${source})`);
      }
      return { pairing: hbData.pairing, activeSessions, peerDevice };
    } catch (err) {
      connLogger.warn("HEARTBEAT", `狀態同步失敗 (${source})`, err);
      return null;
    }
  };

  useEffect(() => {
    if (!api || !accessToken || !state.localDevice) return;
    const localDevice = state.localDevice;
    let cancelled = false;

    const initialSync = async () => {
      if (!cancelled) await runHeartbeatSync("startup");
    };
    void initialSync();

    // Only HOST runs a low-frequency 2-minute heartbeat to keep DB presence fresh.
    // Controller uses on-demand checks (0 idle Netlify calls).
    const stopTimer =
      localDevice.role === "HOST"
        ? startBackgroundInterval(() => {
            if (!cancelled) void runHeartbeatSync("host-bg");
          }, 120_000)
        : () => {};

    const onBeforeUnload = () => {
      try {
        void fetch(
          `${serverUrl}/api/devices/${encodeURIComponent(localDevice.deviceId)}/offline`,
          {
            method: "POST",
            headers: {
              "content-type": "application/json",
              authorization: `Bearer ${accessToken}`,
            },
            keepalive: true,
          }
        );
      } catch {
        // Best-effort offline beacon.
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);

    return () => {
      cancelled = true;
      stopTimer();
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [api, accessToken, serverUrl, state.localDevice?.deviceId, state.localDevice?.role]);

  const handleSetupComplete = async (params: {
    authMode: AuthMode;
    role: "UNASSIGNED" | "CONTROLLER" | "HOST";
    email: string;
    password: string;
    deviceName: string;
  }) => {
    setErrorNotice(null);
    setStatusNotice(null);

    if (!serverUrl || !api) {
      setErrorNotice("請先在上方貼上您的 Netlify 信令伺服器網址（https://...netlify.app）再註冊或登入。");
      return;
    }

    setSubmitting(true);
    try {
      let token = "";
      if (params.authMode === "REGISTER") {
        const reg = await api.register(params.email, params.password);
        token = reg.access_token;
      } else {
        const login = await api.login(params.email, params.password);
        token = login.access_token;
      }

      const authedApi = new ControlPlaneApiClient({
        baseUrl: serverUrl,
        getToken: () => token,
      });

      const deviceRes = await authedApi.registerDevice({
        device_name: params.deviceName,
        platform,
        role: params.role,
        public_key: generateLocalPublicKeyPlaceholder(),
      });

      const profile: LocalDeviceProfile = {
        deviceId: deviceRes.device.device_id,
        deviceName: deviceRes.device.device_name,
        platform: deviceRes.device.platform,
        role: deviceRes.device.role,
        publicKey: "stored-on-device",
        presence: "ONLINE",
      };

      localStorage.setItem(STORAGE_KEYS.accessToken, token);
      localStorage.setItem(STORAGE_KEYS.localDevice, JSON.stringify(profile));
      setAccessToken(token);
      setState((prev) => ({
        ...prev,
        initialized: true,
        localDevice: profile,
      }));
      setStatusNotice(
        params.authMode === "REGISTER"
          ? `註冊成功！已建立帳號並登記設備：${profile.deviceName}`
          : `登入成功！已登記設備：${profile.deviceName}`
      );
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === "EMAIL_EXISTS") {
        setErrorNotice("此 Email 已經註冊過了，請切換到「登入現有帳號」直接登入。");
      } else if (code === "INVALID_CREDENTIALS") {
        setErrorNotice("帳號不存在或密碼錯誤。若第一次使用，請切換到「第一次使用：註冊新帳號」。");
      } else {
        setErrorNotice(err instanceof Error ? err.message : "連線或驗證失敗");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleIncomingDataChannelMessage = (
    raw: string,
    bridgeRef: WebRtcPollingBridge
  ) => {
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = null;
    }

    // Host side: execute authorized public HTTP GET egress test and reply over DataChannel.
    if (isProxyHttpRequest(parsed)) {
      const startedAt = Date.now();
      void invokeFetchEgressUrl(parsed.url)
        .then((result) => {
          const elapsedMs = Date.now() - startedAt;
          if (result === null) {
            bridgeRef.sendControlMessage({
              type: "proxy_http_response",
              id: parsed.id,
              ok: false,
              error: "此環境不支援原生 proxy fetch（請於台北 Windows .exe 執行）",
              elapsedMs,
            });
            return;
          }
          const marker = "\n__TWLINK_STATUS__:";
          const idx = result.lastIndexOf(marker);
          const body = idx >= 0 ? result.slice(0, idx) : result;
          const status =
            idx >= 0 ? Number(result.slice(idx + marker.length).trim()) : 200;
          bridgeRef.sendControlMessage({
            type: "proxy_http_response",
            id: parsed.id,
            ok: true,
            status: Number.isFinite(status) ? status : 200,
            body,
            elapsedMs,
          });
        })
        .catch((err) => {
          bridgeRef.sendControlMessage({
            type: "proxy_http_response",
            id: parsed.id,
            ok: false,
            error: err instanceof Error ? err.message : "請求失敗",
            elapsedMs: Date.now() - startedAt,
          });
        });
      return;
    }

    // Controller side: display proxy response and extract Taipei exit IP.
    if (isProxyHttpResponse(parsed)) {
      setProxyBusy(false);
      setProxyLastResponse(parsed);
      if (parsed.ok) {
        const ip = extractExitIpFromResponse(parsed.body);
        if (ip) setProxyExitIp(ip);
      }
      return;
    }

    // Bidirectional TCP proxy tunnel over WebRTC DataChannel (Plan A).
    // Strictly serialize IPC calls per stream id so tcp_close never overtakes tcp_data.
    if (isProxyTunnelPacket(parsed)) {
      const streamId = parsed.id;
      const isHost = state.localDevice?.role === "HOST";
      const prev = streamChainsRef.current.get(streamId) ?? Promise.resolve();
      const next = prev
        .then(async () => {
          if (isHost) {
            if (parsed.type === "tcp_open" && parsed.host && parsed.port) {
              connLogger.info(
                "PROXY",
                `[HOST] tcp_open ${streamId} → ${parsed.host}:${parsed.port}`
              );
              await invokeHostTcpOpen(streamId, parsed.host, parsed.port);
            } else if (parsed.type === "tcp_data" && parsed.data_b64) {
              await invokeHostTcpWrite(streamId, parsed.data_b64);
            } else if (parsed.type === "tcp_close") {
              if (parsed.error) {
                connLogger.warn(
                  "PROXY",
                  `[HOST] tcp_close ${streamId}: ${parsed.error}`
                );
              }
              await invokeHostTcpClose(streamId);
              streamChainsRef.current.delete(streamId);
            }
          } else {
            if (parsed.type === "tcp_opened") {
              connLogger.info("PROXY", `[CTRL] tcp_opened ${streamId}`);
              await invokeProxyStreamOpened(streamId);
            } else if (parsed.type === "tcp_data" && parsed.data_b64) {
              await invokeProxyPushData(streamId, parsed.data_b64);
            } else if (parsed.type === "tcp_close") {
              if (parsed.error) {
                connLogger.warn(
                  "PROXY",
                  `[CTRL] tcp_close ${streamId}: ${parsed.error}`
                );
              }
              await invokeProxyCloseStream(streamId);
              streamChainsRef.current.delete(streamId);
            }
          }
        })
        .catch((err) => {
          connLogger.error(
            "PROXY",
            `處理代理封包 ${parsed.type} (${streamId}) 失敗`,
            err
          );
          if (isHost && parsed.type === "tcp_open") {
            bridgeRef.sendControlMessage({
              type: "tcp_close",
              id: streamId,
              error: err instanceof Error ? err.message : "host_tcp_open_failed",
            });
          }
        });
      streamChainsRef.current.set(streamId, next);
      return;
    }

    // Host side: inject remote desktop mouse/keyboard input.
    void invokeRemoteInputInjection(raw).catch(() => {
      // Silently ignore rejected capabilities or non-Tauri runtime.
    });
  };

  const handleSendProxyTest = (url: string) => {
    if (!rtcBridge) return;
    setProxyBusy(true);
    const reqId = `px-${Date.now()}`;
    const sent = rtcBridge.sendControlMessage({
      type: "proxy_http_get",
      id: reqId,
      url,
    });
    if (!sent) {
      setProxyBusy(false);
      setErrorNotice("DataChannel 尚未開啟，請先點擊「連線 · 台北出口代理 (WebRTC)」");
    }
  };

  const stopLocalProxySafe = () => {
    setLocalProxyRunning(false);
    streamChainsRef.current.clear();
    void invokeStopLocalProxy().catch(() => {});
  };

  const handleToggleLocalProxy = async () => {
    setErrorNotice(null);
    if (localProxyRunning) {
      connLogger.info("PROXY", "手動停止本機代理");
      stopLocalProxySafe();
      setStatusNotice("已停止本機 HTTP/HTTPS 代理");
      return;
    }
    try {
      const boundPort = await invokeStartLocalProxy(localProxyPort);
      if (boundPort === null) {
        setErrorNotice("目前環境不支援本機代理（請在打包後的桌面 App 中執行）");
        return;
      }
      connLogger.info("PROXY", `已啟動本機 HTTP/HTTPS 代理 127.0.0.1:${boundPort}`);
      setLocalProxyPort(boundPort);
      setLocalProxyRunning(true);
      setStatusNotice(
        `已啟動本機台灣出口代理：http://127.0.0.1:${boundPort}（瀏覽器/系統設定代理後即可經由台北上網）`
      );
    } catch (err) {
      connLogger.error("PROXY", "啟動本機代理失敗", err);
      setLocalProxyRunning(false);
      setErrorNotice(
        err instanceof Error ? err.message : "啟動本機代理失敗"
      );
    }
  };

  // Drain outgoing Rust proxy tunnel queues and forward over WebRTC DataChannel
  // with bufferedAmount backpressure so large webpages do not overflow SCTP.
  useEffect(() => {
    if (!rtcBridge || !state.localDevice) return;
    const isHost = state.localDevice.role === "HOST";
    let stopped = false;
    let inFlight = false;
    let pendingTx: Array<Record<string, unknown>> = [];

    const stopTimer = startBackgroundInterval(() => {
      if (stopped || inFlight || !rtcBridge.isDataChannelOpen()) return;
      if (rtcBridge.getDataChannelBufferedAmount() > 512_000) return;

      // Flush buffered outgoing packets first before draining more from Rust.
      if (pendingTx.length > 0) {
        while (
          pendingTx.length > 0 &&
          rtcBridge.getDataChannelBufferedAmount() <= 512_000
        ) {
          const item = pendingTx.shift()!;
          if (!rtcBridge.sendControlMessage(item)) {
            pendingTx.unshift(item);
            break;
          }
        }
        return;
      }

      // Prioritize control packets (tcp_open/tcp_opened/tcp_close) ahead of bulk tcp_data
      // so new browser TLS handshakes are never starved behind large downloads.
      inFlight = true;
      const drain = isHost ? invokeDrainHostTx() : invokeDrainProxyTx();
      void drain
        .then((messages) => {
          const ordered = [
            ...messages.filter((m) => m.type !== "tcp_data"),
            ...messages.filter((m) => m.type === "tcp_data"),
          ];
          for (const msg of ordered) {
            if (msg.type === "tcp_open") {
              connLogger.info(
                "PROXY",
                `送出 tcp_open ${msg.id} → ${msg.host ?? "?"}:${msg.port ?? "?"}`
              );
            } else if (msg.type === "tcp_opened") {
              connLogger.info("PROXY", `[HOST] 送出 tcp_opened ${msg.id}`);
            } else if (msg.type === "tcp_close" && msg.error) {
              connLogger.warn(
                "PROXY",
                `送出 tcp_close ${msg.id}: ${msg.error}`
              );
            }
            const payload = msg as unknown as Record<string, unknown>;
            if (
              msg.type === "tcp_data" &&
              rtcBridge.getDataChannelBufferedAmount() > 131_072
            ) {
              pendingTx.push(payload);
            } else if (!rtcBridge.sendControlMessage(payload)) {
              pendingTx.push(payload);
            }
          }
        })
        .catch((err) => {
          connLogger.error("PROXY", "drain 代理佇列失敗", err);
        })
        .finally(() => {
          inFlight = false;
        });
    }, 15);

    return () => {
      stopped = true;
      stopTimer();
    };
  }, [rtcBridge, state.localDevice?.role]);

  // Automatically stop local proxy when DataChannel closes (Kill Switch safety).
  useEffect(() => {
    if (localProxyRunning && dataChannelState !== "open") {
      stopLocalProxySafe();
      setStatusNotice("DataChannel 已中斷，本機代理已自動停止以防止流量誤送");
    }
  }, [localProxyRunning, dataChannelState]);

  const clearHostRecoveryTimers = () => {
    if (hostRestartTimerRef.current !== null) {
      window.clearTimeout(hostRestartTimerRef.current);
      hostRestartTimerRef.current = null;
    }
    if (hostDisconnectTimerRef.current !== null) {
      window.clearTimeout(hostDisconnectTimerRef.current);
      hostDisconnectTimerRef.current = null;
    }
    if (desktopAnswerTimerRef.current !== null) {
      window.clearTimeout(desktopAnswerTimerRef.current);
      desktopAnswerTimerRef.current = null;
    }
  };

  const replaceActiveBridge = (next: WebRtcPollingBridge | null) => {
    const prev = activeBridgeRef.current;
    if (prev && prev !== next) {
      prev.close();
    }
    activeBridgeRef.current = next;
    setRtcBridge(next);
  };

  const stopAllRtcAndShare = () => {
    clearHostRecoveryTimers();
    hostRestartAttemptsRef.current = 0;
    stopLocalProxySafe();
    replaceActiveBridge(null);
    rtcBridge?.close();
    setRemoteStream(null);
    setRtcConnectionState(null);
    setDataChannelState(null);
    setRtcDiagnostics(null);
    const activeShare = localShareStreamRef.current ?? localShareStream;
    if (activeShare) {
      for (const track of activeShare.getTracks()) {
        track.stop();
      }
      localShareStreamRef.current = null;
      setLocalShareStream(null);
    }
  };

  const fetchHostIceServers = async (pairingId: string, deviceId: string) => {
    if (!serverUrl || !accessToken) return DEFAULT_STUN_ICE_SERVERS;
    const iceRes = await fetch(
      `${serverUrl}/api/ice-servers?pairing_id=${encodeURIComponent(
        pairingId
      )}&device_id=${encodeURIComponent(deviceId)}`,
      { headers: { authorization: `Bearer ${accessToken}` } }
    ).catch((err) => {
      connLogger.warn("HOST", "取得 ICE/TURN 設定失敗，改用預設 STUN", err);
      return null;
    });
    if (iceRes && iceRes.ok) {
      const iceData = (await iceRes.json()) as {
        ice_servers?: typeof DEFAULT_STUN_ICE_SERVERS;
      };
      if (iceData.ice_servers && iceData.ice_servers.length > 0) {
        return iceData.ice_servers;
      }
    }
    return DEFAULT_STUN_ICE_SERVERS;
  };

  const restartHostBridge = async (reason: string) => {
    if (
      state.localDevice?.role !== "HOST" ||
      state.currentPairing?.status !== "ACTIVE" ||
      !serverUrl ||
      !accessToken
    ) {
      return;
    }
    const pairing = state.currentPairing;
    const localDev = state.localDevice;
    const existingStream = localShareStreamRef.current;
    const hasLiveVideo = Boolean(
      existingStream &&
        existingStream.getVideoTracks().some((t) => t.readyState === "live")
    );

    connLogger.warn(
      "HOST",
      `受控端開始自動重建 WebRTC 橋接（原因：${reason}，沿用既有視訊=${hasLiveVideo}）`
    );
    setStatusNotice(`偵測到連線異常（${reason}），受控端正在自動重啟連線...`);

    const iceServers = await fetchHostIceServers(pairing.id, localDev.deviceId);
    const signaling = new PollingSignalingClient({
      baseUrl: serverUrl,
      getToken: () => accessToken,
      pollIntervalMs: 2000,
    });
    const bridge = new WebRtcPollingBridge({
      signaling,
      pairingId: pairing.id,
      localDeviceId: localDev.deviceId,
      peerDeviceId: pairing.controller_device_id,
      iceServers,
      onConnectionState: (connState) => {
        setRtcConnectionState(connState);
        if (connState === "connected") {
          clearHostRecoveryTimers();
          hostRestartAttemptsRef.current = 0;
        } else if (connState === "failed") {
          scheduleHostAutoRestart("connectionState=failed");
        } else if (connState === "disconnected") {
          if (hostDisconnectTimerRef.current === null) {
            hostDisconnectTimerRef.current = window.setTimeout(() => {
              hostDisconnectTimerRef.current = null;
              scheduleHostAutoRestart("disconnected 超過 12 秒");
            }, 12_000);
          }
        }
      },
      onDataChannelState: (dcState) => {
        setDataChannelState(dcState);
        if (dcState === "open") {
          clearHostRecoveryTimers();
          hostRestartAttemptsRef.current = 0;
          setErrorNotice(null);
        }
      },
      onDiagnostics: (diag) => setRtcDiagnostics(diag),
      onSignalError: (msg) => {
        setErrorNotice(`信令／WebRTC 錯誤：${msg}`);
        if (msg.includes("DataChannel") || msg.includes("failed")) {
          scheduleHostAutoRestart(msg);
        }
      },
      onDataChannelMessage: (raw) => {
        handleIncomingDataChannelMessage(raw, bridge);
      },
    });
    if (hasLiveVideo && existingStream) {
      bridge.addLocalMediaStream(existingStream);
    }
    bridge.startPolling({ skipExisting: true });
    replaceActiveBridge(bridge);
    setErrorNotice(null);
    connLogger.info(
      "HOST",
      `受控端已自動重建 WebRTC 橋接並恢復監聽（保留既有桌面分享=${hasLiveVideo}）`
    );
    setStatusNotice(
      hasLiveVideo
        ? "受控端已自動重啟連線，繼續等待上海端重新連入桌面..."
        : "受控端已自動重啟無頭代理監聽，等待上海端連線..."
    );
  };

  const scheduleHostAutoRestart = (reason: string) => {
    if (
      state.localDevice?.role !== "HOST" ||
      state.currentPairing?.status !== "ACTIVE"
    ) {
      return;
    }
    if (hostRestartTimerRef.current !== null) return;
    const attempt = hostRestartAttemptsRef.current + 1;
    hostRestartAttemptsRef.current = attempt;
    const delayMs = Math.min(30_000, 3_000 * Math.pow(2, Math.min(attempt - 1, 3)));
    connLogger.warn(
      "HOST",
      `受控端連線異常，排程自動重啟（原因：${reason}，第 ${attempt} 次重試，${delayMs / 1000} 秒後執行）`
    );
    setErrorNotice(
      `受控端連線異常（${reason}），將於 ${delayMs / 1000} 秒後自動重啟連線（第 ${attempt} 次）`
    );
    hostRestartTimerRef.current = window.setTimeout(() => {
      hostRestartTimerRef.current = null;
      void restartHostBridge(reason);
    }, delayMs);
  };

  const handleStartHostScreenShare = async () => {
    if (!serverUrl || !accessToken || !state.localDevice || !state.currentPairing) {
      return;
    }
    setErrorNotice(null);
    connLogger.info("HOST", "開始要求螢幕分享權限 (getDisplayMedia)");
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 30, max: 30 } },
        audio: false,
      });
      connLogger.info(
        "HOST",
        `已取得螢幕分享串流 (tracks=${stream.getTracks().length})`
      );
      stopAllRtcAndShare();
      localShareStreamRef.current = stream;
      setLocalShareStream(stream);

      const iceServers = await fetchHostIceServers(
        state.currentPairing.id,
        state.localDevice.deviceId
      );

      const signaling = new PollingSignalingClient({
        baseUrl: serverUrl,
        getToken: () => accessToken,
        pollIntervalMs: 2000,
      });
      const bridge = new WebRtcPollingBridge({
        signaling,
        pairingId: state.currentPairing.id,
        localDeviceId: state.localDevice.deviceId,
        peerDeviceId: state.currentPairing.controller_device_id,
        iceServers,
        onConnectionState: (connState) => {
          setRtcConnectionState(connState);
          if (connState === "connected") {
            clearHostRecoveryTimers();
            hostRestartAttemptsRef.current = 0;
          } else if (connState === "failed") {
            scheduleHostAutoRestart("connectionState=failed");
          } else if (connState === "disconnected") {
            if (hostDisconnectTimerRef.current === null) {
              hostDisconnectTimerRef.current = window.setTimeout(() => {
                hostDisconnectTimerRef.current = null;
                scheduleHostAutoRestart("disconnected 超過 12 秒");
              }, 12_000);
            }
          }
        },
        onDataChannelState: (dcState) => {
          setDataChannelState(dcState);
          if (dcState === "open") {
            clearHostRecoveryTimers();
            hostRestartAttemptsRef.current = 0;
            setErrorNotice(null);
          }
        },
        onDiagnostics: (diag) => setRtcDiagnostics(diag),
        onSignalError: (msg) => {
          setErrorNotice(`信令／WebRTC 錯誤：${msg}`);
          if (msg.includes("DataChannel") || msg.includes("failed")) {
            scheduleHostAutoRestart(msg);
          }
        },
        onDataChannelMessage: (raw) => {
          handleIncomingDataChannelMessage(raw, bridge);
        },
      });
      bridge.addLocalMediaStream(stream);
      bridge.startPolling();
      replaceActiveBridge(bridge);
      setState((prev) => ({ ...prev, beingControlled: true }));
      setStatusNotice("正在分享台北桌面（WebRTC P2P 等待上海端連線...）");

      stream.getVideoTracks()[0]?.addEventListener("ended", () => {
        connLogger.warn("HOST", "使用者已停止螢幕共用");
        stopAllRtcAndShare();
        void stopRemoteSessions("DESKTOP");
        autoStartedDesktopSessionRef.current = null;
        setState((prev) => ({
          ...prev,
          beingControlled: false,
          activeSessions: prev.activeSessions.filter((s) => s.mode !== "DESKTOP"),
        }));
        setStatusNotice("已停止分享台北桌面");
      });
    } catch (err) {
      connLogger.error("HOST", "啟動螢幕分享失敗或使用者取消", err);
      // Allow retrying auto-start if the user dismissed the screen picker.
      autoStartedDesktopSessionRef.current = null;
      setErrorNotice(
        err instanceof Error
          ? `無法啟動螢幕分享（可點「立即啟動桌面分享」重試）：${err.message}`
          : "無法啟動螢幕分享"
      );
    }
  };

  const startControllerSession = async (mode: "GATEWAY" | "DESKTOP") => {
    if (!api || !state.localDevice || !state.currentPairing) return;
    if (state.currentPairing.status !== "ACTIVE") return;

    setErrorNotice(null);
    // Single pre-flight DB check so we don't waste quota or hang connecting to an offline host.
    const latest = await runHeartbeatSync(`connect-${mode.toLowerCase()}`);
    if (latest?.peerDevice && !isDeviceActuallyOnline(latest.peerDevice.presence, latest.peerDevice.last_seen_at)) {
      const age = formatHeartbeatAge(latest.peerDevice.last_seen_at);
      setErrorNotice(
        `無法連線：${latest.peerDevice.device_name} 目前【離線】（最後心跳 ${age}），請確認台北端電腦已開機並啟動 TaiwanLink。`
      );
      return;
    }

    connLogger.info("SYSTEM", `主控端發起連線: mode=${mode}, egressMode=${egressMode}, forceRelay=${forceRelayMode}`);
    void api
      .createSession(state.currentPairing.id, state.localDevice.deviceId, mode)
      .then((res) => {
        connLogger.info("SYSTEM", `已建立 session: id=${res.session.id}, mode=${mode}`);
        setState((prev) => ({
          ...prev,
          connectionState: "CONNECTING",
          activeMode: mode,
        }));
        if (mode === "DESKTOP") {
          setDesktopSnapshot(
            startViewerSession(
              state.currentPairing!.id,
              res.session.id,
              res.session_token
            )
          );
          rtcBridge?.close();
          stopLocalProxySafe();
          setRemoteStream(null);
          setDataChannelState(null);
          setRtcConnectionState(null);
          setRtcDiagnostics(null);
          const signaling = new PollingSignalingClient({
            baseUrl: serverUrl,
            getToken: () => accessToken,
            pollIntervalMs: 2000,
          });
          const serverIce = (
            res as { ice_servers?: typeof DEFAULT_STUN_ICE_SERVERS }
          ).ice_servers;
          const bridge = new WebRtcPollingBridge({
            signaling,
            pairingId: state.currentPairing!.id,
            localDeviceId: state.localDevice!.deviceId,
            peerDeviceId: state.currentPairing!.host_device_id,
            iceServers:
              serverIce && serverIce.length > 0
                ? serverIce
                : DEFAULT_STUN_ICE_SERVERS,
            onRemoteStream: (stream) => {
              if (desktopAnswerTimerRef.current !== null) {
                window.clearTimeout(desktopAnswerTimerRef.current);
                desktopAnswerTimerRef.current = null;
              }
              setRemoteStream(stream);
              setDesktopSnapshot((prev) => ({
                ...prev,
                status: "STREAMING",
              }));
              setStatusNotice("已建立遠端桌面視訊串流");
            },
            onConnectionState: (connState) => {
              setRtcConnectionState(connState);
              if (connState === "connected") {
                if (desktopAnswerTimerRef.current !== null) {
                  window.clearTimeout(desktopAnswerTimerRef.current);
                  desktopAnswerTimerRef.current = null;
                }
                setStatusNotice("遠端桌面 WebRTC 已連線");
              } else if (connState === "failed") {
                setErrorNotice("遠端桌面連線失敗（ICE failed），請點擊「重新連線桌面」重試");
              }
            },
            onDataChannelState: (dcState) => {
              setDataChannelState(dcState);
            },
            onDiagnostics: (diag) => {
              if (diag.answerReceived && desktopAnswerTimerRef.current !== null) {
                window.clearTimeout(desktopAnswerTimerRef.current);
                desktopAnswerTimerRef.current = null;
              }
              setRtcDiagnostics(diag);
            },
            onSignalError: (msg) => {
              setErrorNotice(`信令／WebRTC 錯誤：${msg}`);
            },
            onDataChannelMessage: (raw) => {
              handleIncomingDataChannelMessage(raw, bridge);
            },
          });
          setRtcConnectionState(bridge.pc.connectionState);
          void bridge
            .createAndSendOffer()
            .then(() =>
              bridge.startPolling({
                stopOnConnected: true,
                maxDurationMs: 60_000,
              })
            )
            .catch((err) => {
              setErrorNotice(
                err instanceof Error
                  ? `WebRTC 啟動失敗：${err.message}`
                  : "WebRTC 啟動失敗"
              );
            });
          replaceActiveBridge(bridge);
          if (desktopAnswerTimerRef.current !== null) {
            window.clearTimeout(desktopAnswerTimerRef.current);
          }
          desktopAnswerTimerRef.current = window.setTimeout(() => {
            desktopAnswerTimerRef.current = null;
            if (activeBridgeRef.current === bridge) {
              connLogger.warn(
                "SIGNAL",
                "45 秒內未收到台北端 SIGNAL_ANSWER（遠端桌面逾時）"
              );
              setStatusNotice(null);
              setErrorNotice(
                "45 秒內未收到台北端應答，請確認台北端已開啟「遠端操控電腦共享」並允許共用螢幕，或點擊「重新連線桌面」重試。"
              );
            }
          }, 45_000);
          setStatusNotice("正在建立遠端桌面連線（等待台北端確認螢幕分享）...");
          setActiveTab("DESKTOP");
        } else if (mode === "GATEWAY") {
          setActiveTab("DIAGNOSTICS");
          if (egressMode === "WEBRTC_PROXY") {
            if (rtcBridge && rtcBridge.isDataChannelOpen()) {
              setDataChannelState("open");
              setStatusNotice("已沿用現有 WebRTC DataChannel，可直接點擊「查詢台北出口 IP」！");
              return;
            }
            rtcBridge?.close();
            stopLocalProxySafe();
            setRemoteStream(null);
            setRtcDiagnostics(null);
            setDataChannelState("connecting");
            const signaling = new PollingSignalingClient({
              baseUrl: serverUrl,
              getToken: () => accessToken,
              pollIntervalMs: 2000,
            });
            const serverIce = (
              res as { ice_servers?: typeof DEFAULT_STUN_ICE_SERVERS }
            ).ice_servers;
            const bridge = new WebRtcPollingBridge({
              signaling,
              pairingId: state.currentPairing!.id,
              localDeviceId: state.localDevice!.deviceId,
              peerDeviceId: state.currentPairing!.host_device_id,
              iceServers:
                serverIce && serverIce.length > 0
                  ? serverIce
                  : DEFAULT_STUN_ICE_SERVERS,
              iceTransportPolicy: forceRelayMode ? "relay" : "all",
              onConnectionState: (connState) => {
                setRtcConnectionState(connState);
              },
              onDataChannelState: (dcState) => {
                setDataChannelState(dcState);
              },
              onDiagnostics: (diag) => {
                setRtcDiagnostics(diag);
              },
              onSignalError: (msg) => {
                setErrorNotice(`信令／WebRTC 錯誤：${msg}`);
              },
              onDataChannelMessage: (raw) => {
                handleIncomingDataChannelMessage(raw, bridge);
              },
            });
            setRtcConnectionState(bridge.pc.connectionState);
            void bridge
              .createAndSendOffer({ dataChannelOnly: true })
              .then(() =>
                bridge.startPolling({
                  stopOnConnected: true,
                  maxDurationMs: 60_000,
                })
              )
              .catch((err) => {
                setErrorNotice(
                  err instanceof Error
                    ? `出口代理連線失敗：${err.message}`
                    : "出口代理連線失敗"
                );
              });
            replaceActiveBridge(bridge);
            setStatusNotice(
              "正在建立 WebRTC DataChannel 內建代理通道（免 VPS）..."
            );
          } else {
            setStatusNotice(
              "已選擇 WireGuard VPN 模式；整機流量轉送需搭配 UDP VPS 中繼（services/relay）。"
            );
          }
        }
      })
      .catch((err) =>
        setErrorNotice(err instanceof Error ? err.message : "建立連線失敗")
      );
  };

  const stopRemoteSessions = async (mode?: "DESKTOP" | "GATEWAY") => {
    if (!api || !state.localDevice) return;
    const targets = state.activeSessions.filter((s) =>
      mode ? s.mode === mode : true
    );
    await Promise.allSettled(
      targets.map((s) => api.stopSession(s.id, state.localDevice!.deviceId))
    );
  };

  // Auto-start headless WebRTC DataChannel proxy listener on the Taipei host
  // when the controller initiates a GATEWAY session (no screen-picker popup needed).
  useEffect(() => {
    if (
      state.localDevice?.role !== "HOST" ||
      state.currentPairing?.status !== "ACTIVE" ||
      !serverUrl ||
      !accessToken ||
      rtcBridge
    ) {
      return;
    }
    const gwSess = state.activeSessions.find(
      (s) => s.mode === "GATEWAY" && s.status !== "DISCONNECTED" && s.status !== "FAILED"
    );
    if (!gwSess || autoStartedGatewaySessionRef.current === gwSess.id) {
      return;
    }
    autoStartedGatewaySessionRef.current = gwSess.id;
    const pairing = state.currentPairing;
    const localDev = state.localDevice;
    void (async () => {
      const iceServers = await fetchHostIceServers(pairing.id, localDev.deviceId);
      const signaling = new PollingSignalingClient({
        baseUrl: serverUrl,
        getToken: () => accessToken,
        pollIntervalMs: 2000,
      });
      const bridge = new WebRtcPollingBridge({
        signaling,
        pairingId: pairing.id,
        localDeviceId: localDev.deviceId,
        peerDeviceId: pairing.controller_device_id,
        iceServers,
        onConnectionState: (connState) => {
          setRtcConnectionState(connState);
          if (connState === "connected") {
            clearHostRecoveryTimers();
            hostRestartAttemptsRef.current = 0;
          } else if (connState === "failed") {
            scheduleHostAutoRestart("connectionState=failed");
          } else if (connState === "disconnected") {
            if (hostDisconnectTimerRef.current === null) {
              hostDisconnectTimerRef.current = window.setTimeout(() => {
                hostDisconnectTimerRef.current = null;
                scheduleHostAutoRestart("disconnected 超過 12 秒");
              }, 12_000);
            }
          }
        },
        onDataChannelState: (dcState) => {
          setDataChannelState(dcState);
          if (dcState === "open") {
            clearHostRecoveryTimers();
            hostRestartAttemptsRef.current = 0;
            setErrorNotice(null);
          }
        },
        onDiagnostics: (diag) => setRtcDiagnostics(diag),
        onSignalError: (msg) => {
          setErrorNotice(`信令／WebRTC 錯誤：${msg}`);
          if (msg.includes("DataChannel") || msg.includes("failed")) {
            scheduleHostAutoRestart(msg);
          }
        },
        onDataChannelMessage: (raw) => {
          handleIncomingDataChannelMessage(raw, bridge);
        },
      });
      bridge.startPolling();
      replaceActiveBridge(bridge);
      connLogger.info("HOST", "已啟動無頭 GATEWAY 出口代理 WebRTC 監聽");
      setStatusNotice("已自動啟動台灣網路出口代理通道（WebRTC DataChannel）");
    })();
  }, [
    state.localDevice?.role,
    state.localDevice?.deviceId,
    state.currentPairing?.status,
    state.currentPairing?.id,
    state.activeSessions,
    serverUrl,
    accessToken,
    rtcBridge,
  ]);

  // Auto-start host remote desktop control when controller opens a DESKTOP session
  // and the host has NOT manually turned off computer sharing.
  useEffect(() => {
    if (
      state.localDevice?.role !== "HOST" ||
      state.currentPairing?.status !== "ACTIVE" ||
      !state.desktopSharingAllowed ||
      localShareStream
    ) {
      return;
    }
    const desktopSess = state.activeSessions.find(
      (s) => s.mode === "DESKTOP" && s.status !== "DISCONNECTED" && s.status !== "FAILED"
    );
    if (desktopSess && autoStartedDesktopSessionRef.current !== desktopSess.id) {
      autoStartedDesktopSessionRef.current = desktopSess.id;
      void handleStartHostScreenShare();
    }
  }, [
    state.localDevice?.role,
    state.currentPairing?.status,
    state.desktopSharingAllowed,
    state.activeSessions,
    localShareStream,
  ]);

  const handleTestPeerConnection = async () => {
    if (!serverUrl || !accessToken || !state.localDevice) {
      return;
    }
    setTestingConnection(true);
    setErrorNotice(null);
    try {
      const latest = await runHeartbeatSync("connection-test");
      if (!latest) {
        throw new Error("無法聯繫信令伺服器");
      }
      if (!latest.pairing) {
        const msg = "狀態已重新整理（目前尚未配對，已更新可用設備清單）";
        connLogger.info("HEARTBEAT", msg);
        setStatusNotice(msg);
        return;
      }
      const freshPeer = latest.peerDevice;
      const online = isDeviceActuallyOnline(
        freshPeer?.presence,
        freshPeer?.last_seen_at
      );
      const ageLabel = formatHeartbeatAge(freshPeer?.last_seen_at);
      const peerLabel =
        freshPeer?.device_name ??
        (latest.pairing.controller_device_id === state.localDevice.deviceId
          ? latest.pairing.host_device_id
          : latest.pairing.controller_device_id);
      const dcLabel = dataChannelState ?? "closed";
      const rtcLabel = rtcConnectionState ?? "未連線";
      const msg = online
        ? `連線測試結果：${peerLabel} 目前【線上】（最後心跳 ${ageLabel}）· WebRTC：${rtcLabel} · DataChannel：${dcLabel}`
        : `連線測試結果：${peerLabel} 目前【離線】（最後心跳 ${ageLabel}，可能已關機或未開啟程式）· WebRTC：${rtcLabel} · DataChannel：${dcLabel}`;
      connLogger.info("HEARTBEAT", msg);
      if (online) {
        setStatusNotice(msg);
      } else {
        setErrorNotice(msg);
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? `連線測試失敗：${err.message}`
          : "連線測試失敗（請確認網路與系統代理忽略名單）";
      connLogger.error("HEARTBEAT", msg, err);
      setErrorNotice(msg);
    } finally {
      setTestingConnection(false);
    }
  };

  const handleLogout = () => {
    const devId = state.localDevice?.deviceId;
    if (devId && serverUrl && accessToken) {
      void fetch(`${serverUrl}/api/devices/${encodeURIComponent(devId)}/offline`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${accessToken}`,
        },
        keepalive: true,
      }).catch(() => {});
    }
    stopAllRtcAndShare();
    localStorage.removeItem(STORAGE_KEYS.accessToken);
    localStorage.removeItem(STORAGE_KEYS.localDevice);
    setAccessToken(null);
    setState(createInitialDesktopState());
    setDesktopSnapshot(createIdleDesktopViewer());
    setStatusNotice("已登出並清除本機登入狀態");
  };

  return (
    <main className="tw-shell">
      <header className="tw-header">
        <div className="tw-brand">
          <img
            src={appIcon}
            alt="TaiwanLink"
            className="tw-logo"
            style={{ objectFit: "cover", background: "transparent" }}
          />
          <div>
            <h1 className="tw-title">
              {t.appTitle}{" "}
              <span
                className="tw-badge"
                style={{ fontSize: 11, verticalAlign: "middle" }}
              >
                v0.8.0
              </span>
            </h1>
            <p className="tw-subtitle">{t.appSubtitle}</p>
          </div>
        </div>
        <div className="tw-actions">
          {state.localDevice && (
            <button type="button" className="tw-btn" onClick={handleLogout}>
              {t.logout}
            </button>
          )}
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

      <ServerConfigBar serverUrl={serverUrl} onSave={saveServerUrl} />

      {statusNotice && (
        <div
          className="tw-card"
          style={{
            marginBottom: 12,
            padding: "10px 14px",
            background: "#dafbe1",
            borderColor: "#2da44e",
            color: "#116329",
          }}
        >
          {statusNotice}
        </div>
      )}

      {errorNotice && (
        <div
          className="tw-card"
          style={{
            marginBottom: 12,
            padding: "10px 14px",
            background: "#ffebe9",
            borderColor: "#cf222e",
            color: "#82071e",
          }}
        >
          {errorNotice}
        </div>
      )}

      {!state.localDevice ? (
        <div style={{ display: "grid", gap: 16 }}>
          <SetupWizard
            t={t}
            platform={platform}
            submitting={submitting}
            onComplete={(params) => void handleSetupComplete(params)}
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
              onClick={() => {
                setActiveTab("DESKTOP");
                // Auto-start DESKTOP session when controller switches to viewer tab while idle.
                if (
                  state.localDevice?.role === "CONTROLLER" &&
                  state.currentPairing?.status === "ACTIVE" &&
                  !remoteStream &&
                  desktopSnapshot.status !== "CONNECTING" &&
                  desktopSnapshot.status !== "STREAMING"
                ) {
                  startControllerSession("DESKTOP");
                }
              }}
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
                onRequestPairing={(hostDeviceId) => {
                  if (!api || !state.localDevice) return;
                  void api
                    .requestPairing(state.localDevice.deviceId, hostDeviceId)
                    .then((pairing) => {
                      setState((prev) => ({
                        ...prev,
                        connectionState: "PAIRING",
                        currentPairing: pairing,
                      }));
                      setStatusNotice("已送出配對請求，等待台北受控端同意");
                    })
                    .catch((err) =>
                      setErrorNotice(err instanceof Error ? err.message : "配對失敗")
                    );
                }}
                onRemoveHost={(hostDeviceId) => {
                  if (!api) return;
                  void api
                    .revokeDevice(hostDeviceId)
                    .then(() => {
                      setState((prev) => ({
                        ...prev,
                        availableHosts: prev.availableHosts.filter(
                          (h) => h.device_id !== hostDeviceId
                        ),
                      }));
                      setStatusNotice("已移除舊設備紀錄");
                    })
                    .catch((err) =>
                      setErrorNotice(err instanceof Error ? err.message : "移除失敗")
                    );
                }}
                onTestConnection={() => void handleTestPeerConnection()}
                testingConnection={testingConnection}
                onUnbind={() => {
                  if (!api || !state.localDevice || !state.currentPairing) return;
                  void api
                    .unbindPairing(state.currentPairing.id, state.localDevice.deviceId)
                    .then(() => {
                      stopLocalProxySafe();
                      setState((prev) => applyManualUnbind(prev));
                      setDesktopSnapshot(createIdleDesktopViewer());
                      setStatusNotice("已手動解綁並釋放 1:1 鎖定");
                    })
                    .catch((err) =>
                      setErrorNotice(err instanceof Error ? err.message : "解綁失敗")
                    );
                }}
                onConnect={(mode) => startControllerSession(mode)}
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
                sharingScreen={Boolean(localShareStream)}
                rtcConnectionState={rtcConnectionState}
                onToggleDesktopSharing={() => {
                  const next = !state.desktopSharingAllowed;
                  localStorage.setItem(
                    STORAGE_KEYS.desktopSharingAllowed,
                    String(next)
                  );
                  if (!next) {
                    stopAllRtcAndShare();
                    void stopRemoteSessions("DESKTOP");
                    autoStartedDesktopSessionRef.current = null;
                    setState((prev) => ({
                      ...prev,
                      desktopSharingAllowed: false,
                      beingControlled: false,
                      activeSessions: prev.activeSessions.filter(
                        (s) => s.mode !== "DESKTOP"
                      ),
                    }));
                    setStatusNotice(
                      "已手動關閉電腦共享（不影響台灣網路出口功能）"
                    );
                  } else {
                    setState((prev) => ({
                      ...prev,
                      desktopSharingAllowed: true,
                    }));
                    setStatusNotice(
                      "已重新開啟電腦共享，主控端連線時將自動受控"
                    );
                  }
                }}
                onStartScreenShare={() => void handleStartHostScreenShare()}
                onStopScreenShare={() => {
                  stopAllRtcAndShare();
                  void stopRemoteSessions("DESKTOP");
                  setState((prev) => ({
                    ...prev,
                    beingControlled: false,
                    activeSessions: prev.activeSessions.filter(
                      (s) => s.mode !== "DESKTOP"
                    ),
                  }));
                  setStatusNotice("已停止分享台北桌面");
                }}
                onAcceptPairing={() => {
                  if (!api || !state.localDevice || !state.currentPairing) return;
                  void api
                    .acceptPairing(state.currentPairing.id, state.localDevice.deviceId)
                    .then((pairing) => {
                      setState((prev) => ({ ...prev, currentPairing: pairing }));
                      setStatusNotice("已同意配對，1:1 配對鎖定已生效");
                    })
                    .catch((err) =>
                      setErrorNotice(err instanceof Error ? err.message : "同意失敗")
                    );
                }}
                onRejectPairing={() => {
                  if (!api || !state.localDevice || !state.currentPairing) return;
                  void api
                    .rejectPairing(state.currentPairing.id, state.localDevice.deviceId)
                    .then(() => {
                      setState((prev) => applyManualUnbind(prev));
                      setStatusNotice("已拒絕配對請求");
                    })
                    .catch((err) =>
                      setErrorNotice(err instanceof Error ? err.message : "拒絕失敗")
                    );
                }}
                onAbortAll={() => {
                  stopAllRtcAndShare();
                  void stopRemoteSessions();
                  autoStartedDesktopSessionRef.current = null;
                  setState((prev) => applyHostAbortAll(prev));
                  setStatusNotice("已一鍵中止所有遠端控制工作階段");
                }}
                onTestConnection={() => void handleTestPeerConnection()}
                testingConnection={testingConnection}
                onUnbind={() => {
                  if (!api || !state.localDevice || !state.currentPairing) return;
                  void api
                    .unbindPairing(state.currentPairing.id, state.localDevice.deviceId)
                    .then(() => {
                      stopAllRtcAndShare();
                      setState((prev) => applyManualUnbind(prev));
                      setStatusNotice("已手動解綁並釋放 1:1 鎖定");
                    })
                    .catch((err) =>
                      setErrorNotice(err instanceof Error ? err.message : "解綁失敗")
                    );
                }}
                onRevoke={handleLogout}
              />
            ))}

          {activeTab === "DESKTOP" && (
            <RemoteDesktopViewer
              snapshot={desktopSnapshot}
              remoteStream={remoteStream}
              peerConnectionState={rtcConnectionState}
              rtcDiagnostics={rtcDiagnostics}
              canReconnect={
                state.localDevice?.role === "CONTROLLER" &&
                state.currentPairing?.status === "ACTIVE"
              }
              onReconnect={() => startControllerSession("DESKTOP")}
              onPresetChange={(preset) =>
                setDesktopSnapshot((prev) => ({ ...prev, preset }))
              }
              onSendInput={(event) => {
                rtcBridge?.sendControlMessage(
                  event as unknown as Record<string, unknown>
                );
              }}
              onDisconnect={() => {
                if (api && state.localDevice && desktopSnapshot.sessionId) {
                  void api.stopSession(
                    desktopSnapshot.sessionId,
                    state.localDevice.deviceId
                  );
                }
                clearHostRecoveryTimers();
                stopLocalProxySafe();
                replaceActiveBridge(null);
                setRemoteStream(null);
                setRtcConnectionState(null);
                setDataChannelState(null);
                setRtcDiagnostics(null);
                setDesktopSnapshot(createIdleDesktopViewer());
                setActiveTab("HOME");
              }}
            />
          )}

          {activeTab === "DIAGNOSTICS" && (
            <NetworkDiagnosticsPage
              config={gatewayConfig}
              killSwitch={killSwitch}
              egressMode={egressMode}
              onEgressModeChange={setEgressMode}
              isPairedController={
                state.localDevice?.role === "CONTROLLER" &&
                state.currentPairing?.status === "ACTIVE"
              }
              rtcConnectionState={rtcConnectionState}
              dataChannelState={dataChannelState}
              rtcDiagnostics={rtcDiagnostics}
              proxyExitIp={proxyExitIp}
              proxyLastResponse={proxyLastResponse}
              proxyBusy={proxyBusy}
              forceRelayMode={forceRelayMode}
              onToggleForceRelay={() => setForceRelayMode((prev) => !prev)}
              onConnectWebRtcProxy={() => startControllerSession("GATEWAY")}
              onSendProxyTest={handleSendProxyTest}
              localProxyPort={localProxyPort}
              localProxyRunning={localProxyRunning}
              onLocalProxyPortChange={setLocalProxyPort}
              onToggleLocalProxy={() => void handleToggleLocalProxy()}
              transportPath={dataChannelState === "open" ? "RELAY" : null}
              exitIp={detectedExitIp}
              dnsLeakStatus="PENDING"
              windowsNatHealthy={false}
              onConfigChange={setGatewayConfig}
              onKillSwitchChange={setKillSwitch}
              onExitIpDetected={setDetectedExitIp}
              onRecoverNetwork={() => setKillSwitch(recoverKillSwitchNetwork())}
            />
          )}

          {activeTab === "DEPENDENCIES" && (
            <SetupDependenciesPanel platform={platform} />
          )}

          <ConnectionLogPanel
            context={{
              appVersion: "v0.8.0",
              platform,
              role: state.localDevice.role,
              deviceName: state.localDevice.deviceName,
              deviceId: state.localDevice.deviceId,
              peerDeviceName: state.peerDevice?.device_name,
              pairingId: state.currentPairing?.id,
              pairingStatus: state.currentPairing?.status,
              serverUrl,
              connectionState: rtcConnectionState,
              dataChannelState,
              iceTransportPolicy: forceRelayMode ? "relay" : "all",
            }}
          />
        </>
      )}
    </main>
  );
}
