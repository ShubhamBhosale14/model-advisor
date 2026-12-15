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

- `plugin/tests/` holds 159 unit, command and structure tests for the helper script and the repository layout. They need only Node.
- `plugin/evals/` holds ten eval cases that run real sessions in a sandbox: a mechanical rename, a concurrency bug that touches money, a named model, a trivial question, a project hint, a model cap, a strict-format reply, a direct question, the setup flow, and delegated subagents. Each case checks the advisor line, the subagent models chosen, or the files written.
- Results on 2026-12-15, one run per case: with the plugin, 10 of 10 cases passed on sonnet sessions and 10 of 10 on opus sessions. On a haiku session 8 of 10 passed, and the two misses were fixed in the wording and passed when rerun. Without the plugin the same cases scored 0.76 against 0.95 for an earlier run with it, because nothing was routed.
- One run per case is a small sample. Treat the numbers as a check that the behavior is there, not as a measurement of how often it holds.

## Parked work

The earlier multi-provider library, CLI and docs live under `parked/multi-provider/`. They are not maintained, and the skill does not depend on them.
