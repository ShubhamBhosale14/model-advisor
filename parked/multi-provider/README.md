# model-advisor

A provider-neutral helper that recommends an LLM for a declared task type and complexity, across Anthropic, OpenAI and Amazon Bedrock.

One shared data file set (`data/catalog.json` and `data/rules.json`) drives three things: a TypeScript package, a Python package with the same API and CLI, and a skill for coding agents. A project can calibrate the advice with a `.model-advisor.json` file (see "Project calibration"), and the skill uses the advisor by default and can set that file up for you.

## What it is, and what it is not

It is a small, deterministic rules engine. You tell it what kind of task you have (for example `coding`) and how hard it is (`low`, `medium` or `high`), which platforms you can use, and optionally some constraints. It filters a catalog of models and returns a pick, up to two alternatives, and the reasons.

It is not a router and it never calls a model. It does not read your prompt, benchmark anything, or know your quality bar. The caller declares the task type and complexity, and the answer is only as good as that declaration and the catalog data. When the skill classifies a task for you, that classification runs on the assistant and plan you are already using. The library and CLI stay deterministic and make no model calls.

## Quick start (CLI)

```
$ model-advisor suggest --task coding --complexity high --platforms bedrock
Pick:        Claude Opus 5.5 [large] bedrock: global.anthropic.claude-opus-5-5 ($4 in / $20 out per MTok)
Alternative: Claude Fable 5.2 [large] bedrock: global.anthropic.claude-fable-5-2 ($8 in / $40 out per MTok)
Alternative: GPT-6.3 Astra [large] bedrock: global.openai.gpt-6.3-astra ($8 in / $40 out per MTok)

- coding at high complexity needs at least a large-tier model.
- 3 of 8 catalog models qualify on bedrock.
- Preference "balanced": lowest qualifying tier, then lowest price.
- Picked Claude Opus 5.5 (large tier, $4 in / $20 out per million tokens).
- Note: Thinking is always on. On Bedrock, tool_choice supports only auto and none.
```

Commands:

```
model-advisor suggest --task <type> --complexity <level> [options]
model-advisor list [--json]
model-advisor config [--json]
```

Options for `suggest`:

| Flag | Meaning |
| --- | --- |
| `--task <type>` | Required. One of the task types below. |
| `--complexity <level>` | Required. `low`, `medium` or `high`. |
| `--platforms <a,b>` | Comma-separated: `anthropic`, `openai`, `bedrock`. Default is the project config's platforms, then all three in that order. Order matters, see "How it decides". |
| `--prefer <mode>` | `cost`, `quality` or `balanced`. Default is the project config's value, then `balanced`. |
| `--needs <a,b>` | Extra required capabilities: `vision`, `tools`, `structuredOutput`, `extendedReasoning`. |
| `--min-context <tokens>` | Minimum context window. |
| `--max-input-price <usd>` | Maximum input price per million tokens. |
| `--config <path>` | Use this project config file instead of searching for one. |
| `--no-config` | Ignore any project config. |
| `--json` | Print JSON instead of text. |

`config` accepts `--config`, `--no-config` and `--json`. It prints the project config file that applies, its contents and any warnings, or says that none was found. With `--json` it prints `{"path": ..., "config": ..., "warnings": [...]}`, where `path` and `config` are `null` when there is no config.

Without `--no-config`, the CLI looks for `.model-advisor.json` in the current directory and then each parent directory. See "Project calibration".

Exit codes: `0` success, `1` no model qualifies, `2` invalid request (unknown task, platform, flag, a missing `--config` file, an invalid project config and so on; usage is printed to stderr). With `--json`, a no-model result prints `{"error": {"stage": ..., "message": ...}}` to stdout and still exits 1. For example, `suggest --task coding --complexity high --max-input-price 1` exits 1 with: "No model qualifies for coding at high complexity: no remaining model costs $1 or less per million input tokens."

`--json` output for the same request as above:

