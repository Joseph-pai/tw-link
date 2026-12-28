import { generateTurnCredentials } from "./relay-credentials.ts";

export interface IceServerEntry {
  urls: string | string[];
  username?: string;
  credential?: string;
}

/**
 * Default free public STUN servers ordered for cross-border China <-> Taiwan
 * reachability. Avoids putting blocked Google STUN servers first so ICE does
 * not stall when the Shanghai controller is NOT using a VPN.
 */
export const DEFAULT_PUBLIC_STUN_SERVERS: readonly IceServerEntry[] = [
  { urls: "stun:stun.relay.metered.ca:80" },
  { urls: "stun:stun.cloudflare.com:3478" },
  { urls: "stun:stun.qq.com:3478" },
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
 * Returns China-friendly public STUN servers and places configured TURN relay
 * servers first so strict NATs connect quickly even without a VPN.
 */
export function buildIceServers(options: BuildIceServersOptions): IceServerEntry[] {
  const servers: IceServerEntry[] = [];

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

  servers.push(...DEFAULT_PUBLIC_STUN_SERVERS);
  return servers;
}
