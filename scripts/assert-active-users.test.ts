import { afterAll, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const script = join(process.cwd(), "scripts", "assert-active-users.sh");
const temporaryDirectories: string[] = [];

afterAll(() => {
  for (const directory of temporaryDirectories) {
    rmSync(directory, { recursive: true, force: true });
  }
});

const fixture = (contents: string): string => {
  const directory = mkdtempSync(join(tmpdir(), "assert-active-users-"));
  temporaryDirectories.push(directory);
  const file = join(directory, "wrangler.json");
  writeFileSync(file, contents);
  return file;
};

const run = (file: string) => spawnSync("bash", [script, file], { encoding: "utf8" });

const cases = [
  { name: "one active user", contents: '[{"results":[{"activeUsers":3}],"success":true,"meta":{}}]', ok: true },
  { name: "zero active users", contents: '[{"results":[{"activeUsers":0}],"success":true,"meta":{}}]', ok: false },
  { name: "malformed JSON", contents: "not json", ok: false },
  { name: "missing activeUsers field", contents: '[{"results":[{}],"success":true,"meta":{}}]', ok: false },
];

describe("assert-active-users.sh", () => {
  it.each(cases)("$name", ({ contents, ok }) => {
    const result = run(fixture(contents));

    expect(result.status === 0).toBe(ok);
    if (ok) {
      expect(result.stdout).toContain("3 active users");
    } else {
      expect(result.stderr).toContain("no active users");
    }
  });

  it("rejects a missing file", () => {
    const result = run(join(tmpdir(), "assert-active-users-file-does-not-exist.json"));

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("no active users");
  });
});
