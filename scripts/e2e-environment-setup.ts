import { execFile, spawn, type ChildProcess } from "node:child_process";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { webcrypto } from "node:crypto";
import { promisify } from "node:util";
import { createServer } from "node:net";
import type { TestProject } from "vitest/node";
import { readFile } from "node:fs/promises";
import { googleTrendsCsvSql } from "./google-trends-csv-to-sql";

const run = promisify(execFile);
const logTiming = (label: string, operationStartedAt: number, globalSetupStartedAt: number) => {
  const elapsedSeconds = ((performance.now() - operationStartedAt) / 1000).toFixed(1);
  const sinceGlobalSetupStartedSeconds = ((performance.now() - globalSetupStartedAt) / 1000).toFixed(1);
  process.stdout.write(`e2e setup: ${label} ${elapsedSeconds}s (at ${sinceGlobalSetupStartedSeconds}s)\n`);
};
const timeOperation = async <Result>(label: string, operation: () => Promise<Result>, globalSetupStartedAt: number) => {
  const operationStartedAt = performance.now();
  try {
    const result = await operation();
    logTiming(label, operationStartedAt, globalSetupStartedAt);
    return result;
  } catch (error) {
    logTiming(`${label} failed`, operationStartedAt, globalSetupStartedAt);
    throw error;
  }
};
const password = Buffer.from(webcrypto.getRandomValues(new Uint8Array(24))).toString("base64url");
process.env.E2E_SHARED_PASSWORD = password;
const tenants = [
  { id: "T-TWO-FACTOR", name: "サンプル商店" },
  { id: "T-AUDIT-LOG", name: "サンプル監査店舗" },
  { id: "T-SSO-SAMPLE", name: "サンプルSSO商店", email: "sso-tenant-user@example.test" },
] as const;

const freePort = async () => {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
};

const passwordHash = async (value: string) => {
  const salt = webcrypto.getRandomValues(new Uint8Array(16));
  const key = await webcrypto.subtle.importKey("raw", new TextEncoder().encode(value), "PBKDF2", false, ["deriveBits"]);
  const bits = new Uint8Array(await webcrypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 100_000, hash: "SHA-256" }, key, 256));
  const encode = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");
  return `pbkdf2-sha256$100000$${encode(salt)}$${encode(bits)}`;
};

const quote = (value: string) => `'${value.replaceAll("'", "''")}'`;

const seed = async (persistTo: string) => {
  const hash = await passwordHash(password);
  const sql = [
    ...tenants.flatMap(({ id, name }, tenantIndex) => {
      const ownerId = tenantIndex === 0 ? "fictional-owner" : "fictional-audit-owner";
      const userRows = tenantIndex === 0
        ? [
            [ownerId, "Fictional Owner", "owner"],
            ["fictional-tenant-user", "Fictional Tenant User", "field-staff"],
          ]
        : tenantIndex === 1
          ? [[ownerId, "Fictional Audit Owner", "owner"]]
          : [
              ["fictional-sso-owner", "Fictional SSO Owner", "owner"],
              ["fictional-sso-tenant-user", "Fictional SSO Tenant User", "field-staff"],
            ];
      return [
        `INSERT OR IGNORE INTO tenants (id, name, created_at) VALUES (${quote(id)}, ${quote(name)}, '2026-12-27');`,
        ...userRows.map(([userId, displayName, roleId]) =>
          `INSERT INTO users (id, display_name, password_hash, role_id, tenant_id) VALUES (${quote(userId)}, ${quote(displayName)}, ${quote(hash)}, ${quote(roleId)}, ${quote(id)}) ON CONFLICT(id) DO UPDATE SET password_hash=${quote(hash)}, disabled_at=NULL, role_id=${quote(roleId)}, tenant_id=${quote(id)};`,
        ),
        ...("email" in tenants[tenantIndex]
          ? [`UPDATE users SET email=${quote(tenants[tenantIndex].email)} WHERE id='fictional-sso-tenant-user';`]
          : []),
      ];
    }),
  ].join(" ");
  const demandForecastUser = `INSERT INTO users (id, display_name, password_hash, role_id, tenant_id) VALUES ('fictional-demand-owner', 'Fictional Demand Owner', ${quote(hash)}, 'owner', 'T-SAMPLE') ON CONFLICT(id) DO UPDATE SET password_hash=${quote(hash)}, disabled_at=NULL, role_id='owner', tenant_id='T-SAMPLE';`;
  const trendCsv = await readFile(new URL("../data/google-trends/e2e-manga-sample.csv", import.meta.url), "utf8");
  const trendSql = googleTrendsCsvSql([{ csvText: trendCsv, fetchedAt: "2026-12-31T00:00:00.000Z" }]);
  const seedSql = `${sql} ${demandForecastUser} ${trendSql}`;
  await run("npx", ["wrangler", "d1", "execute", "DB", "--local", "--persist-to", persistTo, "--command", seedSql]);
};

