import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  CONFIG_FILE,
  InvalidRequestError,
  NoModelError,
  PLATFORMS,
  findProjectConfig,
  loadCatalog,
  loadProjectConfig,
  loadRules,
  projectConfigWarnings,
  suggestModel,
  validateProjectConfig,
} from "../src/index.ts";
import type { Catalog, Complexity, ProjectConfig, Rules, SuggestRequest } from "../src/index.ts";

function fixture<T>(file: string): T {
  return JSON.parse(readFileSync(new URL(`../../../fixtures/${file}`, import.meta.url), "utf8")) as T;
}

interface GoldenCase {
  name: string;
  config?: ProjectConfig;
  request: SuggestRequest;
  expect: {
    pick?: string;
    platform?: string;
    modelId?: string;
    alternatives?: string[];
    alternativePlatforms?: string[];
    errorStage?: string;
  };
}

const catalog = fixture<Catalog>("catalog.json");
const rules = fixture<Rules>("rules.json");

for (const golden of fixture<GoldenCase[]>("cases.json")) {
  test(`golden: ${golden.name}`, () => {
    const run = () =>
      suggestModel(golden.request, {
        catalog,
        rules,
        ...(golden.config !== undefined ? { config: golden.config } : {}),
      });
    if (golden.expect.errorStage !== undefined) {
      assert.throws(run, (error: unknown) => {
        assert.ok(error instanceof NoModelError);
        assert.equal(error.stage, golden.expect.errorStage);
        return true;
      });
      return;
    }
    const result = run();
    assert.equal(result.pick.id, golden.expect.pick);
    assert.equal(result.pick.platform, golden.expect.platform);
    assert.equal(result.pick.modelId, golden.expect.modelId);
    assert.deepEqual(
      result.alternatives.map((alternative) => alternative.id),
      golden.expect.alternatives,
    );
    if (golden.expect.alternativePlatforms !== undefined) {
      assert.deepEqual(
        result.alternatives.map((alternative) => alternative.platform),
        golden.expect.alternativePlatforms,
      );
    }
  });
}

test("bundled data resolves every task type and complexity on every platform", () => {
  const bundledRules = loadRules();
  for (const taskType of Object.keys(bundledRules.taskTypes)) {
    for (const complexity of bundledRules.complexityLevels) {
      for (const platform of PLATFORMS) {
        const result = suggestModel({ taskType, complexity, platforms: [platform] });
        assert.equal(result.pick.platform, platform, `${taskType}/${complexity}/${platform}`);
        assert.ok(result.pick.modelId.length > 0);
        assert.equal(result.reasons.length, 4);
      }
    }
  }
});

test("bundled catalog ids are unique", () => {
  const ids = loadCatalog().models.map((model) => model.id);
  assert.equal(new Set(ids).size, ids.length);
});

test("the returned platforms map only contains enabled platforms", () => {
  const result = suggestModel(
    { taskType: "coding", complexity: "medium", platforms: ["bedrock"] },
    { catalog, rules },
  );
  assert.deepEqual(Object.keys(result.pick.platforms), ["bedrock"]);
});

test("reports the platform and capability stages", () => {
  const anthropicOnly: Catalog = {
    version: 1,
    models: catalog.models.filter((model) => model.platforms.openai === undefined),
  };
  assert.throws(
    () => suggestModel({ taskType: "coding", complexity: "low", platforms: ["openai"] }, { catalog: anthropicOnly, rules }),
    (error: unknown) => error instanceof NoModelError && error.stage === "platforms",
  );
  const noVision: Catalog = {
    version: 1,
    models: catalog.models.filter((model) => !model.capabilities.includes("vision")),
  };
  assert.throws(
    () => suggestModel({ taskType: "vision", complexity: "low" }, { catalog: noVision, rules }),
    (error: unknown) =>
      error instanceof NoModelError && error.stage === "capabilities" && /vision/.test(error.message),
  );
});

