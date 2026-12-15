#!/usr/bin/env node
import { statSync } from "node:fs";
import { parseArgs } from "node:util";
import {
  CAPABILITIES,
  CONFIG_FILE,
  InvalidRequestError,
  NoModelError,
  PLATFORMS,
  PREFERENCES,
  findProjectConfig,
  loadCatalog,
  loadProjectConfig,
  loadRules,
  projectConfigWarnings,
  suggestModel,
} from "./index.ts";
import type {
  Capability,
  Complexity,
  Constraints,
  Platform,
  Preference,
  ProjectConfig,
  Suggestion,
} from "./index.ts";

type Values = Record<string, string | boolean | undefined>;

function usage(): string {
  const rules = loadRules();
  return [
    "Usage:",
    "  model-advisor suggest --task <type> --complexity <level> [options]",
    "  model-advisor list [--json]",
    "  model-advisor config [--json]",
    "",
    "Options for suggest:",
    `  --task <type>            ${Object.keys(rules.taskTypes).join(", ")}`,
    `  --complexity <level>     ${rules.complexityLevels.join(", ")}`,
    `  --platforms <a,b>        ${PLATFORMS.join(", ")} (default: project config, then all)`,
    `  --prefer <mode>          ${PREFERENCES.join(", ")} (default: project config, then balanced)`,
    `  --needs <a,b>            ${CAPABILITIES.join(", ")}`,
    "  --min-context <tokens>   minimum context window",
    "  --max-input-price <usd>  maximum input price per million tokens",
    "  --json                   print JSON",
    "",
    "Project config (suggest and config):",
    `  ${CONFIG_FILE} is read from the current directory or the nearest parent.`,
    "  --config <path>          use this file instead",
    "  --no-config              ignore any project config",
  ].join("\n");
}

function asText(values: Values, key: string): string | undefined {
  const value = values[key];
  return typeof value === "string" ? value : undefined;
}

function splitList(value: string | undefined): string[] | undefined {
  if (value === undefined) return undefined;
  return value
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

function parseNumber(flag: string, value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (value.trim() === "" || !Number.isFinite(parsed)) {
    throw new InvalidRequestError(`${flag} must be a number, got "${value}".`);
  }
  return parsed;
}

function resolveConfig(values: Values): { path: string; config: ProjectConfig } | undefined {
  if (values["no-config"] === true) return undefined;
  const explicit = asText(values, "config");
  if (explicit !== undefined && statSync(explicit, { throwIfNoEntry: false })?.isFile() !== true) {
    throw new InvalidRequestError(`Config file not found: ${explicit}`);
  }
  const path = explicit ?? findProjectConfig();
  if (path === undefined) return undefined;
  return { path, config: loadProjectConfig(path) };
}

function describe(suggestion: Suggestion): string {
  return (
    `${suggestion.name} [${suggestion.tier}] ${suggestion.platform}: ${suggestion.modelId} ` +
    `($${suggestion.inputPricePerMTok} in / $${suggestion.outputPricePerMTok} out per MTok)`
  );
}

function runSuggest(values: Values): number {
  const task = asText(values, "task");
  const complexity = asText(values, "complexity");
  if (task === undefined || complexity === undefined) {
    throw new InvalidRequestError("--task and --complexity are required.");
  }

  const constraints: Constraints = {};
  const needs = splitList(asText(values, "needs"));
  if (needs !== undefined) constraints.needs = needs as Capability[];
  const minContext = parseNumber("--min-context", asText(values, "min-context"));
  if (minContext !== undefined) constraints.minContext = minContext;
  const maxPrice = parseNumber("--max-input-price", asText(values, "max-input-price"));
  if (maxPrice !== undefined) constraints.maxInputPricePerMTok = maxPrice;

  const platforms = splitList(asText(values, "platforms")) as Platform[] | undefined;
  const prefer = asText(values, "prefer") as Preference | undefined;
  const project = resolveConfig(values);

  try {
    const result = suggestModel(
      {
        taskType: task,
        complexity: complexity as Complexity,
        constraints,
        ...(platforms !== undefined ? { platforms } : {}),
        ...(prefer !== undefined ? { prefer } : {}),
      },
      project !== undefined ? { config: project.config } : {},
    );
    if (values["json"] === true) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      console.log(`Pick:        ${describe(result.pick)}`);
      for (const alternative of result.alternatives) {
        console.log(`Alternative: ${describe(alternative)}`);
      }
      console.log("");
      for (const reason of result.reasons) console.log(`- ${reason}`);
      if (result.pick.notes !== undefined) console.log(`- Note: ${result.pick.notes}`);
    }
    return 0;
  } catch (error) {
    if (error instanceof NoModelError) {
      if (values["json"] === true) {
        console.log(JSON.stringify({ error: { stage: error.stage, message: error.message } }, null, 2));
      } else {
        console.error(error.message);
      }
      return 1;
    }
    throw error;
  }
}

function runList(json: boolean): number {
  const catalog = loadCatalog();
  if (json) {
    console.log(JSON.stringify(catalog, null, 2));
    return 0;
  }
  for (const model of catalog.models) {
    console.log(
      `${model.id.padEnd(22)} ${model.tier.padEnd(7)} ` +
        `$${model.inputPricePerMTok} / $${model.outputPricePerMTok}`.padEnd(16) +
        ` ${Object.keys(model.platforms).join(", ").padEnd(20)} ${model.capabilities.join(", ")}`,
    );
  }
  return 0;
}

function runConfig(values: Values): number {
  const project = resolveConfig(values);
  const warnings = project !== undefined ? projectConfigWarnings(project.config) : [];
  if (values["json"] === true) {
    console.log(
      JSON.stringify(
        { path: project?.path ?? null, config: project?.config ?? null, warnings },
        null,
        2,
      ),
    );
    return 0;
  }
  if (project === undefined) {
    console.log(`No project config found (${CONFIG_FILE}). Built-in defaults apply.`);
    return 0;
  }
  console.log(`Project config: ${project.path}`);
  console.log(JSON.stringify(project.config, null, 2));
  for (const warning of warnings) console.log(`Warning: ${warning}`);
  return 0;
}

function main(argv: string[]): number {
  try {
    const { values, positionals } = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        task: { type: "string" },
        complexity: { type: "string" },
        platforms: { type: "string" },
        prefer: { type: "string" },
        needs: { type: "string" },
        "min-context": { type: "string" },
        "max-input-price": { type: "string" },
        config: { type: "string" },
        "no-config": { type: "boolean", default: false },
        json: { type: "boolean", default: false },
        help: { type: "boolean", short: "h", default: false },
      },
    });
    const command = positionals[0];
    if (values.help === true || command === undefined) {
      console.log(usage());
      return command === undefined && values.help !== true ? 2 : 0;
    }
    if (command === "suggest") return runSuggest(values);
    if (command === "list") return runList(values.json === true);
    if (command === "config") return runConfig(values);
    throw new InvalidRequestError(`Unknown command "${command}".`);
  } catch (error) {
    if (error instanceof InvalidRequestError || (error instanceof TypeError && "code" in error)) {
      console.error(error.message);
      console.error("");
      console.error(usage());
      return 2;
    }
    throw error;
  }
}

process.exitCode = main(process.argv.slice(2));
