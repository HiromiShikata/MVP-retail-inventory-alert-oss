import { readFileSync } from "node:fs";
import { join } from "node:path";
import { it, expect } from "vitest";

const packages = [
  ["esbuild", "0.25.0"],
  ["@eslint/plugin-kit", "0.3.4"],
  ["minimatch", "11.0.10"],
  ["storybook", "8.6.20"],
  ["tinypool", "2.1.2"],
  ["vite", "6.4.6"],
  ["vitest", "4.1.12"],
  ["@vitest/mocker", "4.1.12"],
] as const;

const compareVersions = (left: string, right: string) => {
  const leftParts = left.split(".").map(Number);
  const rightParts = right.split(".").map(Number);

  for (let index = 0; index < 3; index += 1) {
    if (leftParts[index] !== rightParts[index]) {
      return leftParts[index] - rightParts[index];
    }
  }

  return 0;
};

it("resolves every advisory package copy to its minimum version", () => {
  const lockfile = JSON.parse(
    readFileSync(join(import.meta.dirname, "package-lock.json"), "utf8"),
  ) as { packages: Record<string, { version?: string }> };

  for (const [packageName, minimum] of packages) {
    const copies = Object.entries(lockfile.packages)
      .filter(([path]) => path.split("node_modules/").at(-1) === packageName)
      .map(([path, packageInfo]) => ({ path, version: packageInfo.version }));

    expect(
      copies.length,
      `${packageName} must have at least one locked copy`,
    ).toBeGreaterThan(0);

    for (const { path, version } of copies) {
      expect(
        version && compareVersions(version, minimum) >= 0,
        `${packageName} at ${path} resolves to ${version}; expected at least ${minimum}`,
      ).toBe(true);
    }
  }
});

const patchedMinimums = [
  ["tar", "8.0.2"],
  ["glob", "14.0.6"],
  ["undici", "7.30.1"],
  ["sharp", "0.35.5"],
  ["ws", "8.23.0"],
  ["zod", "4.6.6"],
] as const;

it("resolves every locked copy of a Dependabot-alerted package to a patched version", () => {
  const lockfile = JSON.parse(
    readFileSync(join(import.meta.dirname, "package-lock.json"), "utf8"),
  ) as { packages: Record<string, { version?: string }> };

  for (const [packageName, patchedMinimum] of patchedMinimums) {
    const copies = Object.entries(lockfile.packages)
      .filter(([path]) => path.split("node_modules/").at(-1) === packageName)
      .map(([path, packageInfo]) => ({ path, version: packageInfo.version }));

    for (const { path, version } of copies) {
      expect(
        version && compareVersions(version, patchedMinimum) >= 0,
        `${packageName} at ${path} resolves to ${version}; expected at least ${patchedMinimum}`,
      ).toBe(true);
    }
  }
});
