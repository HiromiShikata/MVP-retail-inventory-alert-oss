import { afterEach, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";

const script = join(process.cwd(), "scripts", "chromium-with-system-libraries.sh");
const createdDirectories: string[] = [];

const isolatedEnvironment = (): NodeJS.ProcessEnv => {
  const environment = { ...process.env };
  environment.PATH = "/usr/bin:/bin";
  delete environment.SYSTEM_ROOT;
  return environment;
};

const createEnvironment = (): { root: string; bin: string; log: string; environment: NodeJS.ProcessEnv } => {
  const directory = mkdtempSync(join(tmpdir(), "chromium-with-system-libraries-"));
  createdDirectories.push(directory);
  const root = join(directory, "root");
  const bin = join(directory, "bin");
  const log = join(directory, "commands.log");
  mkdirSync(root, { recursive: true });
  mkdirSync(bin, { recursive: true });
  writeFileSync(log, "");
  const environment = isolatedEnvironment();
  environment.PATH = `${bin}:${environment.PATH}`;
  environment.SYSTEM_ROOT = root;
  environment.CHROMIUM_TEST_LOG = log;
  return { root, bin, log, environment };
};

const writeExecutable = (path: string, contents: string): void => {
  writeFileSync(path, `#!/usr/bin/env bash\nset -euo pipefail\n${contents}`);
  chmodSync(path, 0o755);
};

const installCommonFakes = (environment: ReturnType<typeof createEnvironment>): void => {
  writeExecutable(join(environment.bin, "sudo"), 'printf "sudo %s\\n" "$*" >> "$CHROMIUM_TEST_LOG"\n"$@"\n');
  writeExecutable(join(environment.bin, "ldconfig"), 'printf "ldconfig\\n" >> "$CHROMIUM_TEST_LOG"\n');
  writeExecutable(join(environment.bin, "node"), 'printf "node %s\\n" "$*" >> "$CHROMIUM_TEST_LOG"\nprintf "1.2.3\\n"\n');
};

const run = (args: string[], environment: NodeJS.ProcessEnv): string =>
  execFileSync("bash", [script, ...args], { encoding: "utf8", env: environment });

const runFailure = (args: string[], environment: NodeJS.ProcessEnv): { status: number; stderr: string } => {
  try {
    run(args, environment);
  } catch (error) {
    const processError = error as { status: number; stderr: Buffer | string };
    return { status: processError.status, stderr: processError.stderr.toString() };
  }
  throw new Error("Expected chromium-with-system-libraries.sh to fail");
};

const makeArchive = (sourceRoot: string, archivePath: string): void => {
  mkdirSync(dirname(archivePath), { recursive: true });
  execFileSync("tar", ["-cf", archivePath, "-C", sourceRoot, "."]);
};

const listFiles = (root: string): string[] => {
  const paths: string[] = [];
  const visit = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory() && !entry.isSymbolicLink()) {
        visit(path);
      } else {
        paths.push(relative(root, path));
      }
    }
  };
  visit(root);
  return paths.sort();
};

const snapshot = (root: string): Record<string, { type: string; content?: string; target?: string }> =>
  Object.fromEntries(
    listFiles(root).map((path) => {
      const absolutePath = join(root, path);
      const stats = lstatSync(absolutePath);
      if (stats.isSymbolicLink()) {
        return [path, { type: "symlink", target: readlinkSync(absolutePath) }];
      }
      return [path, { type: "file", content: readFileSync(absolutePath, "utf8") }];
    }),
  );