```
$ model-advisor suggest --task coding --complexity high --platforms bedrock --json
{
  "pick": {
    "id": "claude-opus-5-5",
    "name": "Claude Opus 5.5",
    "vendor": "anthropic",
    "tier": "large",
    "platform": "bedrock",
    "modelId": "global.anthropic.claude-opus-5-5",
    "platforms": {
      "bedrock": "global.anthropic.claude-opus-5-5"
    },
    "inputPricePerMTok": 4,
    "outputPricePerMTok": 20,
    "contextWindow": 1000000,
    "notes": "Thinking is always on. On Bedrock, tool_choice supports only auto and none."
  },
  "alternatives": [ ... two more suggestions in the same shape ... ],
  "requirement": {
    "minTier": "large",
    "needs": []
  },
  "reasons": [
    "coding at high complexity needs at least a large-tier model.",
    "3 of 8 catalog models qualify on bedrock.",
    "Preference \"balanced\": lowest qualifying tier, then lowest price.",
    "Picked Claude Opus 5.5 (large tier, $4 in / $20 out per million tokens)."
  ]
}
```

(The alternatives array is shortened above. The real output lists both alternatives in full.)

## TypeScript usage

Requires Node 22.18 or later.

```ts
import { suggestModel, NoModelError, InvalidRequestError } from "model-advisor";

try {
  const result = suggestModel({
    taskType: "extraction",
    complexity: "medium",
    platforms: ["bedrock", "anthropic"],
    constraints: { minContext: 200_000, maxInputPricePerMTok: 3 },
    prefer: "cost",
  });
  console.log(result.pick.platform, result.pick.modelId);
} catch (error) {
  if (error instanceof NoModelError) console.error(error.stage, error.message);
  else if (error instanceof InvalidRequestError) console.error(error.message);
  else throw error;
}
```

Also exported: `loadCatalog()`, `loadRules()`, `loadProjectConfig(path)`, `findProjectConfig()`, `validateProjectConfig(raw)`, `projectConfigWarnings(config)`, the constants `PLATFORMS`, `CAPABILITIES`, `PREFERENCES` and `CONFIG_FILE`, and the types. `suggestModel(request, { catalog, rules, config })` accepts a replacement catalog or rules object, for example a team-specific one, and a project config. The library never reads a project config from disk on its own, so you pass it explicitly:

```ts
import { suggestModel, findProjectConfig, loadProjectConfig } from "model-advisor";

const path = findProjectConfig(); // current directory or the nearest parent, or undefined
const config = path ? loadProjectConfig(path) : undefined;
const result = suggestModel({ taskType: "coding", complexity: "medium" }, { config });
```

## Python usage

```python
from model_advisor import suggest_model, NoModelError, InvalidRequestError

try:
    result = suggest_model(
        "extraction",
        "medium",
        platforms=["bedrock", "anthropic"],
        constraints={"minContext": 200_000, "maxInputPricePerMTok": 3},
        prefer="cost",
    )
    print(result["pick"]["platform"], result["pick"]["modelId"])
except NoModelError as error:
    print(error)
except InvalidRequestError as error:
    print(error)
```

Signature: `suggest_model(task_type, complexity, platforms=None, constraints=None, prefer=None, config=None)`. It returns a dict with the same camelCase keys as the TypeScript result. `constraints` is a dict with the keys `minContext`, `needs` and `maxInputPricePerMTok`. `config` is a project config dict, usually from `load_project_config(path)` or `find_project_config()`; the library never reads one from disk on its own. The Python CLI is also called `model-advisor` and takes identical flags and commands.

## Request fields and result shape

Request (TypeScript names; Python takes the first two as positional arguments and the rest as keyword arguments):

