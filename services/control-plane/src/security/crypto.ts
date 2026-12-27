import {
  createHash,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";

const SCRYPT_KEYLEN = 64;

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, SCRYPT_KEYLEN).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(":");
  if (!salt || !keyHex) return false;
  const derived = scryptSync(password, salt, SCRYPT_KEYLEN);
  const storedBuf = Buffer.from(keyHex, "hex");
  if (derived.length !== storedBuf.length) return false;
  return timingSafeEqual(derived, storedBuf);
}

export function generateOpaqueToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

const FORBIDDEN_METADATA_KEYS = [
  "password",
  "password_hash",
  "private_key",
  "privatekey",
  "secret",
  "access_token",
  "session_token",
  "device_token",
  "authorization",
  "wg_private_key",
];

/**
 * Strips any secret-like fields before persisting audit metadata.
 */
export function sanitizeAuditMetadata(
  input: Record<string, unknown> | undefined
): Record<string, unknown> {
  if (!input) return {};
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    const normalized = key.toLowerCase();
    if (FORBIDDEN_METADATA_KEYS.some((bad) => normalized.includes(bad))) {
      continue;
    }
    out[key] = value;
  }
  return out;
}
