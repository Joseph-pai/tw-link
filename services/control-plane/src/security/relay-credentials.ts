import { createHmac } from "node:crypto";

export interface TurnCredentials {
  urls: string[];
  username: string;
  credential: string;
  expires_at: string;
}

export interface GenerateTurnCredentialsParams {
  secret: string;
  pairingId: string;
  deviceId: string;
  urls: string[];
  ttlSeconds?: number;
  nowMs?: number;
}

/**
 * Generates coturn `use-auth-secret` time-limited REST credentials bound to a
 * pairing and device ID. Mirrors the RFC draft-uberti-behave-turn-rest contract.
 */
export function generateTurnCredentials(
  params: GenerateTurnCredentialsParams
): TurnCredentials {
  if (!params.secret || params.secret.length < 16) {
    throw new Error("TURN shared secret must be at least 16 characters");
  }
  const ttl = params.ttlSeconds ?? 600;
  const nowSec = Math.floor((params.nowMs ?? Date.now()) / 1000);
  const expirySec = nowSec + ttl;
  const username = `${expirySec}:${params.pairingId}:${params.deviceId}`;
  const credential = createHmac("sha1", params.secret)
    .update(username)
    .digest("base64");

  return {
    urls: [...params.urls],
    username,
    credential,
    expires_at: new Date(expirySec * 1000).toISOString(),
  };
}

export interface ReconnectPolicyConfig {
  baseDelayMs: number;
  maxDelayMs: number;
  multiplier: number;
}

export const DEFAULT_RECONNECT_POLICY: ReconnectPolicyConfig = {
  baseDelayMs: 1_000,
  maxDelayMs: 30_000,
  multiplier: 2,
};

export function computeBackoffDelayMs(
  attempt: number,
  policy: ReconnectPolicyConfig = DEFAULT_RECONNECT_POLICY
): number {
  const safeAttempt = Math.max(1, Math.min(attempt, 16));
  const delay = policy.baseDelayMs * Math.pow(policy.multiplier, safeAttempt - 1);
  return Math.min(delay, policy.maxDelayMs);
}

export type NegotiationTransportPath = "P2P" | "RELAY";

export function chooseTransportPath(
  p2pAvailable: boolean,
  relayAvailable: boolean
): NegotiationTransportPath | null {
  if (p2pAvailable) return "P2P";
  if (relayAvailable) return "RELAY";
  return null;
}

export interface RedactedWireGuardSummary {
  interface_name: string;
  address_cidr: string;
  mtu: number;
  peer_public_key: string;
  endpoint: string | null;
  allowed_ips: string[];
}

/**
 * Formats WireGuard session metadata safely without ever including private keys.
 */
export function redactWireGuardLog(
  config: RedactedWireGuardSummary & { private_key?: string }
): string {
  return `iface=${config.interface_name} addr=${config.address_cidr} mtu=${config.mtu} peer_pub=${config.peer_public_key} allowed_ips=${config.allowed_ips.join(",")} endpoint=${config.endpoint ?? "none"}`;
}
