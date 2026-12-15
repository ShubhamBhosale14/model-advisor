import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

export type Tier = "small" | "medium" | "large";
export type Complexity = "low" | "medium" | "high";
export type Capability = "vision" | "tools" | "structuredOutput" | "extendedReasoning";
export type Platform = "anthropic" | "openai" | "bedrock";
export type Preference = "cost" | "quality" | "balanced";
export type FilterStage =
  | "excluded"
  | "platforms"
  | "capabilities"
  | "tier"
  | "minContext"
  | "maxInputPrice";

export const PLATFORMS: readonly Platform[] = ["anthropic", "openai", "bedrock"];
export const CAPABILITIES: readonly Capability[] = [
  "vision",
  "tools",
  "structuredOutput",
  "extendedReasoning",
];
export const PREFERENCES: readonly Preference[] = ["cost", "quality", "balanced"];
/** Name of the per-project calibration file. */
export const CONFIG_FILE = ".model-advisor.json";

export interface CatalogModel {
  id: string;
  name: string;
  vendor: string;
  tier: Tier;
  platforms: Partial<Record<Platform, string>>;
  inputPricePerMTok: number;
  outputPricePerMTok: number;
  contextWindow: number;
  maxOutput?: number;
  capabilities: Capability[];
  lastVerified: string;
  source: string;
  notes?: string;
}

export interface Catalog {
  version: number;
  models: CatalogModel[];
}

export interface RuleCell {
  minTier: Tier;
  needs: Capability[];
}

export type TaskRule = { description: string } & Record<Complexity, RuleCell>;

export interface Rules {
  version: number;
  tierOrder: Tier[];
  complexityLevels: Complexity[];
  taskTypes: Record<string, TaskRule>;
}

export interface Constraints {
  /** Minimum context window, in tokens. */
  minContext?: number;
  /** Capabilities required on top of what the rules already require. */
  needs?: Capability[];
  /** Upper bound on the input price, in USD per million tokens. */
  maxInputPricePerMTok?: number;
}

/**
 * Per-project calibration, normally stored in `.model-advisor.json` at the project root.
 * Values here are defaults: anything set on the request itself wins.
 */
export interface ProjectConfig {
  $schema?: string;
  version?: number;
  /** Platforms this project can use, in order of preference. */
  platforms?: Platform[];
  prefer?: Preference;
  /** Constraints applied to every request. `needs` is added to the request's needs. */
  constraints?: Constraints;
  /** Catalog model ids this project must never be offered. */
  exclude?: string[];
  /** Replace the minimum tier or required capabilities for a task type and complexity. */
  overrides?: Record<string, Partial<Record<Complexity, Partial<RuleCell>>>>;
  /** Project-specific guidance for whoever classifies a task. Not used by the engine. */
  classificationHints?: string[];
  /** Catalog model id to the name this project's tooling uses. Not used by the engine. */
  aliases?: Record<string, string>;
}

export interface SuggestRequest {
  taskType: string;
  complexity: Complexity;
  /** Platforms the caller can use, in order of preference. Defaults to the project config, then all. */
  platforms?: Platform[];
  constraints?: Constraints;
  /** Defaults to the project config, then "balanced". */
  prefer?: Preference;
}

export interface SuggestOptions {
  /** Replace the bundled catalog, for example with a team-specific one. */
  catalog?: Catalog;
  /** Replace the bundled rules. */
  rules?: Rules;
  /** Per-project calibration. The library never reads it from disk on its own. */
  config?: ProjectConfig;
}

export interface Suggestion {
  id: string;
  name: string;
  vendor: string;
  tier: Tier;
  /** The first of the caller's platforms that offers this model. */
  platform: Platform;
  /** The model id to send to `platform`. */
  modelId: string;
  /** Every enabled platform that offers this model, with its model id. */
  platforms: Partial<Record<Platform, string>>;
  inputPricePerMTok: number;
  outputPricePerMTok: number;
  contextWindow: number;
  notes?: string;
}

export interface SuggestResult {
  pick: Suggestion;
  alternatives: Suggestion[];
  requirement: RuleCell;
  reasons: string[];
}

/** The request or the project config is malformed (unknown task type, platform and so on). */
export class InvalidRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidRequestError";
  }
}

/** The request is valid but no catalog model satisfies it. */
export class NoModelError extends Error {
  /** The filter that removed the last remaining candidates. */
  stage: FilterStage;