test("rejects malformed requests", () => {
  const bad: SuggestRequest[] = [
    { taskType: "poetry", complexity: "low" },
    { taskType: "coding", complexity: "extreme" as Complexity },
    { taskType: "coding", complexity: "low", platforms: [] },
    { taskType: "coding", complexity: "low", platforms: ["azure" as never] },
    { taskType: "coding", complexity: "low", prefer: "fastest" as never },
    { taskType: "coding", complexity: "low", constraints: { needs: ["audio" as never] } },
    { taskType: "coding", complexity: "low", constraints: { minContext: -1 } },
    { taskType: "coding", complexity: "low", constraints: { maxTokens: 5 } as never },
  ];
  for (const request of bad) {
    assert.throws(() => suggestModel(request, { catalog, rules }), InvalidRequestError);
  }
});

test("a project config adds a reason line", () => {
  const result = suggestModel(
    { taskType: "coding", complexity: "low" },
    { catalog, rules, config: { prefer: "cost" } },
  );
  assert.equal(result.reasons.length, 5);
  assert.equal(result.reasons[3], "Project config applied.");
});

test("rejects malformed project configs", () => {
  const bad: unknown[] = [
    [],
    "bedrock",
    { platform: ["bedrock"] },
    { platforms: [] },
    { platforms: ["azure"] },
    { platforms: "bedrock" },
    { prefer: "fastest" },
    { prefer: 1 },
    { constraints: { minContext: "big" } },
    { constraints: { budget: 1 } },
    { constraints: { needs: ["audio"] } },
    { exclude: "alpha-small" },
    { classificationHints: [1] },
    { aliases: { "alpha-small": 1 } },
    { overrides: { poetry: { low: { minTier: "small" } } } },
    { overrides: { coding: { extreme: { minTier: "small" } } } },
    { overrides: { coding: { low: { minTier: "huge" } } } },
    { overrides: { coding: { low: { needs: ["audio"] } } } },
    { overrides: { coding: { low: { tier: "small" } } } },
    { overrides: { coding: { low: "large" } } },
  ];
  for (const config of bad) {
    assert.throws(
      () => validateProjectConfig(config, rules),
      (error: unknown) =>
        error instanceof InvalidRequestError && error.message.startsWith("Invalid project config: "),
      JSON.stringify(config),
    );
  }
  assert.throws(
    () => suggestModel({ taskType: "coding", complexity: "low" }, { catalog, rules, config: { prefer: "x" as never } }),
    InvalidRequestError,
  );
});

test("accepts a full project config", () => {
  const config = {
    $schema: "../data/schema/project-config.schema.json",
    version: 1,
    platforms: ["bedrock", "anthropic"],
    prefer: "balanced",
    constraints: { minContext: 100000, maxInputPricePerMTok: 5, needs: ["tools"] },
    exclude: ["alpha-big"],
    overrides: { coding: { medium: { minTier: "large", needs: [] } } },
    classificationHints: ["Anything under billing/ is high complexity."],
    aliases: { "alpha-small": "small" },
  };
  assert.equal(validateProjectConfig(config, rules), config);
});

test("warns about ids that are not in the catalog", () => {
  assert.deepEqual(
    projectConfigWarnings(
      { exclude: ["alpha-small", "ghost"], aliases: { "beta-mid": "mid", phantom: "x" } },
      catalog,
    ),
    ['exclude lists unknown model id "ghost".', 'aliases lists unknown model id "phantom".'],
  );
});

test("finds and loads the nearest project config", () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "model-advisor-")));
  const nested = join(root, "a", "b");
  mkdirSync(nested, { recursive: true });
  assert.equal(findProjectConfig(nested), undefined);
  const path = join(root, CONFIG_FILE);
  writeFileSync(path, JSON.stringify({ platforms: ["openai"] }));
  assert.equal(findProjectConfig(nested), path);
  assert.deepEqual(loadProjectConfig(path), { platforms: ["openai"] });
  writeFileSync(path, "{ not json");
  assert.throws(
    () => loadProjectConfig(path),
    (error: unknown) => error instanceof InvalidRequestError && /is not valid JSON/.test(error.message),
  );
});
