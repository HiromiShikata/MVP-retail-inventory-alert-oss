import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const script = join(process.cwd(), "scripts", "export-d1-backup.sh");

const fakeNpx = `#!/usr/bin/env bash
printf '%s\\n' "$@" > "$FAKE_NPX_ARGV"
if [[ "\${FAKE_NPX_EXIT:-0}" != "0" ]]; then
  exit "$FAKE_NPX_EXIT"
fi
if [[ "$*" == *"d1 list"* ]]; then
  printf '[{"name":"retail-inventory-alert-prototype","uuid":"00000000-0000-4000-8000-000000000001"}]\\n'
  exit 0
fi
output=""
while (($#)); do
  if [[ "$1" == "--output" ]]; then
    output="$2"
    shift 2
  else
    shift
  fi
done
printf 'CREATE TABLE products (id TEXT);\\n' > "$output"
`;

const cases = [
  { name: "writes a backup and invokes the D1 export", exitCode: 0, argument: true, expectedOutput: true },
  { name: "returns the export failure without reporting a written backup", exitCode: 3, argument: true, expectedOutput: false },
  { name: "rejects a missing output path without invoking npx", exitCode: 0, argument: false, expectedOutput: false },
] as const;

describe("export-d1-backup.sh", () => {
  it.each(cases)("$name", ({ exitCode, argument, expectedOutput }) => {
    const temporaryDirectory = mkdtempSync(join(tmpdir(), "export-d1-backup-test-"));
    try {
      const binDirectory = join(temporaryDirectory, "bin");
      const outputPath = join(temporaryDirectory, "retail-inventory-alert.sql");
      const argvPath = join(temporaryDirectory, "npx-argv");
      const npxPath = join(binDirectory, "npx");
      execFileSync("mkdir", ["-p", binDirectory]);
      writeFileSync(npxPath, fakeNpx);
      chmodSync(npxPath, 0o755);
      const result = spawnSync("bash", argument ? [script, outputPath] : [script], {
        cwd: process.cwd(),
        encoding: "utf8",
        env: {
          ...process.env,
          PATH: `${binDirectory}:${process.env.PATH ?? ""}`,
          FAKE_NPX_ARGV: argvPath,
          FAKE_NPX_EXIT: String(exitCode),
        },
      });

      if (expectedOutput) {
        expect(result.status).toBe(0);
      } else {
        expect(result.status).not.toBe(0);
      }
      if (expectedOutput) {
        expect(existsSync(outputPath)).toBe(true);
        expect(statSync(outputPath).size).toBeGreaterThan(0);
        expect(readFileSync(argvPath, "utf8").trim().split("\n")).toEqual([
          "wrangler",
          "d1",
          "export",
          "00000000-0000-4000-8000-000000000001",
          "--remote",
          "--output",
          outputPath,
        ]);
        expect(result.stdout).toBe(`backup-written: ${outputPath}\n`);
      } else {
        expect(existsSync(outputPath)).toBe(false);
        if (argument) {
          expect(existsSync(argvPath)).toBe(true);
        } else {
          expect(existsSync(argvPath)).toBe(false);
        }
      }
    } finally {
      rmSync(temporaryDirectory, { recursive: true, force: true });
    }
  });
});
