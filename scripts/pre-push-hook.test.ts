import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const hook = join(process.cwd(), ".githooks", "pre-push");
const vitestCommand =
  "vitest run --changed origin/main --passWithNoTests --project jsdom --project unit-node --testTimeout=60000 --hookTimeout=60000 --maxWorkers=2";

const cases = [
  { name: "runs every step in order", npmExit: 0, npxExit: 0, expectedStatus: 0, expectedLines: [`npm run typecheck`, `npm run lint`, `npx ${vitestCommand}`] },
  { name: "stops after a failed typecheck", npmExit: 1, npxExit: 0, expectedStatus: 1, expectedLines: ["npm run typecheck"] },
  { name: "returns the failed vitest status", npmExit: 0, npxExit: 1, expectedStatus: 1, expectedLines: [`npm run typecheck`, `npm run lint`, `npx ${vitestCommand}`] },
];

describe("pre-push hook", () => {
  it("executes the configured commands", () => {
    for (const testCase of cases) {
      const directory = mkdtempSync(join(tmpdir(), "pre-push-hook-"));
      const binDirectory = join(directory, "bin");
      const logPath = join(directory, "commands.log");
      mkdirSync(binDirectory);
      for (const name of ["npm", "npx"]) {
        writeFileSync(
          join(binDirectory, name),
          `#!/bin/sh
printf '%s %s\\n' '${name}' "$*" >> "$PRE_PUSH_HOOK_LOG"
exit "${name === "npm" ? "$PRE_PUSH_NPM_EXIT" : "$PRE_PUSH_NPX_EXIT"}"
`,
        );
        chmodSync(join(binDirectory, name), 0o755);
      }

      try {
        const result = spawnSync("sh", [hook], {
          env: {
            ...process.env,
            PATH: `${binDirectory}:${process.env.PATH ?? ""}`,
            CI: "1",
            PRE_PUSH_HOOK_LOG: logPath,
            PRE_PUSH_NPM_EXIT: String(testCase.npmExit),
            PRE_PUSH_NPX_EXIT: String(testCase.npxExit),
          },
          encoding: "utf8",
        });

        expect(result.status, testCase.name).toBe(testCase.expectedStatus);
        expect(readFileSync(logPath, "utf8").trim().split("\n"), testCase.name).toEqual(testCase.expectedLines);
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    }
  });
});
