import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Stateless HMAC-SHA256 bearer token helper so Netlify Serverless Functions
 * can verify user sessions across cold starts without an extra token table.
 */
function getSigningKey(): string {
  const secret =
    process.env.TOKEN_SIGNING_SECRET || process.env.DATABASE_URL || "";
  if (!secret || secret.length < 16) {
    throw new Error("TOKEN_SIGNING_SECRET or DATABASE_URL must be configured");
  }
  return secret;
}

export function signUserToken(userId: string, email: string, ttlSeconds = 7 * 86400): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = Buffer.from(
    JSON.stringify({ sub: userId, email, exp }),
    "utf8"
  ).toString("base64url");
  const sig = createHmac("sha256", getSigningKey())
    .update(payload)
    .digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyUserToken(
  token: string
): { user_id: string; email: string } | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  if (!payload || !sig) return null;

  const expected = createHmac("sha256", getSigningKey())
    .update(payload)
    .digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8")
    ) as { sub?: string; email?: string; exp?: number };
    if (!parsed.sub || !parsed.email || !parsed.exp) return null;
    if (parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return { user_id: parsed.sub, email: parsed.email };
  } catch {
    return null;
  }
}
