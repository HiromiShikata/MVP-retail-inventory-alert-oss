import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

type JobResult = "success" | "failure" | "cancelled" | "skipped";
type Scalar = string | boolean | null;
type Token = {
  kind: "string" | "identifier" | "operator";
  text: string;
  value?: string;
};

type Scenario = {
  results: Record<
    "changed-tests" | "ci" | "integration" | "unit" | "e2e",
    JobResult
  >;
  ref: string;
  deployOutput: string;
  accessGate: string;
  productionDeploy: string;
  cancelled: boolean;
};

const workflowSource = readFileSync(
  join(import.meta.dirname, "..", ".github", "workflows", "ci.yml"),
  "utf8",
);
const jobBlock = (job: string): string => {
  const start = workflowSource.indexOf(`\n  ${job}:\n`);
  if (start < 0) return "";
  const bodyStart = start + job.length + 4;
  const nextJob = workflowSource.slice(bodyStart).search(/^\x20{2}[A-Za-z0-9_-]+:/m);
  return workflowSource.slice(bodyStart, nextJob < 0 ? undefined : bodyStart + nextJob);
};
const literalExpression = (job: string): string => {
  const source = jobBlock(job).match(/^\x20{4}if:\s*(.+)$/m)?.[1]?.trim() ?? "";
  return source.startsWith("${{") && source.endsWith("}}")
    ? source.slice(3, -2).trim()
    : source;
};
const upstreamJobs = (job: string): string[] => {
  const source = jobBlock(job).match(/^\x20{4}needs:\s*(.+)$/m)?.[1]?.trim() ?? "";
  if (!source) return [];
  return source.startsWith("[") && source.endsWith("]")
    ? source.slice(1, -1).split(",").map((item) => item.trim()).filter(Boolean)
    : [source];
};

const transitiveUpstreamJobs = (
  job: string,
  visited = new Set<string>(),
): string[] => {
  for (const upstream of upstreamJobs(job)) {
    if (!visited.has(upstream)) {
      visited.add(upstream);
      transitiveUpstreamJobs(upstream, visited);
    }
  }
  return [...visited];
};

const tokenPattern =
  /\s*(?:('(?:[^']|'')*')|(==|!=|&&|\|\||!|\(|\))|([A-Za-z_][\w-]*(?:\.[A-Za-z_][\w-]*)*))/y;

const tokenize = (source: string): Token[] => {
  const tokens: Token[] = [];
  let index = 0;
  while (index < source.length) {
    tokenPattern.lastIndex = index;
    const match = tokenPattern.exec(source);
    if (match === null) {
      if (source.slice(index).trim() === "") {
        break;
      }
      throw new Error(
        `Unsupported expression token at ${index}: ${source.slice(index)}`,
      );
    }
    index = tokenPattern.lastIndex;
    if (match[1] !== undefined) {
      tokens.push({
        kind: "string",
        text: match[1],
        value: match[1].slice(1, -1).replace(/''/g, "'"),
      });
    } else if (match[2] !== undefined) {
      tokens.push({ kind: "operator", text: match[2] });
    } else {
      tokens.push({ kind: "identifier", text: match[3] });
    }
  }
  return tokens;
};

const truthy = (value: Scalar): boolean => {
  if (value === null || value === false || value === "") {
    return false;
  }
  return true;
};

const normalize = (value: Scalar): string => {
  if (value === null) {
    return "";
  }
  return String(value);
};

const looseEqual = (left: Scalar, right: Scalar): boolean =>
  normalize(left).toLowerCase() === normalize(right).toLowerCase();

const evaluateExpression = (
  source: string,
  lookup: (path: string) => Scalar,
  call: (name: string) => boolean,
): boolean => {
  const tokens = tokenize(source);
  let position = 0;
  const peek = (): Token | undefined => tokens[position];
  const isOperator = (text: string): boolean =>
    peek()?.kind === "operator" && peek()?.text === text;
  const take = (): Token => {
    const token = tokens[position];
    if (token === undefined) {
      throw new Error(`Unexpected end of expression: ${source}`);
    }
    position += 1;
    return token;
  };

  const parsePrimary = (): Scalar => {
    const token = take();
    if (token.kind === "string") {
      return token.value ?? "";
    }
    if (token.kind === "operator" && token.text === "(") {
      const value = parseOr();
      if (!isOperator(")")) {
        throw new Error(`Missing ')' in expression: ${source}`);
      }
      take();
      return value;
    }
    if (token.kind === "identifier") {
      if (isOperator("(")) {
        take();
        if (!isOperator(")")) {
          throw new Error(
            `Unsupported function arguments in expression: ${source}`,
          );
        }
        take();
        return call(token.text);
      }
      return lookup(token.text);
    }
    throw new Error(
      `Unexpected token '${token.text}' in expression: ${source}`,
    );
  };

  const parseUnary = (): Scalar => {
    if (isOperator("!")) {
      take();
      return !truthy(parseUnary());
    }
    return parsePrimary();
  };

  const parseEquality = (): Scalar => {
    let value = parseUnary();
    while (isOperator("==") || isOperator("!=")) {
      const operator = take().text;
      const equal = looseEqual(value, parseUnary());
      value = operator === "==" ? equal : !equal;
    }
    return value;
  };

  const parseAnd = (): Scalar => {
    let value = parseEquality();
    while (isOperator("&&")) {
      take();
      const right = parseEquality();
      value = truthy(value) && truthy(right);
    }
    return value;
  };

  const parseOr = (): Scalar => {
    let value = parseAnd();
    while (isOperator("||")) {
      take();
      const right = parseAnd();
      value = truthy(value) || truthy(right);
    }
    return value;
  };

  const result = parseOr();
  if (position !== tokens.length) {
    throw new Error(`Unexpected trailing tokens in expression: ${source}`);
  }
  return truthy(result);
};

