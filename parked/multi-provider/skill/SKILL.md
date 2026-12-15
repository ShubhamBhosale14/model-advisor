---
name: model-advisor
description: Picks the right LLM for a task. Use at the start of every non-trivial task (coding, analysis, writing, extraction, agentic work) to choose the model before starting, unless the person named a specific model. Also use when someone asks which model to use or wants to compare models across Claude (Anthropic), GPT (OpenAI) or Amazon Bedrock, and when asked to set up or calibrate model selection for a project.
---

# model-advisor

Chooses a model for a task from a shared rules and catalog file, calibrated per project by `.model-advisor.json`. You classify the task. The CLI does the rest deterministically and makes no model calls.

## When to run

Run this by default at the start of each new non-trivial task, without being asked.

Skip it when any of these is true:

- The person named a model for this task ("use Opus for this", "run it on gpt-6.2-sol"). Use what they asked for and do not second-guess it.
- The person told you not to pick models, for this task or for the session.
- The task is trivial: a quick question, a lookup, a one-line edit.
- You already ran it for this task. Run it again only when the task changes in kind or size.

Run the setup section instead when the person asks to set up or calibrate model selection.

## Step 1: load the project calibration

```
model-advisor config --json
```

- `config` holds the project's defaults. Keep `classificationHints` and `aliases` for the next steps.
- `path` is null when the project has no `.model-advisor.json`. Carry on with built-in defaults, and offer the setup step once, in one line. Do not offer it again in the same conversation.
- Exit code 2 means the config file is invalid. Tell the person what the message says, and continue with `--no-config`.

If `model-advisor` is not on PATH, run it from a checkout of the model-advisor repo: `node packages/ts/dist/cli.js` (after `npm install && npm run build` in `packages/ts`) or `uv run --project packages/python model-advisor`. Do not use `npx model-advisor`: the package is not published, so that would fetch an unrelated package from the public registry.

## Step 2: classify the task

Choose exactly one task type:

- `coding`: writing, reviewing, refactoring or debugging code.
- `analysis`: multi-step reasoning, research synthesis, planning or math.
- `summarization`: condensing documents, threads or transcripts.
- `extraction`: pulling structured fields out of unstructured text.
- `classification`: assigning labels, routing, tagging or moderation.
- `chat`: conversational assistants and question answering.
- `creative`: marketing copy, long-form writing, tone and style work.
- `translation`: translating or localizing text between languages.
- `agentic`: multi-step tool use, autonomous workflows and orchestration.
- `vision`: understanding images, screenshots, charts or scanned documents.

Choose a complexity:

- `low`: single step, short input, a clear right answer.
- `medium`: several steps or moderate context, some judgment needed.
- `high`: long or ambiguous work, deep reasoning, a large codebase, or a high cost of error.

Apply the project's `classificationHints` first. They override this generic rubric (for example "anything under billing/ is high complexity"). When a task mixes types, classify by the part that is hardest to get right. When you are torn between two complexity levels, pick the higher one. Do not ask the person to classify for you unless the task itself is unclear.

## Step 3: get the recommendation

```
model-advisor suggest --task <type> --complexity <level> --json
```

The project config supplies platforms, preference and constraints. Add flags only for what the person said about this task: `--platforms <a,b>` (in their order of preference), `--prefer cost|quality|balanced`, `--needs vision,tools,structuredOutput,extendedReasoning`, `--min-context <tokens>`, `--max-input-price <usd per million input tokens>`.

Exit code 1 means no model qualified. The JSON has `error.stage` (`excluded`, `platforms`, `capabilities`, `tier`, `minContext` or `maxInputPrice`) and a message. Say which constraint excluded everything, suggest relaxing it, and carry on with the model you are running as. Exit code 2 means bad arguments: fix them and rerun.

## Step 4: act on it

1. State the choice in one line, then start the work. Example: "Model advisor: Claude Sonnet 5.5 (coding, medium)." Do not print the full reasons unless asked.
2. When you delegate part of the work to subagents or workers and the tooling lets you choose their model, use the pick. Use `aliases[pick.id]` from the config as the model name when it is present. Classify each delegated piece on its own: a small mechanical piece of a hard task can go to a smaller model.
3. When the work involves writing a model id into code or configuration, use `pick.modelId` for `pick.platform`.
4. When the pick differs from the model you are running as, say so once in the same line, with the model to switch to. Then continue with the task on the current model. Never switch the session's model yourself, never block on it, and do not repeat the reminder for later tasks of the same kind.
5. When the pick is a smaller model than the one you are running as, the same rule applies: mention it once and continue.

