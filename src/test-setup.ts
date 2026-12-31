import { cleanup } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach } from "vitest";

if (!globalThis.crypto?.subtle) {
  const nodeCrypto = await import("node:crypto");
  Object.defineProperty(globalThis, "crypto", { configurable: true, value: nodeCrypto.webcrypto });
}

afterEach(cleanup);
