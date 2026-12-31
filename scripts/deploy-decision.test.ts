import { afterAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const script = join(process.cwd(), "scripts", "deploy-decision.sh");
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

const run = (cwd: string, ...args: string[]): string =>
  execFileSync("bash", [script, ...args], { cwd, encoding: "utf8", env: isolatedGitEnvironment() }).trim();

const commitFiles = (cwd: string, message: string, files: string[]): string => {
  for (const file of files) {
    const path = join(cwd, file);
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, `${message}\n`);
  }
  git(cwd, "add", "-A");
  git(cwd, "commit", "-q", "-m", message);
  return git(cwd, "rev-parse", "HEAD");
};

const newRepo = (): string => {
  const cwd = mkdtempSync(join(tmpdir(), "deploy-decision-"));
  createdRepos.push(cwd);
  git(cwd, "init", "-q");
  return cwd;
};

const decideTable: Array<{ name: string; base?: string[]; changed: string[]; expected: string }> = [
  { name: "src source file", changed: ["src/main.tsx"], expected: "deploy=true" },
  { name: "public directory file", changed: ["public/favicon.svg"], expected: "deploy=true" },
  { name: "index.html", changed: ["index.html"], expected: "deploy=true" },
  { name: "package.json", changed: ["package.json"], expected: "deploy=true" },
  { name: "package-lock.json", changed: ["package-lock.json"], expected: "deploy=true" },
  { name: "vite.config.ts", changed: ["vite.config.ts"], expected: "deploy=true" },
  { name: "tsconfig.json", changed: ["tsconfig.json"], expected: "deploy=true" },
  { name: "wrangler.jsonc", changed: ["wrangler.jsonc"], expected: "deploy=true" },
  { name: "new D1 migration", changed: ["migrations/0007_example.sql"], expected: "deploy=true" },
  { name: "modified D1 migration", base: ["migrations/0006_existing.sql"], changed: ["migrations/0006_existing.sql"], expected: "deploy=true" },
  { name: "eslint configuration", changed: ["eslint.config.js"], expected: "deploy=false" },
  { name: "storybook configuration", changed: [".storybook/main.ts"], expected: "deploy=false" },
  { name: "workflow file", changed: [".github/workflows/ci.yml"], expected: "deploy=false" },
  { name: "README.md only", changed: ["README.md"], expected: "deploy=false" },
  { name: "unit test file under src", changed: ["src/domain/a.test.ts"], expected: "deploy=false" },
  { name: "component test file under src", changed: ["src/app/b.test.tsx"], expected: "deploy=false" },
  { name: "story file under src", changed: ["src/app/c.stories.tsx"], expected: "deploy=false" },
];

describe("deploy-decision.sh decide", () => {
  it.each(decideTable)("$name -> $expected", ({ base, changed, expected }) => {
    const cwd = newRepo();
    const recorded = commitFiles(cwd, "base", ["unrelated.txt", ...(base ?? [])]);
    const sha = commitFiles(cwd, "change", changed);
    expect(run(cwd, "decide", recorded, sha)).toBe(expected);
  });

  it("deploys when a deployable file is renamed out of the deploy paths", () => {
    const cwd = newRepo();
    const recorded = commitFiles(cwd, "base", ["index.html"]);
    git(cwd, "mv", "index.html", "old-index.html");
    git(cwd, "commit", "-q", "-m", "rename");
    const sha = git(cwd, "rev-parse", "HEAD");
    expect(run(cwd, "decide", recorded, sha)).toBe("deploy=true");
  });

  it("deploys when nothing has been recorded yet", () => {
    const cwd = newRepo();
    const sha = commitFiles(cwd, "first", ["README.md"]);
    expect(run(cwd, "decide", "", sha)).toBe("deploy=true");
  });

  it("deploys when a deployable file changed in an earlier commit than the head", () => {
    const cwd = newRepo();
    const recorded = commitFiles(cwd, "base", ["unrelated.txt"]);
    commitFiles(cwd, "change", ["index.html"]);
    const sha = commitFiles(cwd, "docs", ["README.md"]);
    expect(run(cwd, "decide", recorded, sha)).toBe("deploy=true");
  });
});

const currentTable: Array<{ name: string; recordedIsNewer: boolean; expected: string }> = [
  { name: "commit is newer than the recorded deployment", recordedIsNewer: false, expected: "current=true" },
  { name: "recorded deployment already includes the commit", recordedIsNewer: true, expected: "current=false" },
];

describe("deploy-decision.sh current", () => {
  it.each(currentTable)("$name -> $expected", ({ recordedIsNewer, expected }) => {
    const cwd = newRepo();
    const older = commitFiles(cwd, "older", ["src/main.tsx"]);
    const newer = commitFiles(cwd, "newer", ["src/main.tsx"]);
    const sha = recordedIsNewer ? older : newer;
    const recorded = recordedIsNewer ? newer : older;
    expect(run(cwd, "current", recorded, sha)).toBe(expected);
  });

  it("is current when nothing has been recorded yet", () => {
    const cwd = newRepo();
    const sha = commitFiles(cwd, "first", ["src/main.tsx"]);
    expect(run(cwd, "current", "", sha)).toBe("current=true");
  });
});
