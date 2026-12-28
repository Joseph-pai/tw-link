import { generateTurnCredentials } from "./relay-credentials.ts";

export interface IceServerEntry {
  urls: string | string[];
  username?: string;
  credential?: string;
}

/**
 * Default free public STUN servers used for direct P2P NAT traversal when
 * the user has no public IP, no custom domain, and no self-hosted TURN server.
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
  ttlSeconds?: number;
  nowMs?: number;
}

/**
 * Always returns free public STUN servers for P2P hole punching.
 * Appends short-lived HMAC TURN credentials only when configured via env.
 */
export function buildIceServers(options: BuildIceServersOptions): IceServerEntry[] {
  const servers: IceServerEntry[] = [...DEFAULT_PUBLIC_STUN_SERVERS];

  if (
    options.turnUrls &&
    options.turnUrls.length > 0 &&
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

  return servers;
}
