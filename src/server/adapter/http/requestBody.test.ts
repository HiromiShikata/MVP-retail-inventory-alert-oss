import { describe, expect, it } from "vitest";
import { PayloadTooLargeError, withBodyLimit } from "./requestBody";

const binaryBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xff, 0xd8, 0xff, 0xe0, 0x80, 0xc3, 0x28]);

const streamOf = (bytes: Uint8Array) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });

describe("withBodyLimit", () => {
  it("passes binary request bodies through byte for byte", async () => {
    const request = new Request("https://test.local/api/vouchers/V-1/file", {
      method: "POST",
      headers: { "content-type": "image/png" },
      body: streamOf(binaryBytes),
      duplex: "half",
    } as RequestInit);
    const bounded = await withBodyLimit(request, 1024);
    expect(new Uint8Array(await bounded.arrayBuffer())).toEqual(binaryBytes);
  });

  it("rejects a body over the limit with PayloadTooLargeError", async () => {
    const request = new Request("https://test.local/api/vouchers/V-1/file", {
      method: "POST",
      body: streamOf(binaryBytes),
      duplex: "half",
    } as RequestInit);
    await expect(withBodyLimit(request, 10)).rejects.toBeInstanceOf(PayloadTooLargeError);
  });

  it("returns GET requests unchanged", async () => {
    const request = new Request("https://test.local/api/products");
    expect(await withBodyLimit(request, 10)).toBe(request);
  });
});
