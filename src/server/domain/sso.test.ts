import { describe, expect, it } from "vitest";
import {
  emailDomain,
  isAllowedEmailDomain,
  isValidIssuerUrl,
  normalizeEmail,
  pkceChallengeS256,
  validateIdTokenClaims,
} from "./sso";

describe("SSO domain rules", () => {
  it.each([
    ["  Alice@Example.COM ", "alice@example.com"],
    ["NoAtSign", "noatsign"],
  ])("normalizes %s", (input, expected) => {
    expect(normalizeEmail(input)).toBe(expected);
  });

  it.each([
    ["alice@example.com", "example.com"],
    ["alice@sub.example.com", "sub.example.com"],
    ["alice@", null],
    ["alice", null],
  ])("extracts the domain from %s", (input, expected) => {
    expect(emailDomain(input)).toBe(expected);
  });

  it.each([
    ["User@Example.com", ["example.COM"], true],
    ["User@other.com", ["example.com"], false],
    ["not-an-email", ["example.com"], false],
  ])("checks allowed domains for %s", (email, domains, expected) => {
    expect(isAllowedEmailDomain(email, domains)).toBe(expected);
  });

  it.each([
    ["https://idp.example.com", true],
    ["http://idp.example.com", false],
    ["http://127.0.0.1:18080", false],
    ["http://localhost:18080/realm", false],
    ["http://[::1]:18080", false],
    ["http://127.0.0.1.example.com", false],
    ["http://localhost.example.com", false],
    ["ftp://127.0.0.1", false],
    ["https://idp.example.com/path?x=1", false],
    ["https:///missing-host", false],
    ["https://localhost", false],
    ["https://idp.local", false],
    ["https://idp.internal", false],
    ["https://localhost./x", false],
    ["https://idp.internal./", false],
    ["https://printer.local./", false],
    ["https://127.0.0.1.", false],
    ["https://2130706433", false],
    ["https://10.0.0.1", false],
    ["https://[2001:db8::1]", false],
  ])("validates issuer URL %s", (issuer, expected) => {
    expect(isValidIssuerUrl(issuer)).toBe(expected);
  });

  it.each([
    "http://127.0.0.1:18080",
    "https://localhost:18080/realm",
    "http://[::1]:18080",
  ])("allows loopback issuer %s only when explicitly enabled", (issuer) => {
    expect(isValidIssuerUrl(issuer, true)).toBe(true);
  });

  it("matches the RFC 7636 Appendix B S256 vector", async () => {
    expect(
      await pkceChallengeS256("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"),
    ).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  });

  it.each([
    [
      "valid",
      {
        iss: "https://idp.example.com",
        aud: ["client"],
        exp: 101,
        nonce: "n",
        email: " A@Example.com ",
        email_verified: true,
      },
      { ok: true, email: "a@example.com" },
    ],
    [
      "wrong issuer",
      {
        iss: "https://other.example.com",
        aud: "client",
        exp: 101,
        nonce: "n",
        email: "a@example.com",
        email_verified: true,
      },
      { ok: false, reason: "issuer" },
    ],
    [
      "wrong audience",
      {
        iss: "https://idp.example.com",
        aud: "other",
        exp: 101,
        nonce: "n",
        email: "a@example.com",
        email_verified: true,
      },
      { ok: false, reason: "audience" },
    ],
    [
      "expired",
      {
        iss: "https://idp.example.com",
        aud: "client",
        exp: 100,
        nonce: "n",
        email: "a@example.com",
        email_verified: true,
      },
      { ok: false, reason: "expired" },
    ],
    [
      "nonce mismatch",
      {
        iss: "https://idp.example.com",
        aud: "client",
        exp: 101,
        nonce: "other",
        email: "a@example.com",
        email_verified: true,
      },
      { ok: false, reason: "nonce" },
    ],
    [
      "unverified email",
      {
        iss: "https://idp.example.com",
        aud: "client",
        exp: 101,
        nonce: "n",
        email: "a@example.com",
        email_verified: false,
      },
      { ok: false, reason: "email-not-verified" },
    ],
  ])("validates %s claims", (_name, claims, expected) => {
    expect(
      validateIdTokenClaims(claims, {
        issuer: "https://idp.example.com",
        clientId: "client",
        nonce: "n",
        nowSeconds: 100,
      }),
    ).toEqual(expected);
  });

  it.each([
    [
      "single-directory Microsoft Entra ID v2.0",
      "https://login.microsoftonline.com/12345678-1234-1234-1234-123456789abc/v2.0",
      { ok: true, email: "a@example.com" },
    ],
    [
      "other issuer",
      "https://idp.example.com",
      { ok: false, reason: "email-not-verified" },
    ],
  ])("handles a missing email_verified claim for %s", (_name, issuer, expected) => {
    expect(
      validateIdTokenClaims(
        {
          iss: issuer,
          aud: "client",
          exp: 101,
          nonce: "n",
          email: "a@example.com",
        },
        { issuer, clientId: "client", nonce: "n", nowSeconds: 100 },
      ),
    ).toEqual(expected);
  });

  it.each([
    "https://login.microsoftonline.com/12345678-1234-1234-1234-123456789abc/v2.0",
    "https://idp.example.com",
  ])("rejects an explicitly false email_verified claim for %s", (issuer) => {
    for (const emailVerified of [false, "false"]) {
      expect(
        validateIdTokenClaims(
          {
            iss: issuer,
            aud: "client",
            exp: 101,
            nonce: "n",
            email: "a@example.com",
            email_verified: emailVerified,
          },
          { issuer, clientId: "client", nonce: "n", nowSeconds: 100 },
        ),
      ).toEqual({ ok: false, reason: "email-not-verified" });
    }
  });

  it.each([
    [
      { aud: ["client", "other"] },
      { ok: false, reason: "audience" },
    ],
    [
      { aud: ["client", "other"], azp: "client" },
      { ok: true, email: "a@example.com" },
    ],
  ])("validates a multi-audience token with azp %s", (audienceClaims, expected) => {
    expect(
      validateIdTokenClaims(
        {
          iss: "https://idp.example.com",
          exp: 101,
          nonce: "n",
          email: "a@example.com",
          email_verified: true,
          ...audienceClaims,
        },
        {
          issuer: "https://idp.example.com",
          clientId: "client",
          nonce: "n",
          nowSeconds: 100,
        },
      ),
    ).toEqual(expected);
  });
});
