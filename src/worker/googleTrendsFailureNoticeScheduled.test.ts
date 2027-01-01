import { afterEach, describe, expect, it, vi } from "vitest";
import * as trends from "../server/usecases/googleTrendsDailyFetch";
import * as notice from "../server/usecases/googleTrendsFailureNotice";
import worker from "./index";

vi.mock("../server/usecases/googleTrendsDailyFetch", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../server/usecases/googleTrendsDailyFetch")>()),
  runGoogleTrendsDailyPost: vi.fn(async () => undefined),
  runGoogleTrendsDailyReceive: vi.fn(async () => undefined),
}));

vi.mock("../server/usecases/googleTrendsFailureNotice", () => ({
  sendGoogleTrendsDailyFailureNotice: vi.fn(async () => undefined),
}));

vi.mock("./scheduled", () => ({ handleScheduledTenantDataDeletion: vi.fn() }));

const scheduledTime = Date.parse("2026-12-30T04:00:00Z");
const controller = (cron: string) => ({ cron, scheduledTime, noRetry: () => {} });
const assets = { fetch: async () => new Response() };

afterEach(() => {
  vi.clearAllMocks();
});

describe("Google Trends failure notice wiring", () => {
  it("sends the notice to the configured operator address after the 04:00 receive run", async () => {
    const env = { DB: {} as D1Database, ASSETS: assets, DATAFORSEO_LOGIN: "login", DATAFORSEO_PASSWORD: "password", OPERATOR_NOTICE_EMAIL: "operator@example.com" };
    await worker.scheduled(controller("0 4 * * *"), env);
    expect(trends.runGoogleTrendsDailyReceive).toHaveBeenCalledExactlyOnceWith(expect.anything(), new Date(scheduledTime));
    expect(notice.sendGoogleTrendsDailyFailureNotice).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ to: "operator@example.com" }),
      new Date(scheduledTime),
    );
  });

  it("does not send the notice from the 03:00 post run", async () => {
    const env = { DB: {} as D1Database, ASSETS: assets, OPERATOR_NOTICE_EMAIL: "operator@example.com" };
    await worker.scheduled(controller("0 3 * * *"), env);
    expect(notice.sendGoogleTrendsDailyFailureNotice).not.toHaveBeenCalled();
  });
});
