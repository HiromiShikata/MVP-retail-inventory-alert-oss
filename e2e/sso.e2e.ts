import { webcrypto } from "node:crypto";
import { createServer as createHttpServer } from "node:http";
import { createServer as createNetServer } from "node:net";
import { afterAll, describe, expect, test } from "vitest";
import { getWorker } from "./workerContext";

const ownerId = "fictional-sso-owner";
const tenantUserId = "fictional-sso-tenant-user";
const tenantUserEmail = "sso-tenant-user@example.test";
const password = process.env.E2E_SHARED_PASSWORD ?? "e2e-shared-password";
const clientId = "e2e-client";
const clientSecret = "e2e-secret";
const workerUrl = (port: number) => `http://127.0.0.1:${port}`;

const freePort = async () => {
  const server = createNetServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
};

const base64Url = (value: string | Uint8Array) => Buffer.from(value).toString("base64url");

const startOidcProvider = async () => {
  const keyPair = await webcrypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  );
  const publicJwk = await webcrypto.subtle.exportKey("jwk", keyPair.publicKey);
  const codes = new Map<string, string>();
  const port = await freePort();
  const issuer = workerUrl(port);
  const json = (response: import("node:http").ServerResponse, value: unknown) => {
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify(value));
  };
  const server = createHttpServer((request, response) => {
    void (async () => {
      const url = new URL(request.url ?? "/", issuer);
      if (request.method === "GET" && url.pathname === "/.well-known/openid-configuration") {
        json(response, { issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/jwks` });
      } else if (request.method === "GET" && url.pathname === "/authorize") {
        const code = crypto.randomUUID();
        codes.set(code, url.searchParams.get("nonce") ?? "");
        const redirect = new URL(url.searchParams.get("redirect_uri") ?? issuer);
        redirect.searchParams.set("code", code);
        redirect.searchParams.set("state", url.searchParams.get("state") ?? "");
        response.writeHead(302, { location: redirect.toString() });
        response.end();
      } else if (request.method === "POST" && url.pathname === "/token") {
        const chunks: Buffer[] = [];
        for await (const chunk of request) chunks.push(Buffer.from(chunk));
        const form = new URLSearchParams(Buffer.concat(chunks).toString());
        const nonce = codes.get(form.get("code") ?? "") ?? "";
        const header = base64Url(JSON.stringify({ alg: "RS256", kid: "e2e" }));
        const payload = base64Url(JSON.stringify({ iss: issuer, aud: clientId, exp: Math.floor(Date.now() / 1000) + 300, iat: Math.floor(Date.now() / 1000), nonce, email: tenantUserEmail, email_verified: true }));
        const signature = await webcrypto.subtle.sign("RSASSA-PKCS1-v1_5", keyPair.privateKey, new TextEncoder().encode(`${header}.${payload}`));
        json(response, { id_token: `${header}.${payload}.${base64Url(new Uint8Array(signature))}` });
      } else if (request.method === "GET" && url.pathname === "/jwks") {
        json(response, { keys: [{ ...publicJwk, kid: "e2e", alg: "RS256", use: "sig" }] });
      } else {
        response.writeHead(404);
        response.end();
      }
    })().catch((error: unknown) => {
      response.writeHead(500);
      response.end(error instanceof Error ? error.message : "provider error");
    });
  });
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  return { issuer, close: () => new Promise<void>((resolve) => server.close(() => resolve())) };
};

const cookieOf = (response: Response) => response.headers.get("set-cookie")?.split(";")[0] ?? "";
const requestJson = async (url: string, init?: RequestInit) => {
  const response = await fetch(url, init);
  return { response, body: (await response.json()) as Record<string, unknown> };
};

const login = async (port: number, userId: string) => {
  const { response } = await requestJson(`${workerUrl(port)}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.10" },
    body: JSON.stringify({ userId, password }),
  });
  expect(response.status).toBe(200);
  return cookieOf(response);
};

describe("SSO worker HTTP flows", () => {
  const providers: Array<{ close: () => Promise<void> }> = [];
  afterAll(async () => {
    await Promise.all(providers.map((provider) => provider.close()));
  });

  test("configures tenant SSO, signs in through the provider, audits it, and keeps password login blocked", async () => {
    const provider = await startOidcProvider();
    providers.push(provider);
    const port = getWorker(true).port;
    const ownerCookie = await login(port, ownerId);
    const settings = await requestJson(`${workerUrl(port)}/api/tenant-sso`, {
      method: "PUT",
      headers: { "content-type": "application/json", "x-tenant-id": "T-SSO-SAMPLE", cookie: ownerCookie },
      body: JSON.stringify({ issuer: provider.issuer, clientId, clientSecret, allowedDomains: ["example.test"], required: false }),
    });
    expect(settings.response.status).toBe(200);
    expect(JSON.stringify(settings.body)).not.toContain(clientSecret);

    const started = await requestJson(`${workerUrl(port)}/api/sso/start`, {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.10" },
      body: JSON.stringify({ email: tenantUserEmail }),
    });
    expect(started.response.status).toBe(200);
    const stateCookie = cookieOf(started.response);
    const authorization = await fetch(started.body.redirectUrl as string, { redirect: "manual" });
    const callbackUrl = authorization.headers.get("location");
    expect(callbackUrl).not.toBeNull();
    const callback = await fetch(callbackUrl!, { headers: { cookie: stateCookie }, redirect: "manual" });
    expect(callback.status).toBe(302);
    const tenantCookie = cookieOf(callback);
    const me = await requestJson(`${workerUrl(port)}/api/auth/me`, { headers: { cookie: tenantCookie } });
    expect(me.body.userId).toBe(tenantUserId);

    const required = await requestJson(`${workerUrl(port)}/api/tenant-sso`, {
      method: "PUT",
      headers: { "content-type": "application/json", "x-tenant-id": "T-SSO-SAMPLE", cookie: ownerCookie },
      body: JSON.stringify({ issuer: provider.issuer, clientId, allowedDomains: ["example.test"], required: true }),
    });
    expect(required.response.status).toBe(200);
    const blocked = await requestJson(`${workerUrl(port)}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.11" },
      body: JSON.stringify({ userId: tenantUserId, password }),
    });
    expect(blocked.response.status).toBe(403);
    const audit = await requestJson(`${workerUrl(port)}/api/audit-logs?limit=50`, { headers: { cookie: ownerCookie, "x-tenant-id": "T-SSO-SAMPLE" } });
    expect(audit.response.status).toBe(200);
    expect(JSON.stringify(audit.body)).toContain("sso-settings");
    expect(JSON.stringify(audit.body)).toContain("login");
  });

  test("does not expose SSO endpoints when SAAS_ENABLED is off", async () => {
    const port = getWorker(false).port;
    for (const [path, method] of [["/api/sso/status", "GET"], ["/api/sso/start", "POST"], ["/api/sso/callback", "GET"], ["/api/tenant-sso", "GET"]] as const) {
      const response = await fetch(`${workerUrl(port)}${path}`, { method });
      expect(response.status).toBe(404);
    }
  });
});