  constructor(stage: FilterStage, message: string) {
    super(message);
    this.name = "NoModelError";
    this.stage = stage;
  }
}

function readData<T>(file: string): T {
  return JSON.parse(readFileSync(new URL(`../data/${file}`, import.meta.url), "utf8")) as T;
}

let bundledCatalog: Catalog | undefined;
let bundledRules: Rules | undefined;

export function loadCatalog(): Catalog {
  bundledCatalog ??= readData<Catalog>("catalog.json");
  return bundledCatalog;
}

export function loadRules(): Rules {
  bundledRules ??= readData<Rules>("rules.json");
  return bundledRules;
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function assertOneOf<T extends string>(label: string, value: string, allowed: readonly T[]): void {
  if (!(allowed as readonly string[]).includes(value)) {
    throw new InvalidRequestError(
      `Unknown ${label} "${value}". Expected one of: ${allowed.join(", ")}.`,
    );
  }
}

function isNonNegativeNumber(value: unknown): boolean {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

const CONSTRAINT_KEYS = ["minContext", "needs", "maxInputPricePerMTok"];

function checkConstraints(raw: unknown): Constraints {
  if (!isRecord(raw)) throw new InvalidRequestError("constraints must be an object.");
  for (const key of Object.keys(raw)) {
    if (!CONSTRAINT_KEYS.includes(key)) {
      throw new InvalidRequestError(`Unknown constraint "${key}".`);
    }
  }
  if (raw["needs"] !== undefined) {
    if (!isStringArray(raw["needs"])) throw new InvalidRequestError("needs must be a list.");
    for (const need of raw["needs"]) assertOneOf("capability", need, CAPABILITIES);
  }
  if (raw["minContext"] !== undefined && !isNonNegativeNumber(raw["minContext"])) {
    throw new InvalidRequestError("minContext must be a non-negative number.");
  }
  if (
    raw["maxInputPricePerMTok"] !== undefined &&
    !isNonNegativeNumber(raw["maxInputPricePerMTok"])
  ) {
    throw new InvalidRequestError("maxInputPricePerMTok must be a non-negative number.");
  }
  return raw as Constraints;
}

const CONFIG_KEYS = [
  "$schema",
  "version",
  "platforms",
  "prefer",
  "constraints",
  "exclude",
  "overrides",
  "classificationHints",
  "aliases",
];
const CONFIG_ERROR_PREFIX = "Invalid project config: ";

/** Checks a parsed project config and returns it typed. Throws InvalidRequestError when it is malformed. */
export function validateProjectConfig(raw: unknown, rules: Rules = loadRules()): ProjectConfig {
  try {
    if (!isRecord(raw)) throw new InvalidRequestError("expected a JSON object.");
    for (const key of Object.keys(raw)) {
      if (!CONFIG_KEYS.includes(key)) throw new InvalidRequestError(`unknown key "${key}".`);
    }
    const platforms = raw["platforms"];
    if (platforms !== undefined) {
      if (!isStringArray(platforms) || platforms.length === 0) {
        throw new InvalidRequestError("platforms must be a non-empty list.");
      }
      for (const platform of platforms) assertOneOf("platform", platform, PLATFORMS);
    }
    const prefer = raw["prefer"];
    if (prefer !== undefined) {
      if (typeof prefer !== "string") throw new InvalidRequestError("prefer must be a string.");
      assertOneOf("preference", prefer, PREFERENCES);
    }
    if (raw["constraints"] !== undefined) checkConstraints(raw["constraints"]);
    if (raw["exclude"] !== undefined && !isStringArray(raw["exclude"])) {
      throw new InvalidRequestError("exclude must be a list of model ids.");
    }
    if (raw["classificationHints"] !== undefined && !isStringArray(raw["classificationHints"])) {
      throw new InvalidRequestError("classificationHints must be a list of strings.");
    }
    const aliases = raw["aliases"];
    if (
      aliases !== undefined &&
      !(isRecord(aliases) && Object.values(aliases).every((alias) => typeof alias === "string"))
    ) {
      throw new InvalidRequestError("aliases must map model ids to strings.");
    }
    const overrides = raw["overrides"];
    if (overrides !== undefined) {
      if (!isRecord(overrides)) throw new InvalidRequestError("overrides must be an object.");
      for (const [task, levels] of Object.entries(overrides)) {
        assertOneOf("task type", task, Object.keys(rules.taskTypes));
        if (!isRecord(levels)) {
          throw new InvalidRequestError(`overrides.${task} must be an object.`);
        }
        for (const [level, cell] of Object.entries(levels)) {
          assertOneOf("complexity", level, rules.complexityLevels);
          const where = `overrides.${task}.${level}`;
          if (!isRecord(cell)) throw new InvalidRequestError(`${where} must be an object.`);
          for (const key of Object.keys(cell)) {
            if (key !== "minTier" && key !== "needs") {
              throw new InvalidRequestError(`${where} has unknown key "${key}".`);
            }
          }
          const minTier = cell["minTier"];
          if (minTier !== undefined) {
            if (typeof minTier !== "string") {
              throw new InvalidRequestError(`${where}.minTier must be a string.`);
            }
            assertOneOf("tier", minTier, rules.tierOrder);
          }
          const needs = cell["needs"];
          if (needs !== undefined) {
            if (!isStringArray(needs)) throw new InvalidRequestError(`${where}.needs must be a list.`);
            for (const need of needs) assertOneOf("capability", need, CAPABILITIES);
          }
        }
      }
    }
    return raw as ProjectConfig;
  } catch (error) {
    if (error instanceof InvalidRequestError) {
      throw new InvalidRequestError(CONFIG_ERROR_PREFIX + error.message);
    }
    throw error;
  }
}

/** Reads and validates a project config file. */
export function loadProjectConfig(path: string, rules: Rules = loadRules()): ProjectConfig {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new InvalidRequestError(`${CONFIG_ERROR_PREFIX}${path} is not valid JSON.`);
    }
    throw error;
  }
  return validateProjectConfig(raw, rules);
}