| Field | Type | Notes |
| --- | --- | --- |
| `taskType` | string | Required. A key in `rules.json` (see the table below). |
| `complexity` | `"low" \| "medium" \| "high"` | Required. |
| `platforms` | `Platform[]` | The platforms you can use, in order of preference. Default is the project config's platforms, then `["anthropic", "openai", "bedrock"]`. Duplicates are ignored. An empty list is an error. |
| `constraints.minContext` | number | Minimum context window in tokens. Non-negative. |
| `constraints.needs` | `Capability[]` | Capabilities required on top of the rules. |
| `constraints.maxInputPricePerMTok` | number | Maximum input price in USD per million tokens. Non-negative. |
| `prefer` | `"cost" \| "quality" \| "balanced"` | Default is the project config's value, then `"balanced"`. |

Result:

| Field | Meaning |
| --- | --- |
| `pick` | The recommended model, a suggestion object (below). |
| `alternatives` | Up to two more suggestions, in rank order. |
| `requirement` | `{ minTier, needs }`: what the rules demanded after any project override, with `needs` including any extra capabilities from the project config or the request. |
| `reasons` | Short sentences explaining the outcome: four, or five when a project config is applied (the extra line is "Project config applied."). |

A suggestion has: `id`, `name`, `vendor`, `tier`, `platform` (the first of your platforms that offers the model), `modelId` (the id to send to that platform), `platforms` (every enabled platform that offers it, with its id), `inputPricePerMTok`, `outputPricePerMTok`, `contextWindow`, and `notes` when the catalog has any.

Errors:

- `InvalidRequestError`: the request or the project config is malformed (unknown task type, complexity, platform, capability or preference, no platforms, or a negative or non-numeric number). Project config errors start with "Invalid project config: ".
- `NoModelError`: the request is valid but nothing qualifies. Its `stage` field (`excluded`, `platforms`, `capabilities`, `tier`, `minContext` or `maxInputPrice`) names the filter that removed the last candidates. `excluded` can only happen when a project config has an `exclude` list.

## How it decides

### Tiers

Models are placed in one of three tiers: `small`, `medium`, `large` (in that order). Tiers are a maintainer judgment, not a measured score. Each task type and complexity pair in `rules.json` sets a minimum tier and, sometimes, required capabilities.

### Task by complexity

Each cell is the minimum tier, plus required capabilities in parentheses.

| Task type | Description | low | medium | high |
| --- | --- | --- | --- | --- |
| `coding` | Writing, reviewing, refactoring or debugging code. | small | medium | large |
| `analysis` | Multi-step reasoning, research synthesis, planning or math. | small | medium | large (extendedReasoning) |
| `summarization` | Condensing documents, threads or transcripts. | small | small | medium |
| `extraction` | Pulling structured fields out of unstructured text. | small (structuredOutput) | small (structuredOutput) | medium (structuredOutput) |
| `classification` | Assigning labels, routing, tagging or moderation. | small | small | medium |
| `chat` | Conversational assistants and question answering. | small | medium | medium |
| `creative` | Marketing copy, long-form writing, tone and style work. | small | medium | large |
| `translation` | Translating or localizing text between languages. | small | small | medium |
| `agentic` | Multi-step tool use, autonomous workflows and orchestration. | medium (tools) | medium (tools) | large (tools) |
| `vision` | Understanding images, screenshots, charts or scanned documents. | small (vision) | medium (vision) | large (vision) |

Rough guide to complexity: `low` is a single step with short input and a clear right answer. `medium` is several steps or moderate context with some judgment. `high` is long or ambiguous work, deep reasoning, a large codebase, or a high cost of error.

### Capability requirements

Capabilities are `vision`, `tools`, `structuredOutput` and `extendedReasoning`. The required set is the rule's `needs` (after any project override), plus the project config's `constraints.needs`, plus the request's `constraints.needs`, without duplicates.

### Filter order

The catalog is filtered in this order. If a step leaves nothing, a `NoModelError` is raised with that step as its `stage`.

0. `excluded`: the model is not in the project config's `exclude` list. This step only runs when that list is non-empty.
1. `platforms`: the model is offered on at least one of the allowed platforms.
2. `capabilities`: the model has every required capability.
3. `tier`: the model's tier is at least the rule's minimum tier.
4. `minContext`: the context window is at least the given value (only if set).
5. `maxInputPrice`: the input price is at most the given value (only if set).

