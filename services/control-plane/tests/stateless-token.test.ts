import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  signUserToken,
  verifyUserToken,
} from "../src/security/stateless-token.ts";

describe("Stateless HMAC user token for Netlify serverless mode", () => {
  it("signs and verifies valid tokens and rejects tampered ones", () => {
    process.env.TOKEN_SIGNING_SECRET = "unit-test-hmac-signing-secret-12345";
    const token = signUserToken("user-1", "test@example.com", 60);
    const verified = verifyUserToken(token);
    assert.deepEqual(verified, {
      user_id: "user-1",
      email: "test@example.com",
    });

    const tampered = token.slice(0, -1) + (token.endsWith("a") ? "b" : "a");
    assert.equal(verifyUserToken(tampered), null);
  });

  it("rejects expired tokens", () => {
    process.env.TOKEN_SIGNING_SECRET = "unit-test-hmac-signing-secret-12345";
    const expired = signUserToken("user-1", "test@example.com", -10);
    assert.equal(verifyUserToken(expired), null);
  });
});