const runDeployCondition = (scenario: Scenario): boolean => {
  const expression = literalExpression("deploy");
  const hasStatusFunction = /\b(?:always|cancelled|failure|success)\s*\(/.test(
    expression,
  );
  const effective = hasStatusFunction
    ? expression
    : `success() && (${expression})`;

  const values: Record<string, Scalar> = {
    "github.ref": scenario.ref,
    "github.event_name": "push",
    "vars.ACCESS_GATE_CONFIRMED": scenario.accessGate,
    "vars.PRODUCTION_DEPLOY_ENABLED": scenario.productionDeploy,
    "needs.ci.outputs.deploy": scenario.deployOutput,
  };
  for (const [job, result] of Object.entries(scenario.results)) {
    values[`needs.${job}.result`] = result;
  }
  const upstreamResults = transitiveUpstreamJobs("deploy").map(
    (job) => (scenario.results as Record<string, JobResult>)[job] ?? "skipped",
  );

  const call = (name: string): boolean => {
    switch (name) {
      case "always":
        return true;
      case "cancelled":
        return scenario.cancelled;
      case "success":
        return (
          !scenario.cancelled &&
          upstreamResults.every((result) => result === "success")
        );
      case "failure":
        return upstreamResults.some((result) => result === "failure");
      default:
        throw new Error(`Unsupported status function: ${name}`);
    }
  };

  return evaluateExpression(effective, (path) => values[path] ?? null, call);
};

const passingScenario: Scenario = {
  results: {
    "changed-tests": "skipped",
    ci: "success",
    integration: "success",
    unit: "success",
    e2e: "success",
  },
  ref: "refs/heads/main",
  deployOutput: "true",
  accessGate: "true",
  productionDeploy: "true",
  cancelled: false,
};

describe("deploy job condition in .github/workflows/ci.yml", () => {
  it("deploys a push to main when changed-tests is skipped and ci, integration, unit and e2e all succeed", () => {
    expect(runDeployCondition(passingScenario)).toBe(true);
  });

  it.each([
    ["ci", "failure"],
    ["ci", "cancelled"],
    ["ci", "skipped"],
    ["integration", "failure"],
    ["integration", "cancelled"],
    ["integration", "skipped"],
    ["unit", "failure"],
    ["unit", "cancelled"],
    ["unit", "skipped"],
    ["e2e", "failure"],
    ["e2e", "cancelled"],
    ["e2e", "skipped"],
  ] as const)("does not deploy when %s is %s", (job, result) => {
    const scenario = {
      ...passingScenario,
      results: { ...passingScenario.results, [job]: result },
    };
    expect(runDeployCondition(scenario)).toBe(false);
  });

  it("does not deploy when the workflow run is cancelled", () => {
    expect(runDeployCondition({ ...passingScenario, cancelled: true })).toBe(
      false,
    );
  });

  it("does not deploy when the ref is not main", () => {
    expect(
      runDeployCondition({ ...passingScenario, ref: "refs/heads/feature" }),
    ).toBe(false);
  });

  it("does not deploy when ci does not report deploy as true", () => {
    expect(
      runDeployCondition({ ...passingScenario, deployOutput: "false" }),
    ).toBe(false);
  });

  it("does not deploy when ACCESS_GATE_CONFIRMED is not true", () => {
    expect(runDeployCondition({ ...passingScenario, accessGate: "" })).toBe(
      false,
    );
  });

  it("does not deploy when production deployment is disabled", () => {
    expect(
      runDeployCondition({ ...passingScenario, productionDeploy: "false" }),
    ).toBe(false);
  });
});
