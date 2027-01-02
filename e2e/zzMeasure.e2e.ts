import { test, expect } from "vitest";
import { getWorker } from "./workerContext";

const paths = ["/api/dashboard", "/api/alerts", "/api/inventory", "/api/products"];

test("breakdown of /api/products response time", async () => {
  const base = `http://127.0.0.1:${getWorker(true, true).port}`;
  const login = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: base },
    body: JSON.stringify({ userId: "fictional-demand-owner", password: process.env.E2E_SHARED_PASSWORD }),
  });
  expect(login.status).toBe(200);
  const cookie = login.headers.get("set-cookie")!.split(";")[0];
  const timed = async (path: string) => {
    const startedAt = performance.now();
    const response = await fetch(`${base}${path}`, { headers: { cookie } });
    await response.arrayBuffer();
    expect(response.status).toBe(200);
    return Math.round(performance.now() - startedAt);
  };
  const first = await timed("/api/products");
  const alone: number[] = [];
  for (let index = 0; index < 10; index++) alone.push(await timed("/api/products"));
  const together: number[][] = [];
  for (let index = 0; index < 10; index++) together.push(await Promise.all(paths.map(timed)));
  console.log(`MEASURE ${JSON.stringify({ first, alone, together })}`);
});
