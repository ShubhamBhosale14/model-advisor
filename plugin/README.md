# model-advisor

model-advisor makes Claude pick the smallest Claude model that does each piece of work well: haiku, sonnet, opus or fable. Larger models use up plan limits faster and answer more slowly. A model that is too small costs more in the end, through retries and subtle mistakes. The plugin aims for the lowest model that fits, and a stronger one where mistakes are expensive.

## Contents

- What it does and what you will see
- Requirements
- How it works
- One agent or a team
- Calibrating a project
- Personal settings
- Commands
- What the hook does and does not do
- Turning it off or removing it
- Limitations

## What it does and what you will see

At the start of each non-trivial task, and before handing work to a subagent, Claude classifies the work, looks up the model, and says so in one line:

```
Model advisor: haiku (extraction, low).
Model advisor: opus (coding, high). This session is on sonnet, so I will give the hard part to an opus subagent and review it.
Model advisor: haiku (classification, low). This session is on opus, so I will hand the bulk of it to a haiku subagent.
```

The text after the pick appears only when the pick differs from the model the session is running on. Reasons are given only when you ask. Trivial tasks (a quick answer, a lookup, an edit you were told exactly how to make) are not routed, and neither are tasks where you named a model yourself.

## Requirements

- Claude Code.
- Node 18 or later on your PATH. The session hook and the helper script need it.
- Without Node there is no session hook and no helper script. The skill still answers questions about model choice with its default rules, but it does not route ordinary tasks dependably, and config files must be applied by hand (see `skills/model-advisor/references/config.md`).

## How it works

1. Classify: pick a task type by what is produced (coding, analysis, summarization, extraction, classification, chat, creative, translation, agentic, vision) and a complexity (low, medium, high). Go up one level when a mistake would be costly. When torn, take the higher level.
2. Look up the model in the table below.
3. Say it, in one line.
4. Act on it: do the work, or delegate each piece to a subagent on its own model.
5. If a piece fails its check twice on one tier, it goes one tier up, with the evidence from the failures.

The default table:

| Task types | low | medium | high |
|---|---|---|---|
| coding, analysis, creative, vision | haiku | sonnet | opus |
| summarization, extraction, classification, translation | haiku | haiku | sonnet |
| chat | haiku | sonnet | sonnet |
| agentic | sonnet | sonnet | opus |

When the session's model is larger than the pick, Claude hands sizeable self-contained work to a subagent on the pick, does small things directly, and says once that the smaller model is enough, so you can switch (for example with `/model`). When the session's model is smaller than the pick, Claude does not quietly do hard work on it. It gives the hard part to a subagent on the pick and reviews the result, or, when the work needs the conversation's context, tells you to switch to the pick and then carries on.

The fable rule: Claude goes beyond the table to fable only for high-complexity work that opus has already failed at, or when you ask for the strongest model. By default it proposes fable and lets you decide, because fable can be billed outside a plan's included usage. On Team plans, premium seats include fable and standard seats pay for it from usage credits.

## One agent or a team

The plugin also advises on how to staff a task. One agent is the default, because every handoff costs a brief, a second reading of the files, and a check of the result. Claude uses a team (several subagents on one task) only when you ask for one, or when the task has three or more independent pieces that are each a substantial job (several files or hundreds of lines), write separate files, and can each be checked on their own.

This is deliberately conservative. In our runs on sonnet, a three-module build costing about 35 cents was done by one agent even though the pieces were independent, since a split would not have paid for its overhead. Asked for a team, Claude split the same job into three workers with separate files and a check by the lead. If you want a team on a big job, say so.

When a team fits, Claude picks one of four shapes and sets a model for each role:

| Shape | Use it for | Models |
|---|---|---|
| Plan, implement, review | one hard task with a large, well-specified implementation | plan and review at the task's model, implementation one tier down |
| Parallel workers | independent pieces on separate files | each piece on its own model, mechanical pieces on haiku |
| Independent reviewers | a finished high-stakes change | reviewers at the model of the change |
| Research fan-out | a question that spans several separate areas | haiku searchers, the answer at the task's model |

Two parallel workers never write the same file, at most four workers run at once, and Claude checks what comes back (it runs the tests and reads the diffs) before reporting. A team saves usage only when the workers run on a smaller model than the lead. With haiku workers it costs about a third of a single run. With workers on the lead's own model it costs about one and a half times as much and buys only time.

To get the reasoning for a task, ask "should this be split across agents?" or run `/model-advisor:explain <task>`. The full guidance is `skills/model-advisor/references/teams.md`.

## Calibrating a project

Run `/model-advisor:setup`. Claude looks at the project, asks up to four questions (priority, limits, hard and routine areas, known misfits), writes `.model-advisor.json` at the project root, validates it, and checks it against a few real tasks with you. It then offers, one at a time, to add the routing rules to `CLAUDE.md`, to keep that section current by itself, and to suggest a default session model. Commit the file for your team to get it.

