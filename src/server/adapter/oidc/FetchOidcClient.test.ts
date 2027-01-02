import { describe, expect, it } from "vitest";
import { FetchOidcClient } from "./FetchOidcClient";

describe("FetchOidcClient", () => {
  it("discovers only a matching issuer with all required endpoints", async () => {
    const calls: Request[] = [];
    const client = new FetchOidcClient({
      fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push(new Request(input, init));
        return new Response(
          JSON.stringify({
            issuer: "https://idp.example.com",
            authorization_endpoint: "https://idp.example.com/auth",
            token_endpoint: "https://idp.example.com/token",
            jwks_uri: "https://idp.example.com/jwks",
          }),
          { status: 200 },
        );
      },
    });
    await expect(client.discover("https://idp.example.com")).resolves.toEqual({
      issuer: "https://idp.example.com",
      authorizationEndpoint: "https://idp.example.com/auth",
      tokenEndpoint: "https://idp.example.com/token",
      jwksUri: "https://idp.example.com/jwks",
    });
    expect(calls[0].url).toBe(
      "https://idp.example.com/.well-known/openid-configuration",
    );
    expect(calls[0].redirect).toBe("manual");
  });

  it.each([
    "https://127.0.0.1/metadata",
    "https://10.0.0.1/metadata",
    "https://localhost/metadata",
    "https://idp.internal/metadata",
  ])("rejects issuer requests to internal address %s before fetching", async (issuer) => {
    let calls = 0;
    const client = new FetchOidcClient({
      fetch: async () => {
        calls += 1;
        return new Response();
      },
    });
    await expect(client.discover(issuer)).rejects.toThrowError();
    expect(calls).toBe(0);
  });

  it("does not double the well-known path for an issuer with a trailing slash", async () => {
    let url = "";
    const client = new FetchOidcClient({
      fetch: async (input) => {
        url = String(input);
        return new Response(JSON.stringify({
          issuer: "https://idp.example.com/",
          authorization_endpoint: "https://idp.example.com/auth?x=1",
          token_endpoint: "https://idp.example.com/token?x=1",
          jwks_uri: "https://idp.example.com/jwks?x=1",
        }));
      },
    });
    await client.discover("https://idp.example.com/");
    expect(url).toBe("https://idp.example.com/.well-known/openid-configuration");
  });

  it("posts the contract token fields and never leaks secret or code in failures", async () => {
    let body = "";
    const client = new FetchOidcClient({
      fetch: async (_input: RequestInfo | URL, init?: RequestInit) => {
        body = String(init?.body);
        return new Response("bad", { status: 500 });
      },
    });
    await expect(
      client.exchangeCode({
        tokenEndpoint: "https://idp/token",
        code: "private-code",
        redirectUri: "https://app/callback",
        codeVerifier: "verifier",
        clientId: "client",
        clientSecret: "private-secret",
      }),
    ).rejects.toThrowError();
    expect(body).toContain("grant_type=authorization_code");
    expect(body).toContain("code=private-code");
    try {
      await client.exchangeCode({
        tokenEndpoint: "https://idp/token",
        code: "private-code",
        redirectUri: "https://app/callback",
        codeVerifier: "verifier",
        clientId: "client",
        clientSecret: "private-secret",
      });
    } catch (error) {
      expect(String(error)).not.toContain("private-secret");
      expect(String(error)).not.toContain("private-code");
    }
  });

  it("rejects discovery documents whose issuer does not match", async () => {
    const client = new FetchOidcClient({
      fetch: async () =>
        new Response(
          JSON.stringify({
            issuer: "https://attacker.example",
            authorization_endpoint: "a",
            token_endpoint: "t",
            jwks_uri: "j",
          }),
        ),
    });
    await expect(
      client.discover("https://idp.example.com"),
    ).rejects.toThrowError();
  });
});