/** Looks for `.model-advisor.json` in `startDir` and each parent directory. Returns its path, if any. */
export function findProjectConfig(startDir: string = process.cwd()): string | undefined {
  let directory = startDir;
  for (;;) {
    const candidate = join(directory, CONFIG_FILE);
    if (existsSync(candidate)) return candidate;
    const parent = dirname(directory);
    if (parent === directory) return undefined;
    directory = parent;
  }
}

/** Non-fatal problems in a project config, such as ids that are not in the catalog. */
export function projectConfigWarnings(
  config: ProjectConfig,
  catalog: Catalog = loadCatalog(),
): string[] {
  const known = new Set(catalog.models.map((model) => model.id));
  const warnings: string[] = [];
  for (const id of config.exclude ?? []) {
    if (!known.has(id)) warnings.push(`exclude lists unknown model id "${id}".`);
  }
  for (const id of Object.keys(config.aliases ?? {})) {
    if (!known.has(id)) warnings.push(`aliases lists unknown model id "${id}".`);
  }
  return warnings;
}

export function suggestModel(request: SuggestRequest, options: SuggestOptions = {}): SuggestResult {
  const catalog = options.catalog ?? loadCatalog();
  const rules = options.rules ?? loadRules();
  const config =
    options.config !== undefined ? validateProjectConfig(options.config, rules) : undefined;

  const taskNames = Object.keys(rules.taskTypes);
  assertOneOf("task type", request.taskType, taskNames);
  assertOneOf("complexity", request.complexity, rules.complexityLevels);

  const prefer = request.prefer ?? config?.prefer ?? "balanced";
  assertOneOf("preference", prefer, PREFERENCES);

  const platforms: Platform[] = [];
  for (const platform of request.platforms ?? config?.platforms ?? PLATFORMS) {
    assertOneOf("platform", platform, PLATFORMS);
    if (!platforms.includes(platform)) platforms.push(platform);
  }
  if (platforms.length === 0) {
    throw new InvalidRequestError("At least one platform is required.");
  }

  const requested = checkConstraints(request.constraints ?? {});
  const defaults = config?.constraints ?? {};
  const minContext = requested.minContext ?? defaults.minContext;
  const maxPrice = requested.maxInputPricePerMTok ?? defaults.maxInputPricePerMTok;

  const cell: RuleCell = {
    ...rules.taskTypes[request.taskType]![request.complexity],
    ...config?.overrides?.[request.taskType]?.[request.complexity],
  };
  const needs: Capability[] = [];
  for (const need of [...cell.needs, ...(defaults.needs ?? []), ...(requested.needs ?? [])]) {
    if (!needs.includes(need)) needs.push(need);
  }
  const tierIndex = (tier: Tier): number => rules.tierOrder.indexOf(tier);
  const minTierIndex = tierIndex(cell.minTier);

  const stages: Array<{
    stage: FilterStage;
    detail: string;
    keep: (model: CatalogModel) => boolean;
  }> = [];
  const excluded = config?.exclude ?? [];
  if (excluded.length > 0) {
    stages.push({
      stage: "excluded",
      detail: "the project config excludes every catalog model",
      keep: (model) => !excluded.includes(model.id),
    });
  }
  stages.push(
    {
      stage: "platforms",
      detail: `no catalog model is offered on ${platforms.join(", ")}`,
      keep: (model) => platforms.some((platform) => model.platforms[platform] !== undefined),
    },
    {
      stage: "capabilities",
      detail: `no remaining model supports ${needs.join(", ")}`,
      keep: (model) => needs.every((need) => model.capabilities.includes(need)),
    },
    {
      stage: "tier",
      detail: `no remaining model is ${cell.minTier} tier or above`,
      keep: (model) => tierIndex(model.tier) >= minTierIndex,
    },
  );
  if (minContext !== undefined) {
    stages.push({
      stage: "minContext",
      detail: `no remaining model has a context window of at least ${minContext} tokens`,
      keep: (model) => model.contextWindow >= minContext,
    });
  }
  if (maxPrice !== undefined) {
    stages.push({
      stage: "maxInputPrice",
      detail: `no remaining model costs $${maxPrice} or less per million input tokens`,
      keep: (model) => model.inputPricePerMTok <= maxPrice,
    });
  }

  let candidates = catalog.models;
  for (const { stage, detail, keep } of stages) {
    candidates = candidates.filter(keep);
    if (candidates.length === 0) {
      throw new NoModelError(
        stage,
        `No model qualifies for ${request.taskType} at ${request.complexity} complexity: ${detail}.`,
      );
    }
  }

  const byPrice = (a: CatalogModel, b: CatalogModel): number =>
    a.inputPricePerMTok - b.inputPricePerMTok || a.outputPricePerMTok - b.outputPricePerMTok;
  const byTier = (a: CatalogModel, b: CatalogModel): number => tierIndex(a.tier) - tierIndex(b.tier);
  const byId = (a: CatalogModel, b: CatalogModel): number => compareText(a.id, b.id);

  const order: Record<Preference, (a: CatalogModel, b: CatalogModel) => number> = {
    cost: (a, b) => byPrice(a, b) || byId(a, b),
    balanced: (a, b) => byTier(a, b) || byPrice(a, b) || byId(a, b),
    quality: (a, b) => byTier(b, a) || byPrice(b, a) || byId(a, b),
  };
  const ranked = [...candidates].sort(order[prefer]);

  const toSuggestion = (model: CatalogModel): Suggestion => {
    const offered: Partial<Record<Platform, string>> = {};
    for (const platform of platforms) {
      const modelId = model.platforms[platform];
      if (modelId !== undefined) offered[platform] = modelId;
    }
    const platform = platforms.find((candidate) => offered[candidate] !== undefined)!;
    const suggestion: Suggestion = {
      id: model.id,
      name: model.name,
      vendor: model.vendor,
      tier: model.tier,
      platform,
      modelId: offered[platform]!,
      platforms: offered,
      inputPricePerMTok: model.inputPricePerMTok,
      outputPricePerMTok: model.outputPricePerMTok,
      contextWindow: model.contextWindow,
    };
    if (model.notes !== undefined) suggestion.notes = model.notes;
    return suggestion;
  };

  const pick = toSuggestion(ranked[0]!);
  const preferenceText: Record<Preference, string> = {
    cost: "cheapest qualifying model",
    balanced: "lowest qualifying tier, then lowest price",
    quality: "highest tier, then highest price",
  };
  const reasons = [
    `${request.taskType} at ${request.complexity} complexity needs at least a ${cell.minTier}-tier model` +
      (needs.length > 0 ? ` with ${needs.join(", ")}.` : "."),
    `${candidates.length} of ${catalog.models.length} catalog models qualify on ${platforms.join(", ")}.`,
    `Preference "${prefer}": ${preferenceText[prefer]}.`,
  ];
  if (config !== undefined) reasons.push("Project config applied.");
  reasons.push(
    `Picked ${pick.name} (${pick.tier} tier, $${pick.inputPricePerMTok} in / $${pick.outputPricePerMTok} out per million tokens).`,
  );

  return {
    pick,
    alternatives: ranked.slice(1, 3).map(toSuggestion),
    requirement: { minTier: cell.minTier, needs },
    reasons,
  };
}
