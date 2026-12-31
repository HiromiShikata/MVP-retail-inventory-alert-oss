import { inject } from "vitest";

export type LocalWorkerConnection = Readonly<{
  port: number;
}>;

declare module "vitest" {
  interface ProvidedContext {
    saasOnWorker: LocalWorkerConnection;
    saasOffWorker: LocalWorkerConnection;
  }
}

export const getWorker = (saasEnabled: boolean) =>
  inject(saasEnabled ? "saasOnWorker" : "saasOffWorker");
