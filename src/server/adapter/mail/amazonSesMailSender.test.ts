import { describe, expect, it, vi } from "vitest";
import { AmazonSesMailSender, signAwsV4 } from "./amazonSesMailSender";

const secretAccessKey = "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY";
const now = () => new Date("2026-12-30T04:00:00.000Z");
const message = { to: "operator@example.com", subject: "件名", text: "本文" };

describe("signAwsV4", () => {
  it("matches the AWS documented get-vanilla signature", async () => {
    const authorization = await signAwsV4({
      method: "GET",
      path: "/",
      headers: { host: "example.amazonaws.com", "x-amz-date": "20150830T123600Z" },
      body: "",
      region: "us-east-1",
      service: "service",
      amzDate: "20150830T123600Z",
      accessKeyId: "AKIDEXAMPLE",
      secretAccessKey,
    });
    expect(authorization).toBe(
      "AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20150830/us-east-1/service/aws4_request, SignedHeaders=host;x-amz-date, Signature=5fa00fa31553b73ebf1942676e86291e8372ff2a2260956d9b8aae1d763fbf31",
    );
  });
});

describe("AmazonSesMailSender.send", () => {
  it("maps the HTTP outcome to a send result", async () => {
    const cases: { name: string; fetcher: () => Promise<Response>; expected: unknown }[] = [
      { name: "2xx is sent", fetcher: async () => new Response("{}", { status: 200 }), expected: { ok: true } },
      { name: "non-2xx is send_failed", fetcher: async () => new Response("denied", { status: 403 }), expected: { ok: false, reason: "send_failed" } },
      { name: "a network error is send_failed", fetcher: async () => { throw new Error("network"); }, expected: { ok: false, reason: "send_failed" } },
    ];
    for (const c of cases) {
      const sender = new AmazonSesMailSender(
        { accessKeyId: "AKIDEXAMPLE", secretAccessKey, fromAddress: "from@example.com" },
        vi.fn(c.fetcher) as unknown as typeof fetch,
        now,
      );
      expect(await sender.send(message), c.name).toEqual(c.expected);
    }
  });

  it("posts the SESv2 SendEmail body to the Tokyo endpoint with a SigV4 Authorization header and no secret", async () => {
    const fetcher = vi.fn(async () => new Response("{}", { status: 200 }));
    const sender = new AmazonSesMailSender(
      { accessKeyId: "AKIDEXAMPLE", secretAccessKey, fromAddress: "from@example.com" },
      fetcher as unknown as typeof fetch,
      now,
    );
    await sender.send(message);
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://email.ap-northeast-1.amazonaws.com/v2/email/outbound-emails");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({
      FromEmailAddress: "from@example.com",
      Destination: { ToAddresses: ["operator@example.com"] },
      Content: {
        Simple: {
          Subject: { Data: "件名", Charset: "UTF-8" },
          Body: { Text: { Data: "本文", Charset: "UTF-8" } },
        },
      },
    });
    const headers = init.headers as Record<string, string>;
    expect(headers["x-amz-date"]).toBe("20261230T040000Z");
    expect(headers["content-type"]).toBe("application/json");
    expect(headers.authorization).toMatch(
      /^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE\/20261230\/ap-northeast-1\/ses\/aws4_request, SignedHeaders=content-type;host;x-amz-date, Signature=[0-9a-f]{64}$/,
    );
    expect(JSON.stringify(init)).not.toContain(secretAccessKey);
  });
});
