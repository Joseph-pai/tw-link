export type TunnelMode = "FULL_TUNNEL" | "SPLIT_TUNNEL";

export type Ipv6Policy = "BLOCK_WITH_WARNING" | "UNSUPPORTED_WARNING";

export interface GatewayClientConfig {
  mode: TunnelMode;
  allowedIpv4Cidrs: string[];
  dnsServers: string[];
  mtu: number;
  killSwitchEnabled: boolean;
  /** IPv6 must NOT be claimed as supported until reproducible tests pass. */
  ipv6Supported: false;
  ipv6Policy: Ipv6Policy;
}

const IPV4_CIDR_REGEX =
  /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}\/(3[0-2]|[12]?\d)$/;

export function isValidIpv4Cidr(cidr: string): boolean {
  return IPV4_CIDR_REGEX.test(cidr.trim());
}

export function buildFullTunnelConfig(options?: {
  dnsServers?: string[];
  mtu?: number;
  killSwitchEnabled?: boolean;
}): GatewayClientConfig {
  const mtu = options?.mtu ?? 1420;
  if (mtu < 576 || mtu > 1500) {
    throw new Error("MTU must be between 576 and 1500");
  }
  return {
    mode: "FULL_TUNNEL",
    allowedIpv4Cidrs: ["0.0.0.0/0"],
    dnsServers: options?.dnsServers?.length
      ? [...options.dnsServers]
      : ["1.1.1.1", "8.8.8.8"],
    mtu,
    killSwitchEnabled: options?.killSwitchEnabled ?? false,
    ipv6Supported: false,
    ipv6Policy: options?.killSwitchEnabled
      ? "BLOCK_WITH_WARNING"
      : "UNSUPPORTED_WARNING",
  };
}

export function buildSplitTunnelConfig(
  cidrs: string[],
  options?: {
    dnsServers?: string[];
    mtu?: number;
    killSwitchEnabled?: boolean;
  }
): GatewayClientConfig {
  const cleaned = cidrs.map((c) => c.trim()).filter(Boolean);
  if (cleaned.length === 0) {
    throw new Error("Split tunnel requires at least one valid IPv4 CIDR");
  }
  for (const cidr of cleaned) {
    if (!isValidIpv4Cidr(cidr)) {
      throw new Error(`Invalid IPv4 CIDR: ${cidr}`);
    }
  }
  const mtu = options?.mtu ?? 1420;
  if (mtu < 576 || mtu > 1500) {
    throw new Error("MTU must be between 576 and 1500");
  }
  return {
    mode: "SPLIT_TUNNEL",
    allowedIpv4Cidrs: cleaned,
    dnsServers: options?.dnsServers ? [...options.dnsServers] : [],
    mtu,
    killSwitchEnabled: options?.killSwitchEnabled ?? false,
    ipv6Supported: false,
    ipv6Policy: "UNSUPPORTED_WARNING",
  };
}

export interface DnsLeakCheckResult {
  leaked: boolean;
  unexpectedResolvers: string[];
}

export function evaluateDnsLeakCheck(
  observedResolvers: readonly string[],
  expectedResolvers: readonly string[]
): DnsLeakCheckResult {
  const expectedSet = new Set(expectedResolvers.map((s) => s.trim()));
  const unexpectedResolvers = observedResolvers
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !expectedSet.has(s));

  return {
    leaked: unexpectedResolvers.length > 0,
    unexpectedResolvers,
  };
}

export interface KillSwitchState {
  enabled: boolean;
  blockingTraffic: boolean;
  recoveryHint: string | null;
}

export function updateKillSwitchState(
  enabled: boolean,
  tunnelConnected: boolean
): KillSwitchState {
  if (!enabled) {
    return { enabled: false, blockingTraffic: false, recoveryHint: null };
  }
  if (tunnelConnected) {
    return { enabled: true, blockingTraffic: false, recoveryHint: null };
  }
  return {
    enabled: true,
    blockingTraffic: true,
    recoveryHint: "隧道已中斷，Kill Switch 正阻擋流量避免洩漏；可重新連線或點擊「復原網路」。",
  };
}

export function recoverKillSwitchNetwork(): KillSwitchState {
  return { enabled: false, blockingTraffic: false, recoveryHint: null };
}
