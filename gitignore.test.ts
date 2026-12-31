import { spawnSync } from "node:child_process";
import { it, expect } from "vitest";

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

const cases = [
  { path: ".env", ignored: true },
  { path: ".env.local", ignored: true },
  { path: ".env.production", ignored: true },
  { path: "secrets/server.pem", ignored: true },
  { path: "cert.key", ignored: true },
  { path: ".env.example", ignored: false },
  { path: "src/main.tsx", ignored: false },
];

it("matches the required secret-file ignore cases", () => {
  for (const { path, ignored } of cases) {
    const result = spawnSync(
      "git",
      ["check-ignore", "-q", "--no-index", path],
      { cwd: import.meta.dirname, env: isolatedGitEnvironment() },
    );

    expect(result.status, `${path} should ${ignored ? "be" : "not be"} ignored`).toBe(
      ignored ? 0 : 1,
    );
  }
});
