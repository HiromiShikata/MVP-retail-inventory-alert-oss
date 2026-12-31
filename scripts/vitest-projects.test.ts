import { execFileSync } from "node:child_process";
import { beforeAll, describe, expect, it } from "vitest";

const run = (command: string, args: string[]): string =>
  execFileSync(command, args, { encoding: "utf8" });

const trackedTestFiles = (): string[] =>
  run("git", [
    "ls-files",
    "*.test.ts",
    "*.test.tsx",
    "*.test.js",
    "*.test.jsx",
    "*.test.mjs",
    "*.test.cjs",
  ])
    .trim()
    .split("\n")
    .filter(
      (file) => file !== "" && !file.startsWith("src/server/integration/"),
    );

const listedTests = (): Map<string, string[]> => {
  const entries = run("npx", ["vitest", "list", "--filesOnly"])
    .trim()
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => {
      const match = /^\[([^\]]+)\] (.+)$/.exec(line);
      if (!match) throw new Error(`Unexpected vitest list entry: ${line}`);
      return { project: match[1], file: match[2] };
    });

  return entries.reduce((files, entry) => {
    files.set(entry.file, [...(files.get(entry.file) ?? []), entry.project]);
    return files;
  }, new Map<string, string[]>());
};

describe("vitest projects", () => {
  let actual: Map<string, string[]>;

  beforeAll(() => {
    actual = listedTests();
  }, 60000);

  it("collects each tracked non-integration test file exactly once", () => {
    const expected = trackedTestFiles();

    expect([...actual.keys()].sort()).toEqual(expected.sort());
    expect(
      [...actual.values()].every((projects) => projects.length === 1),
    ).toBe(true);
  });

  it("keeps non-DOM TypeScript tests out of jsdom and non-rendered TSX tests in jsdom", () => {
    for (const [file, projects] of actual) {
      if (/^src\/.*\.test\.ts$/.test(file))
        expect(projects).not.toContain("jsdom");
      if (
        /^src\/.*\.test\.tsx$/.test(file) &&
        !file.endsWith(".rendered.test.tsx")
      ) {
        expect(projects).toContain("jsdom");
      }
    }
  });
});
