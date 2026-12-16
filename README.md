# model-advisor

## What this repository is

The source of the model-advisor plugin for Claude Code. The plugin makes Claude pick the smallest Claude model that does each piece of work well (haiku, sonnet, opus or fable), with per-project calibration. This file is for the team that maintains and distributes it. For how to use the plugin, see [plugin/README.md](plugin/README.md).

## Repository layout

```
.claude-plugin/marketplace.json   marketplace listing (one plugin: model-advisor)
plugin/                           the plugin itself
  .claude-plugin/plugin.json      name, version, description
  commands/                       /model-advisor:setup, explain and status
  evals/                          eval cases (real model runs)
  hooks/hooks.json                the SessionStart hook
  skills/model-advisor/           the skill: SKILL.md, policy.md, routing.json,
                                  schema.json, references/, scripts/advisor.mjs
  tests/                          node:test suites
  README.md, CHANGELOG.md         user guide and release notes
parked/multi-provider/            earlier multi-provider work, not maintained
```

## Trying it locally

```
claude --plugin-dir ./plugin
claude plugin validate plugin --strict
```

The first starts Claude Code with the plugin loaded from this checkout. The second checks the plugin's manifest and files.

## Installing it

Needs Claude Code 2.1.275 or later and Node 18.13 or later. From a shell:

```
claude plugin marketplace add ShubhamBhosale14/model-advisor
claude plugin install model-advisor@model-advisor --scope user
```

Or from inside Claude Code:

```
/plugin marketplace add ShubhamBhosale14/model-advisor
/plugin install model-advisor@model-advisor
```

It applies to new sessions (run `/reload-plugins` in an open one). Update with `claude plugin marketplace update model-advisor`. Remove it with `claude plugin uninstall model-advisor@model-advisor`.

### After installing

Routing is on by default in every new session. Nothing else is needed, but these help:

| Command | What it does |
|---|---|
| `/model-advisor:setup` | Calibrates the current project. It asks about priorities and limits first and writes nothing until you answer. It can also add a "Model selection" section to the project's `CLAUDE.md` so teammates without the plugin get the same rules, and, if you agree, let the plugin keep that section current (`refreshClaudeMd`). |
| `/model-advisor:status` | Shows whether routing is active, which config files apply and any warnings. |
| `/model-advisor:explain` | Explains which model fits a task and why. Give it a task description. |

You can also ask in plain words: "set up model advisor", "which model should I use for this?", "why did you pick sonnet?".

At the start of a non-trivial task Claude prints one line such as `Model advisor: sonnet (coding, medium).` Naming a model ("use opus for this") skips routing for that task.

It also advises on how to staff a task. One agent is the default. Claude splits a task across several subagents only when you ask, or when it has three or more independent pieces that are each sizeable and checkable, and then it sets a model per piece and keeps two workers out of the same file. Ask "should this be split across agents?" to get the reasoning. See "One agent or a team" in [plugin/README.md](plugin/README.md).

Settings live in two optional files, and the project file wins where they differ:

- `.model-advisor.json` in the project (commit it, so the team shares it).
- `model-advisor.json` in `~/.claude/` (personal).

Useful fields: `prefer` (`cost`, `balanced` or `quality`), `maxModel` (for example `opus`, to rule out fable), `announce` (`always`, `changes` or `never`, to quiet the line), `overrides`, `classificationHints` and `refreshClaudeMd` (project file only: lets the session hook rewrite an out-of-date "Model selection" section in `CLAUDE.md`). The full list is in [plugin/README.md](plugin/README.md) and `plugin/skills/model-advisor/references/config.md`.

To make it the default for a whole organization, an administrator can publish the `plugin/` folder to the organization's plugin library, or list the marketplace in managed settings.

The skill alone, without the hook, is a weaker route: copy `plugin/skills/model-advisor/` to `~/.claude/skills/model-advisor/`. Without the hook, routing is not dependable (in our eval runs on sonnet it routed ordinary tasks in 3 of 8 runs, against every run with the hook).

## Rollout checklist

1. Pilot with two or three people for a week, on one repository that has been calibrated with `/model-advisor:setup`.
2. Collect the corrections people made (picks that were too weak or needlessly strong) and turn them into `classificationHints`.
3. Decide the team's default for `prefer`, and whether to cap at opus with `maxModel`.
4. Publish to everyone.
5. Revisit the table after a month.

## Maintaining it

- The table lives in `plugin/skills/model-advisor/routing.json` and the wording in `policy.md`. Edit those. Never edit the generated block in `SKILL.md`.
- After a change, regenerate the block:

  ```
  node plugin/skills/model-advisor/scripts/advisor.mjs sync
  ```

- Run the tests:

  ```
  node --test plugin/tests/advisor.test.mjs plugin/tests/cli.test.mjs plugin/tests/structure.test.mjs
  ```

- Run the eval cases:

  ```
  claude plugin eval plugin --model sonnet --runs 1 --scaffold --allow-tools Edit Write Bash --no-publish
  ```

  These are real model runs and they use plan usage.
- To release: bump `version` in `plugin/.claude-plugin/plugin.json`, add a `CHANGELOG.md` entry, then run `claude plugin tag plugin` to create the release tag.

## How it is tested

- `plugin/tests/` holds 200 unit, command and structure tests for the helper script and the repository layout. They need only Node.
- `plugin/evals/` holds fourteen eval cases that run real sessions in a sandbox: a mechanical rename, a concurrency bug that touches money, a named model, a trivial question, a project hint, a model cap, a strict-format reply, a direct question, the setup flow, delegated subagents, a small task that must stay with one agent, a large task where a team is requested and should split across workers with a model set per piece, a coupled change that should not be split, and an out-of-date `CLAUDE.md` section that the session hook must refresh for a project that opted in. Each case checks the advisor line, the subagents started and their models, or the files written.
- Results on 2026-12-15 for the ten cases of version 1.0.0, one run per case: with the plugin, 10 of 10 cases passed on sonnet sessions and 10 of 10 on opus sessions. On a haiku session 8 of 10 passed, and the two misses were fixed in the wording and passed when rerun. Without the plugin the same cases scored 0.76 against 0.95 for an earlier run with it, because nothing was routed. Version 1.1.0 on sonnet, one run per case: all thirteen cases passed, and the team case passed in three of three further runs.
- One run per case is a small sample. Treat the numbers as a check that the behavior is there, not as a measurement of how often it holds.

## Parked work

The earlier multi-provider library, CLI and docs live under `parked/multi-provider/`. They are not maintained, and the skill does not depend on them.
