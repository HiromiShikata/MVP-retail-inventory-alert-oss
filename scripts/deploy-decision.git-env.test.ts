import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const repoRoot = process.cwd();
const identity = ["-c", "user.name=HiromiShikata", "-c", "user.email=owner@example.com"];
const createdRepos: string[] = [];
let otherRepo: string;
let beforeSnapshot: Snapshot;
let afterSnapshot: Snapshot;
let childResult: ChildResult;

type Snapshot = {
  head: string;
  commitCount: string;
  refs: string;
  config: string;
  status: string;
  trackedContent: string;
};

type ChildResult = {
  status: number | null;
  output: string;
};

const cleanGitEnv = (): NodeJS.ProcessEnv => {
  const env = { ...process.env };
  delete env.GIT_DIR;
  delete env.GIT_WORK_TREE;
  delete env.GIT_INDEX_FILE;
  return env;
};

const git = (cwd: string, ...args: string[]): string =>
  execFileSync("git", [...identity, ...args], { cwd, encoding: "utf8", env: cleanGitEnv() }).trim();

const snapshot = (cwd: string): Snapshot => ({
  head: git(cwd, "rev-parse", "HEAD"),
  commitCount: git(cwd, "rev-list", "--all", "--count"),
  refs: git(cwd, "for-each-ref"),
  config: git(cwd, "config", "--local", "--list"),
  status: git(cwd, "status", "--porcelain"),
  trackedContent: existsSync(join(cwd, "tracked.txt")) ? readFileSync(join(cwd, "tracked.txt"), "utf8") : "<missing>",
});

beforeAll(() => {
  otherRepo = mkdtempSync(join(tmpdir(), "deploy-decision-git-env-"));
  createdRepos.push(otherRepo);
  git(otherRepo, "init", "-q");
  writeFileSync(join(otherRepo, "tracked.txt"), "known content\n");
  writeFileSync(join(otherRepo, "untracked.txt"), "untracked content\n");
  git(otherRepo, "add", "tracked.txt");
  git(otherRepo, "commit", "-q", "-m", "initial");
  beforeSnapshot = snapshot(otherRepo);

  try {
    execFileSync(process.execPath, [join(repoRoot, "node_modules", "vitest", "vitest.mjs"), "run", "scripts/deploy-decision.test.ts"], {
      cwd: repoRoot,
      encoding: "utf8",
      env: {
        ...process.env,
        GIT_DIR: join(otherRepo, ".git"),
        GIT_WORK_TREE: otherRepo,
        GIT_INDEX_FILE: join(otherRepo, ".git", "index"),
      },
      timeout: 120000,
    });
    childResult = { status: 0, output: "" };
  } catch (error) {
    const childError = error as { status?: number; stdout?: string; stderr?: string };
    childResult = {
      status: childError.status ?? null,
      output: `${childError.stdout ?? ""}${childError.stderr ?? ""}`,
    };
  }

  afterSnapshot = snapshot(otherRepo);
}, 120000);

afterAll(() => {
  for (const repo of createdRepos) {
    rmSync(repo, { recursive: true, force: true });
  }
}, 120000);

describe("deploy-decision.test.ts with inherited git environment", () => {
  it("leaves the inherited git repository unchanged", () => {
    expect(afterSnapshot.head).toEqual(beforeSnapshot.head);
    expect(afterSnapshot.commitCount).toEqual(beforeSnapshot.commitCount);
    expect(afterSnapshot.refs).toEqual(beforeSnapshot.refs);
    expect(afterSnapshot.config).toEqual(beforeSnapshot.config);
    expect(afterSnapshot.status).toEqual(beforeSnapshot.status);
    expect(afterSnapshot.trackedContent).toEqual(beforeSnapshot.trackedContent);
  });

  it("passes in the inherited git environment", () => {
    expect(childResult.status, childResult.output).toBe(0);
  });
});