### The three `prefer` modes

Survivors are sorted and the first is the pick. The next two are the alternatives.

- `balanced` (default): lowest tier first, then lowest input price, then lowest output price, then id. This gives the cheapest model at the minimum tier.
- `cost`: lowest input price, then lowest output price, then id. Tier above the minimum is ignored.
- `quality`: highest tier first, then highest input price, then highest output price, then id in ascending order. Price is used as a proxy for capability within a tier.

### Tie-breaking and platforms

Ties on every sort key are broken by model `id`, ascending, so results are deterministic. Platform order does not affect ranking. It only decides which platform and `modelId` a model is reported with: the first of your platforms that offers it. A model counts as available if any allowed platform offers it.

## Project calibration

A project can adjust the advice with a JSON file named `.model-advisor.json` at the project root. Every field is optional. Without the file, the built-in defaults apply.

### Where the file is read

- The CLI looks in the current directory and then each parent directory, and uses the first file it finds.
- `--config <path>` uses a specific file. `--no-config` ignores any file.
- The libraries never read the file from disk on their own. The caller passes it explicitly: in TypeScript `suggestModel(request, { config })` with `loadProjectConfig(path)` or `findProjectConfig()`, in Python `suggest_model(..., config=...)` with `load_project_config(path)` or `find_project_config()`.

### Fields

| Field | Meaning |
| --- | --- |
| `platforms` | The platforms this project can use, in order of preference. |
| `prefer` | Default ranking mode: `cost`, `quality` or `balanced`. |
| `constraints` | `minContext`, `maxInputPricePerMTok` and `needs`, applied to every request. |
| `exclude` | Catalog model ids that must never be offered. |
| `overrides` | Per task type and complexity, replace the rule's `minTier` and/or `needs`. |
| `classificationHints` | Project-specific guidance for whoever classifies a task. The skill reads it. The engine ignores it. |
| `aliases` | Catalog model id to the name this project's tooling uses, for example a subagent model name. The engine ignores it. |

`$schema` and `version` are also accepted. Editors can validate the file with `data/schema/project-config.schema.json` by pointing a `$schema` key at it.

### Precedence

- A request value (a flag or a request field) wins over the config, and the config wins over the built-in defaults. This applies to `platforms`, `prefer`, `minContext` and `maxInputPricePerMTok`.
- `needs` is the union of the rule cell (after any override), the config's `constraints.needs` and the request's `needs`.
- An override's `needs` replaces the rule's `needs` for that cell. An override's `minTier` replaces the rule's minimum tier for that cell. Cells you do not override keep the built-in rule.
- Exclusion is the first filter stage (`excluded`), before platforms.

### Validation

Unknown keys and invalid values are rejected. The CLI exits with code 2 and a message that starts with "Invalid project config: ", for example `Invalid project config: unknown key "prefr".` Ids in `exclude` or `aliases` that are not in the catalog are only warnings. `model-advisor config` shows them.

### Example

A project that can use Bedrock and Anthropic, wants the cheapest qualifying model, caps input price at $5 per million tokens, never wants GPT-6.3 Astra, treats medium coding work as large-tier work, and needs extended reasoning for high-complexity extraction:

```json
{
  "platforms": ["bedrock", "anthropic"],
  "prefer": "cost",
  "constraints": {
    "minContext": 200000,
    "maxInputPricePerMTok": 5
  },
  "exclude": ["gpt-6.3-astra"],
  "overrides": {
    "coding": {
      "medium": { "minTier": "large" }
    },
    "extraction": {
      "high": { "needs": ["structuredOutput", "extendedReasoning"] }
    }
  },
  "classificationHints": [
    "Anything under billing/ or touching payment code is high complexity.",
    "Changes to database migrations are at least medium complexity.",
    "Renaming, formatting and comment-only edits are low complexity."
  ],
  "aliases": {
    "claude-opus-5-5": "opus",
    "claude-sonnet-5-5": "sonnet",
    "claude-haiku-5-5": "haiku"
  }
}
```

