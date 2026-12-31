import { afterAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const script = join(process.cwd(), "scripts", "select-rendered-tests.sh");
const identity = ["-c", "user.name=HiromiShikata", "-c", "user.email=owner@example.com"];
const createdRepos: string[] = [];

const isolatedGitEnvironment = (): NodeJS.ProcessEnv => {
  const env = { ...process.env };
  for (const variable of [
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_INDEX_FILE",
    "GIT_OBJECT_DIRECTORY",
    "GIT_COMMON_DIR",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    "GIT_PREFIX",
    "GIT_NAMESPACE",
  ]) {
    delete env[variable];
  }
  return env;
};

afterAll(() => {
  for (const repo of createdRepos) {
    rmSync(repo, { recursive: true, force: true });
  }
});

const git = (cwd: string, ...args: string[]): string =>
  execFileSync("git", [...identity, ...args], { cwd, encoding: "utf8", env: isolatedGitEnvironment() }).trim();

const run = (cwd: string, args: string[], env = isolatedGitEnvironment()): string =>
  execFileSync("bash", [script, ...args], { cwd, encoding: "utf8", env });

const runFailure = (cwd: string, args: string[], env: NodeJS.ProcessEnv): { status: number; stdout: string } => {
  try {
    run(cwd, args, env);
  } catch (error) {
    const processError = error as { status: number; stdout: string };
    return { status: processError.status, stdout: processError.stdout };
  }
  throw new Error("Expected the rendered test selection script to fail");
};

const commitFiles = (cwd: string, message: string, files: string[]): void => {
  for (const file of files) {
    const path = join(cwd, file);
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, `${message}\n`);
  }
  git(cwd, "add", "-A");
  git(cwd, "commit", "-q", "-m", message);
};

const newRepo = (): string => {
  const cwd = mkdtempSync(join(tmpdir(), "select-rendered-tests-"));
  createdRepos.push(cwd);
  git(cwd, "init", "-q");
  return cwd;
};

const pushCases = [
  {
    name: "lists tracked rendered tests and excludes other tracked files",
    files: [
      "src/alerts/alerts.rendered.test.tsx",
      "src/dashboard/dashboard.rendered.test.tsx",
      "src/alerts/other.test.tsx",
      "src/alerts/alerts.rendered.test.ts",
      "docs/x.rendered.test.tsx",
    ],
    expected: "src/alerts/alerts.rendered.test.tsx\nsrc/dashboard/dashboard.rendered.test.tsx\n",
  },
  {
    name: "returns an empty result when no tracked rendered tests exist",
    files: ["src/alerts/other.test.tsx", "docs/x.rendered.test.tsx"],
    expected: "",
  },
];

describe("select-rendered-tests.sh push", () => {
  it.each(pushCases)("$name", ({ files, expected }) => {
    const cwd = newRepo();
    commitFiles(cwd, "fixture", files);
    expect(run(cwd, ["push", "main"])).toBe(expected);
  });
});

describe("select-rendered-tests.sh non-pull-request events", () => {
  it.each(["push", "workflow_dispatch", "merge_group"])("lists tracked rendered tests for %s", (event) => {
    const cwd = newRepo();
    commitFiles(cwd, "fixture", pushCases[0].files);
    expect(run(cwd, [event, "main"])).toBe(pushCases[0].expected);
  });
});

const fakeNpx = (output: string, exitCode: number): NodeJS.ProcessEnv => {
  const binDir = mkdtempSync(join(tmpdir(), "select-rendered-tests-npx-"));
  createdRepos.push(binDir);
  const argumentsFile = join(binDir, "arguments");
  writeFileSync(
    join(binDir, "npx"),
    `#!/usr/bin/env bash
printf '%s\n' "$@" > ${argumentsFile}
printf '%b' ${JSON.stringify(output)}
exit ${exitCode}
`,
  );
  chmodSync(join(binDir, "npx"), 0o755);
  const env = isolatedGitEnvironment();
  env.PATH = `${binDir}:${env.PATH ?? ""}`;
  env.SELECT_RENDERED_TESTS_ARGUMENTS_FILE = argumentsFile;
  return env;
};

describe("select-rendered-tests.sh pull_request", () => {
  it("prints only rendered test paths from vitest output and passes the base ref", () => {
    const cwd = newRepo();
    const output = "[node] src/alerts/alerts.rendered.test.tsx\n[node] src/alerts/other.test.tsx";
    const env = fakeNpx(output, 0);

    expect(run(cwd, ["pull_request", "main"], env)).toBe("src/alerts/alerts.rendered.test.tsx\n");
    expect(readFileSync(env.SELECT_RENDERED_TESTS_ARGUMENTS_FILE ?? "", "utf8")).toBe(
      "vitest\nlist\n--filesOnly\n--changed\norigin/main\n",
    );
  });

  it("returns an empty result when vitest reports no rendered test paths", () => {
    const cwd = newRepo();
    const env = fakeNpx("[node] src/alerts/other.test.tsx", 0);

    expect(run(cwd, ["pull_request", "main"], env)).toBe("");
  });

  it("propagates a non-zero vitest list failure", () => {
    const cwd = newRepo();
    const env = fakeNpx("garbage", 3);

    expect(runFailure(cwd, ["pull_request", "main"], env).status).not.toBe(0);
    expect(readFileSync(env.SELECT_RENDERED_TESTS_ARGUMENTS_FILE ?? "", "utf8")).toBe(
      "vitest\nlist\n--filesOnly\n--changed\norigin/main\n",
    );
  });
});
