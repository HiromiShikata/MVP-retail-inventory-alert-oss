/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import {
  buildTotpOtpauthUri,
  createRecoveryCodes,
  createTotpSecret,
  decodeBase32,
  encodeBase32,
  normalizeRecoveryCode,
  RECOVERY_CODE_COUNT,
  totpCodeAtCounter,
  verifyTotpCode,
} from "./totp";

const RFC6238_APPENDIX_B_BASE32 = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";

describe("base32", () => {
  it("round-trips arbitrary bytes", () => {
    const bytes = Uint8Array.from([0, 1, 2, 127, 128, 254, 255]);
    expect(Array.from(decodeBase32(encodeBase32(bytes)))).toEqual(
      Array.from(bytes),
    );
  });

  it("encodes the RFC 4648 example", () => {
    expect(encodeBase32(new TextEncoder().encode("12345678901234567890"))).toBe(
      RFC6238_APPENDIX_B_BASE32,
    );
  });

  it("rejects characters outside the alphabet", () => {
    expect(() => decodeBase32("ABC1")).toThrow("不正な秘密鍵です");
  });
});

describe("totpCodeAtCounter", () => {
  const vectors: { seconds: number; expected: string }[] = [
    { seconds: 59, expected: "94287082" },
    { seconds: 1111111109, expected: "07081804" },
    { seconds: 1111111111, expected: "14050471" },
    { seconds: 1234567890, expected: "89005924" },
    { seconds: 2000000000, expected: "69279037" },
    { seconds: 20000000000, expected: "65353130" },
  ];

  it.each(vectors)(
    "matches the RFC 6238 vector at T=$seconds",
    async ({ seconds, expected }) => {
      const counter = Math.floor(seconds / 30);
      expect(await totpCodeAtCounter(RFC6238_APPENDIX_B_BASE32, counter, 8)).toBe(
        expected,
      );
    },
  );

  it("pads six-digit codes with leading zeros", async () => {
    const code = await totpCodeAtCounter(RFC6238_APPENDIX_B_BASE32, 1, 6);
    expect(code).toMatch(/^\d{6}$/);
    expect(code).toBe("287082");
  });
});

describe("verifyTotpCode", () => {
  const secret = RFC6238_APPENDIX_B_BASE32;
  const epoch = 59_000;
  const table: {
    name: string;
    code: string;
    afterCounter: number | null;
    expected: number | null;
  }[] = [
    {
      name: "current step matches",
      code: "287082",
      afterCounter: null,
      expected: 1,
    },
    {
      name: "wrong code is rejected",
      code: "000000",
      afterCounter: null,
      expected: null,
    },
    {
      name: "non-six-digit input is rejected",
      code: "28708",
      afterCounter: null,
      expected: null,
    },
    {
      name: "replay of an accepted step is rejected",
      code: "287082",
      afterCounter: 1,
      expected: null,
    },
  ];

  it.each(table)("$name", async ({ code, afterCounter, expected }) => {
    expect(
      await verifyTotpCode({
        secretBase32: secret,
        code,
        epochMilliseconds: epoch,
        afterCounter,
      }),
    ).toBe(expected);
  });

  it("accepts the previous step within the window", async () => {
    const previousCode = await totpCodeAtCounter(secret, 0, 6);
    expect(
      await verifyTotpCode({
        secretBase32: secret,
        code: previousCode,
        epochMilliseconds: epoch,
        afterCounter: null,
      }),
    ).toBe(0);
  });

  it("rejects a step two steps away", async () => {
    const farCode = await totpCodeAtCounter(secret, 3, 6);
    expect(
      await verifyTotpCode({
        secretBase32: secret,
        code: farCode,
        epochMilliseconds: epoch,
        afterCounter: null,
      }),
    ).toBeNull();
  });
});

describe("buildTotpOtpauthUri", () => {
  it("encodes issuer, account and parameters", () => {
    const uri = buildTotpOtpauthUri({
      issuer: "在庫アラート",
      accountName: "owner",
      secretBase32: "ABC234",
    });
    expect(uri).toBe(
      "otpauth://totp/%E5%9C%A8%E5%BA%AB%E3%82%A2%E3%83%A9%E3%83%BC%E3%83%88%3Aowner?secret=ABC234&issuer=%E5%9C%A8%E5%BA%AB%E3%82%A2%E3%83%A9%E3%83%BC%E3%83%88&algorithm=SHA1&digits=6&period=30",
    );
  });
});

describe("secrets and recovery codes", () => {
  it("creates a 160-bit base32 secret", () => {
    expect(createTotpSecret()).toMatch(/^[A-Z2-7]{32}$/);
  });

  it("creates the required number of distinct recovery codes in xxxx-xxxx form", () => {
    const codes = createRecoveryCodes();
    expect(codes).toHaveLength(RECOVERY_CODE_COUNT);
    expect(new Set(codes).size).toBe(RECOVERY_CODE_COUNT);
    for (const code of codes) expect(code).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}$/);
  });

  it.each([
    { input: " ABCD-efgh ", expected: "abcd-efgh" },
    { input: "abcd efgh", expected: "abcdefgh" },
  ])("normalizes recovery code $input", ({ input, expected }) => {
    expect(normalizeRecoveryCode(input)).toBe(expected);
  });
});