A calibration file looks like this:

```json
{
  "version": 1,
  "prefer": "balanced",
  "maxModel": "opus",
  "overrides": { "coding": { "medium": "opus" } },
  "classificationHints": [
    "Anything under billing/ or db/migrations/ is high complexity.",
    "Copy changes and dependency bumps are low complexity."
  ]
}
```

Every field is optional:

| Field | Values | Meaning |
|---|---|---|
| `prefer` | `cost`, `balanced` (default), `quality` | `quality` moves medium and high cells up one tier, up to opus. `cost` breaks ties downward. |
| `maxModel` | a tier | Largest model to use. |
| `exclude` | list of tiers | Models never to pick. |
| `fable` | `ask` (default), `auto` | Ask before using fable, or do not. |
| `announce` | `always` (default), `changes`, `never` | When to print the advisor line. |
| `overrides` | `{ type: { level: tier } }` | Replace single cells of the table. |
| `classificationHints` | list of strings | Sentences about this project, used only to judge type and complexity. |
| `refreshClaudeMd` | `true`, `false` (default) | Project file only. `true` lets the session hook rewrite an out-of-date "Model selection" section in `CLAUDE.md`. |

The full reference, including how the project and personal files combine and how to apply them by hand, is `skills/model-advisor/references/config.md` in this plugin. `skills/model-advisor/schema.json` is a JSON Schema for editors.

## Personal settings

Settings that depend on you and not on the project go in `model-advisor.json` in your Claude config folder (`~/.claude`, or the folder named by `CLAUDE_CONFIG_DIR`). Two are typical:

```json
{ "fable": "auto", "announce": "changes" }
```

- `announce`: `changes` prints the advisor line only when it changes what happens (Claude delegates or suggests a switch). `never` routes silently.
- `fable`: `auto` lets Claude use fable without asking, which suits a seat that includes it. A project file that says `ask` still wins.

Personal files can also limit models (`maxModel`, `exclude`). Limits from your file and from the project file both apply. `"refreshClaudeMd": false` in your personal file stops the hook from rewriting `CLAUDE.md` in any project. `true` has no effect there: only a project can turn the refresh on.

## Commands

- `/model-advisor:setup`: calibrate the project, as described above.
- `/model-advisor:explain <task>`: the full reasoning for a task: the type and complexity and what decided them, the pick and the rule behind it, one tier down and up, and how to use it. For a task with several parts it also says whether one agent or a team fits.
- `/model-advisor:status`: whether routing is active and where it came from, which config files apply, and any warnings. Add "table" to see the resolved table.

The script behind them can be run directly: `node skills/model-advisor/scripts/advisor.mjs` with `resolve`, `pick`, `validate` or `claude-md`. They are described in `references/config.md`.

## What the hook does and does not do

A SessionStart hook runs at session start, resume, clear and compact. It resolves the routing rules for the current project and adds them to the session's context as a block starting with `[model-advisor]`.

- It reads only the two config files and the project's `CLAUDE.md` (to see whether a "Model selection" block is there already), besides the plugin's own files.
- It adds a few thousand characters of rules to the session. The block is capped at 9000 characters.
- It does nothing when the project's `CLAUDE.md` block is already current, and inside subagents.
- It makes no network calls and keeps no log. If it fails, the session carries on without it.
- It writes no files, with one exception that is off by default. When the project's `.model-advisor.json` sets `"refreshClaudeMd": true`, and `CLAUDE.md` already has a "Model selection" section that is out of date (after a plugin update or a config change), the hook rewrites that section at session start and Claude tells you once, so you can commit the file. It never adds the section, never changes text outside it, and leaves the file alone if anything looks wrong (a symbolic link, a read-only file, a config error). The details are in `skills/model-advisor/references/config.md`.
- Hints are capped at 20 items of 300 characters each, and are used only for classifying.

## Turning it off or removing it

- Quiet only: set `"announce": "never"` in your personal file. Claude still routes, silently.
- Stop routing: disable or uninstall the plugin.
- Remove the project's rules: `node skills/model-advisor/scripts/advisor.mjs claude-md --remove` takes the "Model selection" block out of `CLAUDE.md`.
- Back to the defaults: delete `.model-advisor.json` (project) or `model-advisor.json` in the Claude config folder (personal).

## Limitations

- Classification is the model's judgment. It will sometimes pick wrongly. Correct it, and Claude will offer to record the correction as a hint or an override.
- A skill cannot change the model of the running session. It can only choose the models of subagents and recommend that you switch.
- It is advisory. Nothing enforces the pick. The session hook is what makes routing happen by default: with only the skill installed, Claude routes ordinary tasks some of the time and not dependably.
- An organization owner can restrict which models are available, and that takes precedence over anything here.