The same request without and with that file in the project:

```
$ model-advisor suggest --task coding --complexity medium --no-config
Pick:        GPT-6.1 Terra [medium] openai: gpt-6.1-terra ($1 in / $5 out per MTok)
Alternative: Claude Sonnet 5.5 [medium] anthropic: claude-sonnet-5-5 ($2 in / $10 out per MTok)
Alternative: GPT-6.2 Sol [medium] openai: gpt-6.2-sol ($2 in / $10 out per MTok)

- coding at medium complexity needs at least a medium-tier model.
- 6 of 8 catalog models qualify on anthropic, openai, bedrock.
- Preference "balanced": lowest qualifying tier, then lowest price.
- Picked GPT-6.1 Terra (medium tier, $1 in / $5 out per million tokens).
- Note: Tool calling requires the Responses API. Prices apply up to 272,000 input tokens. On Bedrock, in-Region and geo profiles cost 10% more than the global profile.

$ model-advisor suggest --task coding --complexity medium
Pick:        Claude Opus 5.5 [large] bedrock: global.anthropic.claude-opus-5-5 ($4 in / $20 out per MTok)

- coding at medium complexity needs at least a large-tier model.
- 1 of 8 catalog models qualify on bedrock, anthropic.
- Preference "cost": cheapest qualifying model.
- Project config applied.
- Picked Claude Opus 5.5 (large tier, $4 in / $20 out per million tokens).
- Note: Thinking is always on. On Bedrock, tool_choice supports only auto and none.
```

With the file, the OpenAI models are gone (the platform list), the override raises the minimum tier to large, and the price cap removes the other large models, so only one model is left and there are no alternatives. A request flag still wins: `--platforms openai` replaces the config's platform list.

## Current catalog

Prices are USD per million tokens (base list prices). Verified 2026-12-15 against each model's `source`.

| id | Tier | Platforms | Price in / out |
| --- | --- | --- | --- |
| `claude-haiku-5-5` | small | anthropic, bedrock | $0.1 / $0.5 |
| `claude-sonnet-5-5` | medium | anthropic, bedrock | $2 / $10 |
| `claude-opus-5-5` | large | anthropic, bedrock | $4 / $20 |
| `claude-fable-5-2` | large | anthropic, bedrock | $8 / $40 |
| `gpt-6-luna` | small | openai, bedrock | $0.1 / $0.5 |
| `gpt-6.1-terra` | medium | openai, bedrock | $1 / $5 |
| `gpt-6.2-sol` | medium | openai, bedrock | $2 / $10 |
| `gpt-6.3-astra` | large | openai, bedrock | $8 / $40 |

All eight list `vision`, `tools`, `structuredOutput` and `extendedReasoning`. Context windows are 1,000,000 tokens (Claude) and 1,050,000 (GPT). `model-advisor list` prints the live catalog, and each entry's `notes` records surcharges and API quirks.

## Installing in a team

This is not published to a registry. `ORG/REPO` below is a literal placeholder for your repository.

TypeScript, from a clone:

```
cd packages/ts
npm install && npm run build
npm link
```

Or as a dependency:

```
pnpm add "github:ORG/REPO#path:packages/ts"
```

Python:

```
pip install "git+https://github.com/ORG/REPO#subdirectory=packages/python"
uv add "git+https://github.com/ORG/REPO#subdirectory=packages/python"
```

### Installing the skill

Copy or symlink `skill/model-advisor` into `~/.claude/skills/` (all projects) or a project's `.claude/skills/`:

```
ln -s "$(pwd)/skill/model-advisor" ~/.claude/skills/model-advisor
```

The skill runs by default. At the start of any non-trivial task, the assistant:

1. Classifies the task (task type and complexity), using the project's `classificationHints` if there are any.
2. Runs the advisor.
3. States the recommended model in one line.

