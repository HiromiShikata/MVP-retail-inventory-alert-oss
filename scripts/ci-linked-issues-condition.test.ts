import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { evaluateExpression, type Scalar } from "./github-actions-expression";

const workflowSource = readFileSync(
  join(import.meta.dirname, "..", ".github", "workflows", "ci.yml"),
  "utf8",
);

const stepCondition = (stepId: string): string => {
  const start = workflowSource.indexOf(`        id: ${stepId}\n`);
  if (start < 0) throw new Error(`step ${stepId} not found in ci.yml`);
  const match = workflowSource
    .slice(start)
    .match(/^ {8}if: >-\n {10}\$\{\{ (.+) \}\}$/m);
  if (match === null) throw new Error(`if condition of ${stepId} not found`);
  return match[1];
};

const pullRequestContext = (
  action: string,
  actor: string,
): Record<string, Scalar> => ({
  "github.event_name": "pull_request",
  "github.event.action": action,
  "github.repository": "HiromiShikata/MVP-retail-inventory-alert-oss",
  "github.actor": actor,
  "github.event.pull_request.user.login": actor,
  "github.event.pull_request.head.repo.full_name":
    "HiromiShikata/MVP-retail-inventory-alert-oss",
});

const runsFor = (stepId: string, action: string, actor = "HiromiShikata") => {
  const values = pullRequestContext(action, actor);
  return evaluateExpression(
    stepCondition(stepId),
    (path) => values[path] ?? null,
    (name) => {
      if (name === "cancelled") return false;
      throw new Error(`unexpected function ${name}`);
    },
  );
};

describe("linked-issues steps in .github/workflows/ci.yml", () => {
  it.each(["linked-issues-app-token", "linked-issues"])(
    "%s runs for every pull request event that starts CI, including ready_for_review",
    (stepId) => {
      for (const action of [
        "opened",
        "synchronize",
        "reopened",
        "ready_for_review",
      ]) {
        expect(runsFor(stepId, action)).toBe(true);
      }
    },
  );

  it.each(["linked-issues-app-token", "linked-issues"])(
    "%s does not run for a dependency bot pull request",
    (stepId) => {
      expect(runsFor(stepId, "opened", "dependabot[bot]")).toBe(false);
    },
  );
});
