/**
 * Zero-dependency Tauri 2 IPC invoke helper.
 * Gracefully no-ops when running in a plain browser or unit test runtime.
 */
interface TauriInternals {
  invoke?: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
}

function getTauriInvoke(): TauriInternals["invoke"] | null {
  if (typeof window === "undefined") return null;
  const internals = (window as unknown as { __TAURI_INTERNALS__?: TauriInternals })
    .__TAURI_INTERNALS__;
  return typeof internals?.invoke === "function" ? internals.invoke : null;
}

export function isTauriRuntime(): boolean {
  return getTauriInvoke() !== null;
}

export async function invokeRemoteInputInjection(
  eventJson: string
): Promise<boolean> {
  const invoke = getTauriInvoke();
  if (!invoke) return false;
  return invoke<boolean>("inject_remote_input", { eventJson });
}

export async function invokeGetAppVersion(): Promise<string | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<string>("get_app_version");
}

export interface GatewayEnvironmentInfo {
  platform: string;
  wireguard_cli_available: boolean;
  wireguard_exe_path: string | null;
  nat_rollback_supported: boolean;
  nat_forwarding_enabled: boolean | null;
}

export async function invokeGetGatewayEnvironment(): Promise<GatewayEnvironmentInfo | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<GatewayEnvironmentInfo>("get_gateway_environment");
}

export async function invokePreviewGatewayTemplate(
  mode: string,
  allowedIps: string[],
  mtu: number
): Promise<string | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<string>("preview_gateway_template", {
    mode,
    allowedIps,
    mtu,
  });
}

export async function invokeFetchEgressUrl(url: string): Promise<string | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<string>("fetch_egress_url", { url });
}

export interface ProxyTunnelIpcMessage {
  type: "tcp_open" | "tcp_opened" | "tcp_data" | "tcp_close";
  id: string;
  host?: string;
  port?: number;
  data_b64?: string;
  error?: string;
}

export async function invokeStartLocalProxy(port: number): Promise<number | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<number>("start_local_proxy", { port });
}

export async function invokeStopLocalProxy(): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) return;
  await invoke("stop_local_proxy");
}

export async function invokeDrainProxyTx(): Promise<ProxyTunnelIpcMessage[]> {
  const invoke = getTauriInvoke();
  if (!invoke) return [];
  return invoke<ProxyTunnelIpcMessage[]>("drain_proxy_tx");
}

export async function invokeDrainHostTx(): Promise<ProxyTunnelIpcMessage[]> {
  const invoke = getTauriInvoke();
  if (!invoke) return [];
  return invoke<ProxyTunnelIpcMessage[]>("drain_host_tx");
}

export async function invokeProxyStreamOpened(id: string): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) return;
  await invoke("proxy_stream_opened", { id });
}

export async function invokeProxyPushData(
  id: string,
  dataB64: string
): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) return;
  await invoke("proxy_push_data", { id, dataB64 });
}

export async function invokeProxyCloseStream(id: string): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) return;
  await invoke("proxy_close_stream", { id });
}

export async function invokeHostTcpOpen(
  id: string,
  host: string,
  port: number
): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) return;
  await invoke("host_tcp_open", { id, host, port });
}

export async function invokeHostTcpWrite(
  id: string,
  dataB64: string
): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) return;
  await invoke("host_tcp_write", { id, dataB64 });
}

export async function invokeHostTcpClose(id: string): Promise<void> {
  const invoke = getTauriInvoke();
  if (!invoke) return;
  await invoke("host_tcp_close", { id });
}
