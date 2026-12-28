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
