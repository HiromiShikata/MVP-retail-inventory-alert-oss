import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const config = JSON.parse(readFileSync(new URL("../../wrangler.jsonc", import.meta.url), "utf8")) as {
  ratelimits?: { name: string; namespace_id: string; simple: { limit: number; period: number } }[];
  vars?: Record<string, string>;
};

describe("production wrangler configuration", () => {
  it.each(["LOGIN_IP_USER_LIMITER", "LOGIN_IP_LIMITER", "TWO_FACTOR_PASSWORD_LIMITER"])(
    "declares the %s rate limiting binding",
    (name) => {
      const binding = config.ratelimits?.find((entry) => entry.name === name);
      expect(binding).toBeDefined();
      expect(binding?.namespace_id).toMatch(/^[1-9][0-9]*$/);
    },
  );

  it("declares the login limits as 10 and 60 attempts per minute", () => {
    expect(config.ratelimits?.find((entry) => entry.name === "LOGIN_IP_USER_LIMITER")?.simple).toEqual({ limit: 10, period: 60 });
    expect(config.ratelimits?.find((entry) => entry.name === "LOGIN_IP_LIMITER")?.simple).toEqual({ limit: 60, period: 60 });
  });

  it("does not turn off the limits for production", () => {
    expect(config.vars?.RATE_LIMITS_DISABLED_FOR_LOCAL_DEVELOPMENT).toBeUndefined();
  });
});
