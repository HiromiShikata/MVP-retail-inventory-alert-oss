import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import globalSetup from "./e2e-environment-setup";

const childProcessMocks = vi.hoisted(() => ({
  execFile: vi.fn((_command: string, _argumentsList: string[], callback: (error: Error | null, result: { stdout: string; stderr: string }) => void) => callback(null, { stdout: "", stderr: "" })),
  spawn: vi.fn(),
}));

vi.mock("node:child_process", () => childProcessMocks);

type WorkerProcess = EventEmitter & {
  pid: number;
  exitCode: number | null;
  signalCode: NodeJS.Signals | null;
};

const setupProject = (provide = vi.fn()) => ({ provide }) as never;

describe("e2e global setup", () => {
  let workerProcesses: WorkerProcess[];
  let processKill: ReturnType<typeof vi.spyOn>;
  let fetchMock: ReturnType<typeof vi.fn>;
  let commandEvents: string[];
  let workerDirectoriesAtSpawn: string[][];

  beforeEach(() => {
    workerProcesses = [];
    commandEvents = [];
    workerDirectoriesAtSpawn = [];
    let nextPid = 1000;

    childProcessMocks.execFile.mockImplementation(
      (
        command: string,
        argumentsList: string[],
        callback: (error: Error | null, result?: { stdout: string; stderr: string }) => void,
      ) => {
        const commandDescription = [command, ...argumentsList].join(" ");
        commandEvents.push(commandDescription);
        const persistToIndex = argumentsList.indexOf("--persist-to");
        const persistTo = argumentsList[persistToIndex + 1];
        if (argumentsList.includes("migrations")) {
          mkdirSync(join(persistTo, "v3/d1/db"), { recursive: true });
          writeFileSync(join(persistTo, "v3/d1/db/migrated-schema"), "migrated");
        }
        if (argumentsList.includes("execute")) {
          writeFileSync(join(persistTo, "v3/d1/db/seed-data"), "seeded");
        }
        callback(null, { stdout: "", stderr: "" });
      },
    );

    childProcessMocks.spawn.mockImplementation(
      (_command: string, argumentsList: string[]) => {
        const persistTo = argumentsList[argumentsList.indexOf("--persist-to") + 1];
        workerDirectoriesAtSpawn.push([
          join(persistTo, "v3/d1/db/migrated-schema"),
          join(persistTo, "v3/d1/db/seed-data"),
        ]);
        const workerProcess = Object.assign(new EventEmitter(), {
          pid: nextPid++,
          exitCode: null,
          signalCode: null,
        }) as WorkerProcess;
        workerProcesses.push(workerProcess);
        return workerProcess;
      },
    );

    fetchMock = vi.fn(async () => ({ status: 401 }));
    vi.stubGlobal("fetch", fetchMock);
    processKill = vi.spyOn(process, "kill").mockImplementation((pid) => {
      workerProcesses.find((workerProcess) => workerProcess.pid === Math.abs(pid))?.emit("exit");
      return true;
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("prepares each database once for one global setup", async () => {
    const teardown = await globalSetup(setupProject());

    try {
      expect(commandEvents.filter((command) => command.includes("d1 migrations apply"))).toHaveLength(1);
      expect(commandEvents.filter((command) => command.includes("d1 execute"))).toHaveLength(1);
    } finally {
      await teardown?.();
    }
  });

  it("builds before preparation, starts two isolated workers, and provides both ports", async () => {
    const provide = vi.fn();
    const teardown = await globalSetup(setupProject(provide));
    const spawnArguments = childProcessMocks.spawn.mock.calls.map(([, argumentsList]) => argumentsList as string[]);
    const workerPorts = spawnArguments.map((argumentsList) => argumentsList[argumentsList.indexOf("--port") + 1]);
    const workerDirectories = spawnArguments.map((argumentsList) => argumentsList[argumentsList.indexOf("--persist-to") + 1]);
    const buildIndex = commandEvents.findIndex((command) => command.includes("vite build"));
    const workerPortByVars = new Map(
      spawnArguments.map((argumentsList) => [
        argumentsList.filter((argument, index) => argumentsList[index - 1] === "--var").join("|"),
        Number(argumentsList[argumentsList.indexOf("--port") + 1]),
      ]),
    );

    try {
      expect(childProcessMocks.spawn).toHaveBeenCalledTimes(3);
      expect(new Set(workerDirectories)).toHaveLength(3);
      expect(new Set(workerPorts)).toHaveLength(3);
      expect(spawnArguments.map((argumentsList) => argumentsList[argumentsList.indexOf("--var") + 1]).sort()).toEqual([
        "SAAS_ENABLED:false",
        "SAAS_ENABLED:true",
        "SAAS_ENABLED:true",
      ]);
      spawnArguments.forEach((argumentsList) => {
        const varValues = argumentsList.filter((_, index) => argumentsList[index - 1] === "--var");
        expect(varValues).toContain("STRIPE_WEBHOOK_SECRET:whsec_e2e_local");
      });
      expect(commandEvents.findIndex((command) => command.includes("d1 migrations apply"))).toBeGreaterThan(buildIndex);
      expect(commandEvents.findIndex((command) => command.includes("d1 execute"))).toBeGreaterThan(buildIndex);
      expect(workerDirectoriesAtSpawn).toHaveLength(3);
      workerDirectoriesAtSpawn.flat().forEach((file) => expect(existsSync(file)).toBe(true));
      expect(provide).toHaveBeenCalledWith("saasOnWorker", { port: workerPortByVars.get("SAAS_ENABLED:true|DEMAND_FORECAST_ENABLED:false|STRIPE_WEBHOOK_SECRET:whsec_e2e_local") });
      expect(provide).toHaveBeenCalledWith("saasOffWorker", { port: workerPortByVars.get("SAAS_ENABLED:false|DEMAND_FORECAST_ENABLED:false|STRIPE_WEBHOOK_SECRET:whsec_e2e_local") });
      expect(provide).toHaveBeenCalledWith("demandForecastOnWorker", { port: workerPortByVars.get("SAAS_ENABLED:true|DEMAND_FORECAST_ENABLED:true|STRIPE_WEBHOOK_SECRET:whsec_e2e_local") });

      const firstDirectory = workerDirectories[0];
      const secondDirectory = workerDirectories[1];
      writeFileSync(join(firstDirectory, "only-on-first-worker"), "first");
      expect(existsSync(join(secondDirectory, "only-on-first-worker"))).toBe(false);
      writeFileSync(join(firstDirectory, "v3/d1/db/seed-data"), "changed-first");
      expect(readFileSync(join(secondDirectory, "v3/d1/db/seed-data"), "utf8")).toBe("seeded");
    } finally {
      await teardown?.();
    }
    expect(processKill).toHaveBeenCalledTimes(3);
    workerDirectories.forEach((directory) => expect(existsSync(directory)).toBe(false));
  });

  it.each(["migrations", "execute"] as const)("rejects a failing %s command before spawning workers", async (failingCommand) => {
    childProcessMocks.execFile.mockImplementation(
      (
        command: string,
        argumentsList: string[],
        callback: (error: Error | null, result?: { stdout: string; stderr: string }) => void,
      ) => {
        if (argumentsList.includes(failingCommand)) {
          callback(new Error(`${failingCommand} failed`));
          return;
        }
        callback(null, { stdout: "", stderr: "" });
      },
    );
    await expect(globalSetup(setupProject())).rejects.toThrow(`${failingCommand} failed`);
    expect(childProcessMocks.spawn).not.toHaveBeenCalled();
  });

  it("rejects when a worker never answers 401 without waiting for real time", async () => {
    let resolveFirstFetch: ((response: { status: number }) => void) | undefined;
    const spawnImplementation = childProcessMocks.spawn.getMockImplementation();
    const workerSpawned = new Promise<void>((resolve) => {
      childProcessMocks.spawn.mockImplementation((...argumentsList) => {
        vi.useFakeTimers({ toFake: ["setTimeout", "Date"] });
        vi.setSystemTime(0);
        resolve();
        return spawnImplementation!(...argumentsList);
      });
    });
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => {
      resolveFirstFetch = resolve;
    })).mockResolvedValue({ status: 200 });
    const setupPromise = globalSetup(setupProject());

    await workerSpawned;
    resolveFirstFetch!({ status: 200 });
    const setupRejection = expect(setupPromise).rejects.toThrow(/^Worker did not start on port \d+$/);
    await vi.advanceTimersByTimeAsync(20_000);
    await setupRejection;
  });
});
