export const LOGIN_BODY_LIMIT_BYTES = 16 * 1024;
export const API_BODY_LIMIT_BYTES = 10 * 1024 * 1024;

export class PayloadTooLargeError extends Error {}

const readBoundedBytes = async (request: Request, maxBytes: number): Promise<Uint8Array<ArrayBuffer>> => {
  const declared = request.headers.get("content-length");
  if (declared !== null && Number(declared) > maxBytes) throw new PayloadTooLargeError();
  if (request.body === null) return new Uint8Array(new ArrayBuffer(0));
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) break;
    received += chunk.value.byteLength;
    if (received > maxBytes) {
      await reader.cancel();
      throw new PayloadTooLargeError();
    }
    chunks.push(chunk.value);
  }
  const bytes = new Uint8Array(new ArrayBuffer(received));
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
};

export const withBodyLimit = async (request: Request, maxBytes: number): Promise<Request> => {
  if (request.method === "GET" || request.method === "HEAD") return request;
  const bytes = await readBoundedBytes(request, maxBytes);
  const headers = new Headers(request.headers);
  headers.delete("content-length");
  return new Request(request.url, {
    method: request.method,
    headers,
    body: bytes.byteLength === 0 ? undefined : bytes,
  });
};