It uses that model when it delegates work to subagents or writes a model id into code. If the recommendation differs from the model the session is running, it mentions that once. It never switches the session's own model by itself.

It skips all of this when you name a specific model for the task, ask it not to, or the task is trivial.

The classification runs on whatever assistant and plan you are already using. The advisor it calls is the same deterministic CLI described above and makes no model calls.

#### Setting up a project

Ask the assistant to "set up model advisor for this project". It then:

1. Inspects the project: provider SDKs in the dependencies, the names of environment variables, and model ids already in the code.
2. Asks a few questions: which platforms and in what order, whether you prefer cost or quality, whether there is a price cap, which areas are always high complexity, and which models to exclude.
3. Writes `.model-advisor.json` at the project root.
4. Validates it with `model-advisor config`.
5. Adds a short "Model selection" section to the project's `AGENTS.md` (and to `CLAUDE.md` when the project has one), so the default behavior also applies to assistants that do not load skills.

### AGENTS.md snippet

For agents without skill support, paste something like this into `AGENTS.md`. The setup step above writes a version of it for you.

```
## Model selection

At the start of any non-trivial task, do not guess which model to use. Pick one
task type (coding, analysis, summarization, extraction, classification, chat,
creative, translation, agentic, vision) and a complexity (low, medium, high).
Follow the classificationHints in .model-advisor.json if the file exists. Then
run:

    model-advisor suggest --task <type> --complexity <level> --json

The CLI reads .model-advisor.json from the project root, so do not pass
--platforms unless you mean to override it. State the recommended model in one
line. Use it when you delegate to subagents or write a model id into code, and
mention once if it differs from the model this session is running. Do not
switch the session's own model.

Skip this when the person names a specific model, asks you not to, or the task
is trivial. Exit code 1 means no model qualified: say which constraint excluded
everything. The result is rules-based and may be out of date, so mention the
catalog's lastVerified date.
```

## Maintaining the data

1. Edit only `data/catalog.json` or `data/rules.json`. The copies under `packages/` are generated.
2. Run `node scripts/sync-data.mjs` to copy them into `packages/ts/data` and `packages/python/model_advisor/data`. `node scripts/sync-data.mjs --check` fails if a copy has drifted.
3. Update `lastVerified` and `source` on every model entry you touched. Both are required by `data/schema/catalog.schema.json`.
4. Run both test suites (below).

Tiers are a judgment call by the maintainers and are meant to be edited. If your team disagrees about which tier a model belongs in, or what a task needs, change the data.

## Development

```
cd packages/ts && npm run build && npm test
cd packages/python && uv run --group dev pytest
uv run --with jsonschema python scripts/validate_data.py
```

Shared test cases live in `fixtures/cases.json` and run against a small fixture catalog and rules in `fixtures/`, so both implementations are held to the same behavior. Cases with a `config` field exercise project calibration: defaults from the config, request values winning over it, exclusion, overrides, combined `needs` and the `excluded` stage. The TypeScript CLI runs from the built output (`packages/ts/dist/cli.js`), so run `npm run build` first.

## Limitations

- The caller declares the task type and complexity. Nothing inspects the prompt. When the skill classifies a task, that is the assistant's judgment, and the advisor trusts it. `classificationHints` can steer it but cannot enforce it.
- A project config changes the advice, not the catalog. It cannot add models or change prices, and `aliases` and `classificationHints` are not used by the engine.
- The default-on behavior needs the skill (or the `AGENTS.md` section) to be loaded, and it is advisory: the assistant states a recommendation but never switches the session's own model.
- Prices are base list prices. They ignore long-context, caching, batch and regional surcharges. See each model's `notes`.
- Bedrock ids are global inference profiles. Some teams need a geo prefix such as `us.` instead, and in-Region or geo profiles can cost more.
- Amazon Nova, Meta and Mistral models are not in the catalog yet because their prices could not be verified from the docs on 2026-12-15.
- Recommendations are only as current as each model's `lastVerified` date.