afterEach(() => {
  for (const directory of createdDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("chromium-with-system-libraries.sh key", () => {
  it("hashes the Playwright version and sorted package list", () => {
    const environment = createEnvironment();
    installCommonFakes(environment);
    writeExecutable(
      join(environment.bin, "dpkg-query"),
      'printf "zlib1g 1.3\\nlibc6 2.39\\n" >> "$CHROMIUM_TEST_LOG"\nprintf "zlib1g 1.3\\nlibc6 2.39\\n"\n',
    );
    const expected = createHash("sha256")
      .update("1.2.3\nlibc6 2.39\nzlib1g 1.3")
      .digest("hex");

    expect(run(["key"], environment.environment)).toBe(`${expected}\n`);
  });

  it("changes when the Playwright version changes", () => {
    const environment = createEnvironment();
    installCommonFakes(environment);
    writeExecutable(join(environment.bin, "dpkg-query"), 'printf "libc6 2.39\\n"\n');
    const first = run(["key"], environment.environment);
    writeExecutable(join(environment.bin, "node"), 'printf "1.2.4\\n"\n');

    expect(run(["key"], environment.environment)).not.toBe(first);
  });
});

describe("chromium-with-system-libraries.sh install", () => {
  it("restores a cache archive without invoking npx, apt, dpkg, or node", () => {
    const environment = createEnvironment();
    installCommonFakes(environment);
    const sourceRoot = join(environment.root, "source");
    const freshRoot = join(environment.root, "fresh");
    const archivePath = join(environment.root, "cache", "chromium.tar");
    mkdirSync(join(sourceRoot, "usr", "lib"), { recursive: true });
    mkdirSync(join(sourceRoot, "etc", "fonts"), { recursive: true });
    mkdirSync(join(sourceRoot, "var", "cache", "fontconfig"), { recursive: true });
    writeFileSync(join(sourceRoot, "usr", "lib", "libchromium.so"), "chromium");
    writeFileSync(join(sourceRoot, "etc", "fonts", "font.conf"), "font");
    writeFileSync(join(sourceRoot, "var", "cache", "fontconfig", "cache"), "generated");
    mkdirSync(join(sourceRoot, "usr", "lib", "nested"));
    writeFileSync(join(sourceRoot, "usr", "lib", "nested", "ignored?"), "nested");
    writeFileSync(join(sourceRoot, "usr", "lib", "libalias.so"), "target");
    execFileSync("ln", ["-s", "libalias.so", join(sourceRoot, "usr", "lib", "libalias-link.so")]);
    makeArchive(sourceRoot, archivePath);
    mkdirSync(freshRoot, { recursive: true });
    const cacheEnvironment = { ...environment.environment, SYSTEM_ROOT: freshRoot };
    writeExecutable(join(environment.bin, "npx"), 'printf "npx\\n" >> "$CHROMIUM_TEST_LOG"; exit 99');
    writeExecutable(join(environment.bin, "dpkg-query"), 'printf "dpkg-query\\n" >> "$CHROMIUM_TEST_LOG"; exit 99');
    writeExecutable(join(environment.bin, "dpkg"), 'printf "dpkg\\n" >> "$CHROMIUM_TEST_LOG"; exit 99');

    run(["install", archivePath], cacheEnvironment);

    expect(snapshot(freshRoot)).toEqual(snapshot(sourceRoot));
    expect(readFileSync(environment.log, "utf8")).toContain("ldconfig\n");
    expect(readFileSync(environment.log, "utf8")).not.toMatch(/npx|dpkg-query|dpkg|node/);
  });

  it("archives newly installed package files, changed package files, symlinks, and generated font files", () => {
    const environment = createEnvironment();
    installCommonFakes(environment);
    const archivePath = join(environment.root, "cache", "chromium.tar");
    const packageState = join(environment.root, "package-state");
    writeFileSync(packageState, "before");
    writeExecutable(
      join(environment.bin, "dpkg-query"),
      `state=$(cat "${packageState}")\nprintf '%s\\n' "dpkg-query $state" >> "$CHROMIUM_TEST_LOG"\nif [ "$state" = before ]; then printf 'stable 1.0\\nchanged 1.0\\n'; else printf 'stable 1.0\\nchanged 2.0\\nnew-package 1.0\\n'; fi\n`,
    );
    writeExecutable(
      join(environment.bin, "npx"),
      `printf 'npx %s\\n' "$*" >> "$CHROMIUM_TEST_LOG"\nmkdir -p "$SYSTEM_ROOT/usr/lib" "$SYSTEM_ROOT/etc/fonts" "$SYSTEM_ROOT/var/cache/fontconfig"\nprintf 'changed\\n' > "$SYSTEM_ROOT/usr/lib/changed.so"\nprintf 'new\\n' > "$SYSTEM_ROOT/usr/lib/new.so"\nprintf 'font\\n' > "$SYSTEM_ROOT/etc/fonts/generated.conf"\nprintf 'font-cache\\n' > "$SYSTEM_ROOT/var/cache/fontconfig/generated.cache"\nln -s changed.so "$SYSTEM_ROOT/usr/lib/changed-link.so"\nprintf 'after' > "${packageState}"\n`,
    );
    writeExecutable(
      join(environment.bin, "dpkg"),
      `printf 'dpkg %s\\n' "$*" >> "$CHROMIUM_TEST_LOG"\nprintf '%s\\n' /usr/lib/changed.so /usr/lib/changed-link.so /usr/lib/new.so\n`,
    );

    run(["install", archivePath], environment.environment);

    const commandLog = readFileSync(environment.log, "utf8");
    expect(commandLog).toContain("dpkg -L changed\n");
    expect(commandLog).toContain("dpkg -L new-package\n");
    expect(commandLog).not.toContain("dpkg -L stable\n");

    const restoredRoot = join(environment.root, "restored");
    mkdirSync(restoredRoot, { recursive: true });
    run(["install", archivePath], { ...environment.environment, SYSTEM_ROOT: restoredRoot });
    expect(snapshot(restoredRoot)).toEqual({
      "etc/fonts/generated.conf": { type: "file", content: "font\n" },
      "usr/lib/changed-link.so": { type: "symlink", target: "changed.so" },
      "usr/lib/changed.so": { type: "file", content: "changed\n" },
      "usr/lib/new.so": { type: "file", content: "new\n" },
      "var/cache/fontconfig/generated.cache": { type: "file", content: "font-cache\n" },
    });
  });

  it("keeps a destination lib symlink while restoring files archived under lib", () => {
    const environment = createEnvironment();
    installCommonFakes(environment);
    const sourceRoot = join(environment.root, "source");
    const destinationRoot = join(environment.root, "destination");
    const archivePath = join(environment.root, "cache", "chromium.tar");
    mkdirSync(join(sourceRoot, "lib"), { recursive: true });
    writeFileSync(join(sourceRoot, "lib", "libchromium.so"), "chromium");
    makeArchive(sourceRoot, archivePath);
    mkdirSync(join(destinationRoot, "usr", "lib"), { recursive: true });
    execFileSync("ln", ["-s", "usr/lib", join(destinationRoot, "lib")]);

    run(["install", archivePath], { ...environment.environment, SYSTEM_ROOT: destinationRoot });

    expect(lstatSync(join(destinationRoot, "lib")).isSymbolicLink()).toBe(true);
    expect(readlinkSync(join(destinationRoot, "lib"))).toBe("usr/lib");
    expect(readFileSync(join(destinationRoot, "usr", "lib", "libchromium.so"), "utf8")).toBe("chromium");
  });

  it("leaves no archive when the dependency installation fails", () => {
    const environment = createEnvironment();
    installCommonFakes(environment);
    const archivePath = join(environment.root, "cache", "chromium.tar");
    writeExecutable(join(environment.bin, "dpkg-query"), 'printf "installed 1.0\\n"\n');
    writeExecutable(join(environment.bin, "npx"), 'printf "npx\\n" >> "$CHROMIUM_TEST_LOG"; exit 7');

    const result = runFailure(["install", archivePath], environment.environment);

    expect(result.status).toBe(7);
    expect(readFileSync(environment.log, "utf8")).toContain("npx\n");
    expect(existsSync(archivePath)).toBe(false);
    expect(existsSync(`${archivePath}.tmp`)).toBe(false);
  });

  it("leaves no archive when listing a newly installed package fails", () => {
    const environment = createEnvironment();
    installCommonFakes(environment);
    const archivePath = join(environment.root, "cache", "chromium.tar");
    const packageState = join(environment.root, "package-state");
    writeFileSync(packageState, "before");
    writeExecutable(
      join(environment.bin, "dpkg-query"),
      `state=$(cat "${packageState}")
printf '%s\\n' "stable 1.0" >> "$CHROMIUM_TEST_LOG"
if [ "$state" = before ]; then printf 'stable 1.0\\n'; else printf 'stable 1.0\\nnew-package 1.0\\n'; fi
`,
    );
    writeExecutable(
      join(environment.bin, "npx"),
      `mkdir -p "$SYSTEM_ROOT/usr/lib"
printf 'new\\n' > "$SYSTEM_ROOT/usr/lib/new.so"
printf 'after' > "${packageState}"
`,
    );
    writeExecutable(
      join(environment.bin, "dpkg"),
      'printf "dpkg %s\\n" "$*" >> "$CHROMIUM_TEST_LOG"; printf "%s\\n" /usr/lib/new.so; exit 23\n',
    );

    const result = runFailure(["install", archivePath], environment.environment);

    expect(result.status).toBe(23);
    expect(readFileSync(environment.log, "utf8")).toContain("dpkg -L new-package\n");
    expect(existsSync(archivePath)).toBe(false);
    expect(existsSync(`${archivePath}.tmp`)).toBe(false);
  });

  it.each([["", []], ["unknown", ["unknown"]], ["install", ["install"]]])(
    "rejects invalid arguments (%s)",
    (_name, args) => {
      const environment = createEnvironment();
      const result = runFailure(args, environment.environment);

      expect(result.status).not.toBe(0);
      expect(result.stderr).toMatch(/usage/i);
    },
  );
});
