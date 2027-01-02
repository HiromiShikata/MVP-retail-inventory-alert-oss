import { createServer } from "node:http";
import { describe, expect, it } from "vitest";
import { FetchOidcClient } from "./FetchOidcClient";

const encode = (value: Uint8Array) =>
  btoa(String.fromCharCode(...value))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const json = (value: unknown) =>
  new TextEncoder().encode(JSON.stringify(value));

describe("local OIDC provider", () => {
  it("serves discovery, exchanges a code, verifies RS256, and rejects another key", async () => {
    const key = await crypto.subtle.generateKey(
      {
        name: "RSASSA-PKCS1-v1_5",
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: "SHA-256",
      },
      true,
      ["sign", "verify"],
    );
    const publicJwk = await crypto.subtle.exportKey("jwk", key.publicKey);
    const sign = async (signingKey: CryptoKey) => {
      const header = encode(json({ alg: "RS256", kid: "local" }));
      const payload = encode(
        json({
          iss: issuer,
          aud: "client",
          exp: 2_000_000_001,
          nonce: "nonce",
          email: "user@example.com",
          email_verified: true,
        }),
      );
      const input = `${header}.${payload}`;
      const signature = await crypto.subtle.sign(
        "RSASSA-PKCS1-v1_5",
        signingKey,
        new TextEncoder().encode(input),
      );
      return `${input}.${encode(new Uint8Array(signature))}`;
    };
    let issuer = "";
    const server = createServer(async (req, res) => {
      const body =
        req.url === "/.well-known/openid-configuration"
          ? {
              issuer,
              authorization_endpoint: `${issuer}/auth`,
              token_endpoint: `${issuer}/token`,
              jwks_uri: `${issuer}/jwks`,
            }
          : req.url === "/jwks"
            ? {
                keys: [
                  { ...publicJwk, kid: "local", alg: "RS256", use: "sig" },
                ],
              }
            : { id_token: await sign(key.privateKey) };
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(body));
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("server did not bind");
    issuer = `http://127.0.0.1:${address.port}`;
    const client = new FetchOidcClient({ allowLoopback: true });
    const metadata = await client.discover(issuer);
    expect(metadata.issuer).toBe(issuer);
    const exchanged = await client.exchangeCode({
      tokenEndpoint: metadata.tokenEndpoint,
      code: "code",
      redirectUri: `${issuer}/callback`,
      codeVerifier: "verifier",
      clientId: "client",
      clientSecret: "secret",
    });
    expect(
      (
        await client.verifyIdTokenSignature({
          idToken: exchanged.idToken,
          jwksUri: metadata.jwksUri,
        })
      ).email,
    ).toBe("user@example.com");
    const other = await crypto.subtle.generateKey(
      {
        name: "RSASSA-PKCS1-v1_5",
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: "SHA-256",
      },
      true,
      ["sign", "verify"],
    );
    await expect(
      client.verifyIdTokenSignature({
        idToken: await sign(other.privateKey),
        jwksUri: metadata.jwksUri,
      }),
    ).rejects.toThrowError();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  });
});
