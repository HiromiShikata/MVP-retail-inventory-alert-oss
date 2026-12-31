import type { MailMessage, MailSendResult, MailSender } from "../../usecases/mailSender";

const REGION = "ap-northeast-1";
const SERVICE = "ses";
const HOST = `email.${REGION}.amazonaws.com`;
const PATH = "/v2/email/outbound-emails";
const encoder = new TextEncoder();

const hex = (bytes: ArrayBuffer | Uint8Array) =>
  [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");

const sha256Hex = async (text: string) => hex(await crypto.subtle.digest("SHA-256", encoder.encode(text)));

async function hmac(key: ArrayBuffer | Uint8Array<ArrayBuffer>, text: string): Promise<ArrayBuffer> {
  const cryptoKey = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return crypto.subtle.sign("HMAC", cryptoKey, encoder.encode(text));
}

export async function signAwsV4(input: {
  method: string;
  path: string;
  headers: Record<string, string>;
  body: string;
  region: string;
  service: string;
  amzDate: string;
  accessKeyId: string;
  secretAccessKey: string;
}): Promise<string> {
  const names = Object.keys(input.headers).sort();
  const canonicalHeaders = names.map((name) => `${name}:${input.headers[name].trim()}\n`).join("");
  const signedHeaders = names.join(";");
  const canonicalRequest = [
    input.method,
    input.path,
    "",
    canonicalHeaders,
    signedHeaders,
    await sha256Hex(input.body),
  ].join("\n");
  const date = input.amzDate.slice(0, 8);
  const scope = `${date}/${input.region}/${input.service}/aws4_request`;
  const stringToSign = ["AWS4-HMAC-SHA256", input.amzDate, scope, await sha256Hex(canonicalRequest)].join("\n");
  const kDate = await hmac(encoder.encode(`AWS4${input.secretAccessKey}`), date);
  const kRegion = await hmac(kDate, input.region);
  const kService = await hmac(kRegion, input.service);
  const kSigning = await hmac(kService, "aws4_request");
  const signature = hex(await hmac(kSigning, stringToSign));
  return `AWS4-HMAC-SHA256 Credential=${input.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
}

export type AmazonSesConfig = { accessKeyId: string; secretAccessKey: string; fromAddress: string };

export class AmazonSesMailSender implements MailSender {
  constructor(
    private readonly config: AmazonSesConfig,
    private readonly fetcher: typeof fetch = (input, init) => fetch(input, init),
    private readonly now: () => Date = () => new Date(),
  ) {}

  async send(message: MailMessage): Promise<MailSendResult> {
    const body = JSON.stringify({
      FromEmailAddress: this.config.fromAddress,
      Destination: { ToAddresses: [message.to] },
      Content: {
        Simple: {
          Subject: { Data: message.subject, Charset: "UTF-8" },
          Body: { Text: { Data: message.text, Charset: "UTF-8" } },
        },
      },
    });
    const amzDate = this.now().toISOString().replace(/[-:]|\.\d{3}/g, "");
    try {
      const authorization = await signAwsV4({
        method: "POST",
        path: PATH,
        headers: { "content-type": "application/json", host: HOST, "x-amz-date": amzDate },
        body,
        region: REGION,
        service: SERVICE,
        amzDate,
        accessKeyId: this.config.accessKeyId,
        secretAccessKey: this.config.secretAccessKey,
      });
      const response = await this.fetcher(`https://${HOST}${PATH}`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-amz-date": amzDate, authorization },
        body,
      });
      return response.ok ? { ok: true } : { ok: false, reason: "send_failed" };
    } catch {
      return { ok: false, reason: "send_failed" };
    }
  }
}
