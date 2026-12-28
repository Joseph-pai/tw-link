import { generateTurnCredentials } from "./relay-credentials.ts";

export interface IceServerEntry {
  urls: string | string[];
  username?: string;
  credential?: string;
}

/**
 * Default free public STUN servers used for direct P2P NAT traversal.
 * When cross-region NAT/firewall blocks direct UDP hole punching,
 * ICE transitions to `failed` unless a TURN relay is also configured.
 */
export const DEFAULT_PUBLIC_STUN_SERVERS: readonly IceServerEntry[] = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
  { urls: "stun:stun.cloudflare.com:3478" },
];

export interface BuildIceServersOptions {
  pairingId: string;
  deviceId: string;
  turnUrls?: string[];
  turnSharedSecret?: string;
  turnUsername?: string;
  turnCredential?: string;
  ttlSeconds?: number;
  nowMs?: number;
}

/**
 * Always returns public STUN servers for direct P2P attempts.
 * Supports BOTH:
 * 1. Short-lived HMAC `use-auth-secret` TURN (e.g. self-hosted coturn)
 * 2. Static username/credential TURN (e.g. Metered / Cloudflare free relay)
 */
export function buildIceServers(options: BuildIceServersOptions): IceServerEntry[] {
  const servers: IceServerEntry[] = [...DEFAULT_PUBLIC_STUN_SERVERS];

  if (options.turnUrls && options.turnUrls.length > 0) {
    if (options.turnUsername && options.turnCredential) {
      servers.push({
        urls: options.turnUrls,
        username: options.turnUsername,
        credential: options.turnCredential,
      });
    } else if (
      options.turnSharedSecret &&
      options.turnSharedSecret.length >= 16
    ) {
      const turn = generateTurnCredentials({
        secret: options.turnSharedSecret,
        pairingId: options.pairingId,
        deviceId: options.deviceId,
        urls: options.turnUrls,
        ttlSeconds: options.ttlSeconds,
        nowMs: options.nowMs,
      });
      servers.push({
        urls: turn.urls,
        username: turn.username,
        credential: turn.credential,
      });
    }
  }

  return servers;
}