const startWorker = async (saasEnabled: boolean, demandForecastEnabled: boolean, persistTo: string, globalSetupStartedAt: number) => {
  const port = await freePort();
  writeFileSync(join(persistTo, "sso-local.env"), "SSO_LOOPBACK_ISSUER_ALLOWED_FOR_LOCAL_DEVELOPMENT=true\nSSO_SECRET_ENCRYPTION_KEY=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=\n");
  const workerProcess = spawn("npx", ["wrangler", "dev", "--local", "--persist-to", persistTo, "--var", `SAAS_ENABLED:${String(saasEnabled)}`, "--var", `DEMAND_FORECAST_ENABLED:${String(demandForecastEnabled)}`, "--env-file", join(persistTo, "sso-local.env"), "--port", String(port)], { detached: true, stdio: "ignore" });
  await timeOperation(`worker start SAAS_ENABLED:${String(saasEnabled)}`, () => expectWorker(port), globalSetupStartedAt);
  return { connection: { port }, process: workerProcess, persistTo };
};

const expectWorker = async (port: number) => {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    if ((await fetch(`http://127.0.0.1:${port}/api/auth/me`).catch(() => null))?.status === 401) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Worker did not start on port ${port}`);
};

const stopWorker = async (workerProcess: ChildProcess) => {
  const exited = new Promise<void>((resolve) => {
    if (workerProcess.exitCode !== null || workerProcess.signalCode !== null) return resolve();
    workerProcess.once("exit", () => resolve());
  });
  if (workerProcess.pid !== undefined) {
    try {
      process.kill(-workerProcess.pid, "SIGTERM");
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ESRCH")) throw error;
    }
  }
  await exited;
};

export default async ({ provide }: TestProject) => {
  const globalSetupStartedAt = performance.now();
  await timeOperation("vite build", () => run("npx", ["vite", "build"]), globalSetupStartedAt);
  const persistTos = Array.from({ length: 3 }, () => mkdtempSync(`${tmpdir()}/retail-inventory-alert-e2e-`));
  await timeOperation("migrations", () => run("npx", ["wrangler", "d1", "migrations", "apply", "DB", "--local", "--persist-to", persistTos[0]]), globalSetupStartedAt);
  await timeOperation("seed", () => seed(persistTos[0]), globalSetupStartedAt);
  persistTos.slice(1).forEach((persistTo) => cpSync(persistTos[0], persistTo, { recursive: true }));
  const startedWorkers = [
    await startWorker(true, false, persistTos[0], globalSetupStartedAt),
    await startWorker(false, false, persistTos[1], globalSetupStartedAt),
    await startWorker(true, true, persistTos[2], globalSetupStartedAt),
  ];
  provide("saasOnWorker", startedWorkers[0].connection);
  provide("saasOffWorker", startedWorkers[1].connection);
  provide("demandForecastOnWorker", startedWorkers[2].connection);
  return async () => {
    await Promise.all(startedWorkers.map(({ process: workerProcess }) => stopWorker(workerProcess)));
    persistTos.forEach((persistTo) => rmSync(persistTo, { recursive: true, force: true }));
  };
};
