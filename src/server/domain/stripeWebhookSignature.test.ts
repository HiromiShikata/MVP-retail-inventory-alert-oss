import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { STRIPE_SIGNATURE_TOLERANCE_SECONDS, verifyStripeSignature } from "./stripeWebhookSignature";

const SECRET = "whsec_test_secret";
const BODY = JSON.stringify({ id: "evt_1", type: "invoice.paid" });
const NOW = 1_800_000_000;
const sign = (timestamp: number, body: string, secret = SECRET) =>
  createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
const header = (timestamp: number, ...signatures: string[]) => `t=${timestamp},${signatures.map(value => `v1=${value}`).join(",")}`;

describe("verifyStripeSignature", () => {
  const cases: { name: string; signatureHeader: string | null; body?: string; secret?: string; now?: number; valid: boolean }[] = [
    { name: "a correct signature over the raw body is accepted", signatureHeader: header(NOW, sign(NOW, BODY)), valid: true },
    { name: "a missing header is rejected", signatureHeader: null, valid: false },
    { name: "a header without a timestamp is rejected", signatureHeader: `v1=${sign(NOW, BODY)}`, valid: false },
    { name: "a header without a v1 signature is rejected", signatureHeader: `t=${NOW}`, valid: false },
    { name: "a signature from another secret is rejected", signatureHeader: header(NOW, sign(NOW, BODY, "whsec_other")), valid: false },
    { name: "a tampered body is rejected", signatureHeader: header(NOW, sign(NOW, BODY)), body: BODY.replace("invoice.paid", "invoice.voided"), valid: false },
    { name: "an expired timestamp is rejected", signatureHeader: header(NOW - STRIPE_SIGNATURE_TOLERANCE_SECONDS - 1, sign(NOW - STRIPE_SIGNATURE_TOLERANCE_SECONDS - 1, BODY)), valid: false },
    { name: "a timestamp in the far future is rejected", signatureHeader: header(NOW + STRIPE_SIGNATURE_TOLERANCE_SECONDS + 1, sign(NOW + STRIPE_SIGNATURE_TOLERANCE_SECONDS + 1, BODY)), valid: false },
    { name: "a timestamp at the tolerance edge is accepted", signatureHeader: header(NOW - STRIPE_SIGNATURE_TOLERANCE_SECONDS, sign(NOW - STRIPE_SIGNATURE_TOLERANCE_SECONDS, BODY)), valid: true },
    { name: "one valid v1 among several is accepted", signatureHeader: header(NOW, "0".repeat(64), sign(NOW, BODY)), valid: true },
    { name: "a signature of the wrong length is rejected", signatureHeader: header(NOW, "abc"), valid: false },
  ];
  it.each(cases)("$name", async ({ signatureHeader, body, secret, now, valid }) => {
    const result = await verifyStripeSignature({ rawBody: body ?? BODY, signatureHeader, secret: secret ?? SECRET, nowSeconds: now ?? NOW });
    expect(result).toBe(valid);
  });
});
