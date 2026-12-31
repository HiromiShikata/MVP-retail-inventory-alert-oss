import { inject } from "vitest";

export type LocalWorkerConnection = Readonly<{
  port: number;
}>;

declare module "vitest" {
  interface ProvidedContext {
    saasOnWorker: LocalWorkerConnection;
    saasOffWorker: LocalWorkerConnection;
    demandForecastOnWorker: LocalWorkerConnection;
  }
}

export const getWorker = (saasEnabled: boolean, demandForecastEnabled = false) =>
  inject(demandForecastEnabled ? "demandForecastOnWorker" : saasEnabled ? "saasOnWorker" : "saasOffWorker");