When the person asked a direct question ("which model should I use for X?"), answer in full instead: the pick with its `modelId`, the alternatives, the `reasons` and the pick's `notes` (they hold price surcharges and API quirks), with prices in USD per million tokens.

## Setup: calibrate a project

Run this when asked to set up or calibrate model selection, or when the person accepts the offer from step 1. It ends with a `.model-advisor.json` at the project root.

1. Inspect the project, reading only what you need:
   - Provider SDKs in the dependency files (Anthropic, OpenAI, AWS SDK or Bedrock clients) and model ids already used in code.
   - Names of provider-related environment variables in example env files and deployment config. Read names only. Never open or print secret values.
   - Languages, rough size and the areas where a mistake is expensive (payments, auth, migrations, infrastructure).
   - Whether the project handles images or documents, long inputs, or structured output.
2. Run `model-advisor list` so you offer only models and platforms that exist in the catalog.
3. Ask the person to confirm what you found and to decide what you cannot infer. Keep it to a few questions:
   - Which platforms can this project use, in what order of preference?
   - Lean toward cost, quality or balanced?
   - Is there a price cap per million input tokens, or models that must not be used?
   - Which areas or kinds of task are always high complexity here, and which are routine?
4. Write `.model-advisor.json` at the project root. Include only the fields that differ from the defaults:

   ```json
   {
     "version": 1,
     "platforms": ["bedrock", "anthropic"],
     "prefer": "balanced",
     "constraints": { "maxInputPricePerMTok": 5 },
     "exclude": ["claude-fable-5-2"],
     "overrides": { "coding": { "medium": { "minTier": "large" } } },
     "classificationHints": [
       "Anything touching billing/ or database migrations is high complexity.",
       "Copy changes and dependency bumps are low complexity."
     ],
     "aliases": { "claude-haiku-5-5": "haiku", "claude-sonnet-5-5": "sonnet", "claude-opus-5-5": "opus" }
   }
   ```

   - `overrides` replaces the minimum tier or the required capabilities for one task type and complexity. Use it when the project needs a stronger (or cheaper) model than the general rule gives.
   - `classificationHints` are plain sentences for whoever classifies a task. Write them from what the person told you, specific to paths and kinds of work.
   - `aliases` maps catalog ids to the names the project's assistant tooling uses for subagent models. Leave it out when the tooling has no such names.
5. Validate with `model-advisor config`. Fix anything it rejects, and resolve every warning about unknown model ids.
6. Run two or three `model-advisor suggest` calls for tasks typical of this project and show the person the picks. Adjust the file until they agree with the results.
7. Make the default behavior stick for assistants that do not load skills: show the person this section and, once they agree, add it to the project's `AGENTS.md` (and to `CLAUDE.md` when the project has one):

   ```markdown
   ## Model selection

   Before starting a non-trivial task, choose the model with the model-advisor skill, or run
   `model-advisor suggest --task <type> --complexity <level> --json`, unless the person named a
   model for the task. Project calibration lives in `.model-advisor.json`.
   ```

8. Tell the person which files you created or changed. Do not commit them unless asked.

## Fallback: CLI unavailable

Read `data/rules.json`, `data/catalog.json` and the project's `.model-advisor.json`, and apply this by hand.

1. Look up `taskTypes[task][complexity]` in the rules: it gives `minTier` and `needs`. Apply the config's `overrides` for that cell, then add the `needs` from the config's constraints and from the person. Tier order is small, medium, large.
2. Drop models listed in the config's `exclude`.
3. Keep models offered on at least one allowed platform (the person's platforms, else the config's, else all).
4. Keep models whose `capabilities` include every need.
5. Keep models whose tier is at least `minTier`.
6. If a minimum context applies, keep models with `contextWindow` at or above it.
7. If a maximum input price applies, keep models with `inputPricePerMTok` at or below it.
8. If nothing remains at any step, report which step emptied the list.
9. Rank the rest by the preference (the person's, else the config's, else balanced):
   - `balanced`: lowest tier first, then lowest input price, then lowest output price, then id.
   - `cost`: lowest input price, then lowest output price, then id. Tier above the minimum is ignored.
   - `quality`: highest tier first, then highest input price, then highest output price, then id (ascending).
10. The first model is the pick and the next two are alternatives. Its model id is the value under the first allowed platform, in order, that the model offers.

## Caveat

The recommendation is rules-based and only as current as the catalog. Each model has a `lastVerified` date, so prices may have changed since. Prices are base list prices: check the model's `notes` for long-context, caching, batch or regional differences. Bedrock ids are global inference profiles, and some teams need a geo prefix such as `us.` instead.
