---
name: model-advisor
description: Chooses the Claude model before the work starts, and whether one agent or a team of subagents should do it. Use this skill FIRST at the start of every coding, debugging, refactoring, analysis, writing, extraction or agentic task, and before starting any subagent, even when the request says nothing about models, unless model-advisor routing rules are already in context or the person named a model. It picks haiku, sonnet, opus or fable by task type and complexity, so routine work runs on smaller, faster models and hard or risky work gets a stronger one. Also use it whenever someone asks which Claude model to use, wants to save usage or go faster, questions or corrects a model choice, asks whether to split work across subagents, parallel agents or an agent team, or asks to set up, calibrate, explain or check model selection for a project.
---

# model-advisor

Routes each piece of work to the smallest Claude model that does it well. A larger model uses up plan limits faster and answers more slowly. A model that is too small costs more in the end, through retries and subtle mistakes. So the aim is the lowest tier that fits the work, and a stronger one where mistakes are expensive. The skill also says how the work should be staffed: one agent by default, and a team of subagents only when the task has enough independent pieces to pay for the handoffs.

## What to do

| Situation | Do this |
|---|---|
| Starting a non-trivial task, or about to delegate | Apply "Routing rules". |
| A block starting with `[model-advisor]` is already in context | It holds the same rules, already resolved for this project. Follow it, and use this skill only for the details below. |
| About to start more than one subagent on the same task | Read `references/teams.md` first. Most tasks stay with one agent. |
| "Should I split this across agents?", "use a team for this", "run these in parallel" | Follow `references/teams.md`: the decision, the team shape, a model for each role. |
| "Which model should I use for X?" or "why that model?" | "Explaining a pick". |
| "Set up model advisor", "calibrate model selection" | Follow `references/setup.md`. |
| "Is model advisor working?", "show the routing" | "Checking the setup". |
| The person says a pick was wrong, or a piece had to be escalated | "Learning from corrections". |

## Routing rules

Get this project's calibration once per session:

1. If a `[model-advisor]` block is in context, it already includes the calibration. Use it.
2. Otherwise check for `.model-advisor.json` at the project root and for `model-advisor.json` in your Claude config folder (`~/.claude`). If either exists, run `node "${CLAUDE_SKILL_DIR}/scripts/advisor.mjs" resolve` and follow the block it prints in place of the default rules below. If you cannot run it, apply the files by hand as `references/config.md` describes.
3. If neither file exists, use the default rules below.

Then route the task you were about to start: classify it, look up the model and say the advisor line before you work on it. Loading this skill and checking for calibration files do not count as starting the task.

`${CLAUDE_SKILL_DIR}` is this skill's folder. If it shows up here unreplaced, use the folder this file was loaded from.

<!-- policy:start (generated from policy.md and routing.json by "node scripts/advisor.mjs sync"; edit those files, not this block) -->
Route first. Before the first tool call of each new non-trivial task (a bug to find, a change to make, something to write or analyze), and before each handoff to a subagent, do these four steps:

**1. Classify the work.** Pick one task type from the table below, by what is produced and not by which tools are used (agentic is only for long runs where the hard part is orchestrating many tools or steps). Then pick the complexity: low is one clear step with an obvious right answer, medium is several steps or files with some judgment, high is ambiguous or open-ended work, deep reasoning or large scope. Go up one level when a subtle mistake would be costly (security, money, data loss, production systems), however small the change looks. When torn between two levels, take the higher one.

**2. Look up the model.**

| Task types | low | medium | high |
|---|---|---|---|
| coding, analysis, creative, vision | haiku | sonnet | opus |
| summarization, extraction, classification, translation | haiku | haiku | sonnet |
| chat | haiku | sonnet | sonnet |
| agentic | sonnet | sonnet | opus |

**3. Say it.** In one line, before anything else, then start the work: "Model advisor: <model> (<type>, <complexity>)." Add what you will do about it only when the pick differs from the session's model. Give reasons only when asked.

**4. Act on it.**
- The pick is the session's model: just do the work.
- Delegating: classify each piece on its own and set that subagent's model. Keep planning and the final check at the task's own tier, hand well-specified implementation one tier down, and send mechanical or bulk work (searching, renames, boilerplate, reformatting) to haiku. Delegate only pieces that are self-contained and bigger than a few tool calls, and check what comes back before relying on it.
- The session's model is larger than the pick: hand sizeable self-contained work to a subagent on the pick and do small things directly. Mention once that the smaller model is enough for this kind of work, so the person can switch (for example with /model).
- The session's model is smaller than the pick: do not quietly do hard work on it, and do not start on it to see how hard it is. Give the hard part to a subagent on the pick straight away and review the result, or, when the work needs this conversation's context, tell the person to switch to the pick and then carry on.
- A piece that fails its check twice on one tier goes one tier up, with the evidence from the failures.
- Team or one agent: use several subagents on one task only when the person asks, or it has three or more independent pieces, each a substantial job (several files or hundreds of lines) checkable on its own. Then one worker per piece on its own model, none sharing a file. Otherwise one agent, plus the single handoffs above.
- Go beyond the table to fable only for high-complexity work that opus has already failed at, or when the person asks for the strongest model. fable can be billed outside the plan's included usage, so propose it and let the person decide.

Never change the session's own model. Skip routing when the person named a model (use that one and do not argue with it), when they said not to pick, when the task is trivial (a quick answer, a lookup, an edit you were told exactly how to make), when you are a subagent (your model was already chosen), or when this task is already routed. Leave the advisor line out of any reply that must follow a strict format.
<!-- policy:end -->

## Classifying well

Task types, by what is produced:

- `coding`: code or a change to code, including tests, build and infrastructure definitions, queries, code review and debugging.
- `analysis`: a conclusion, plan, design or calculation that takes multi-step reasoning.
- `summarization`: a shorter version of material you were given.
- `extraction`: structured fields pulled out of unstructured input.
- `classification`: labels, routing or triage decisions over items.
- `chat`: answers and explanations with no artifact.
- `creative`: prose where voice and style matter.
- `translation`: text carried between human languages, or localized.
- `agentic`: a long autonomous run where the hard part is orchestrating many tools or steps. Ordinary coding with tools is `coding`.
- `vision`: work where the input that matters is an image, screenshot, chart or scan.

Complexity, read from five signals:

| Signal | low | medium | high |
|---|---|---|---|
| Scope | one file or small artifact | a few files or sections | many files, a subsystem, or unknown |
| Clarity | fully specified | a few decisions to make | open-ended, needs design |
| Reasoning | follows an existing pattern | adapts patterns, ordinary debugging | novel design, subtle bugs, hard math |
| Stakes | easy to undo | visible but recoverable | security, money, personal data, production, irreversible |
| Checkability | a test or compiler confirms it | partly checkable | only careful reading catches errors |

Take the highest level that scope, clarity or reasoning reaches. High stakes move it up one level. Weak checkability is a reason to go up when torn, because nothing else will catch a wrong answer. Project hints override all of this.

For a task with several parts, classify the task as a whole by its hardest part: that sets the model that plans and checks the work. Then classify each delegated piece on its own.

Do not ask the person to classify for you unless the task itself is unclear. `references/classification.md` has worked examples for every task type and the calls that are easy to get wrong.

## Acting well

What the pick changes depends on where you are:

- **Claude Code and other tools with subagents.** You choose the model of each subagent you start, so most of the savings come from sending mechanical work down to haiku, and most of the protection comes from sending hard pieces up. The person controls the session's own model (for example with `/model`), so there you can only recommend.
- **Chat apps without subagents.** Recommend only: say which model fits and that the person can switch in the model picker.
- **You do not know which model you are running as.** State the pick and carry on.

Moving work down to haiku saves far more than moving it between sonnet and opus, and every handoff has a cost of its own: writing the brief, the subagent re-reading files, checking the result. `references/delegation.md` covers when a handoff pays off, how to split a task into phases, how to brief a smaller model, how to check what comes back, and when to change reasoning effort. Read it before the first handoff of a session.

One agent is the default. A team (several subagents on one task) pays off only when the task has three or more independent pieces, each a substantial job (several files or hundreds of lines), each with its own files and its own check. `references/teams.md` has the full checklist, four team shapes with a model for each role, the rules that keep two workers out of the same file, a brief template, what a team costs against a single run, and the check to make before anything is merged or reported. Read it before starting a second subagent on the same task.

## Explaining a pick

When the person asks which model to use, or why you chose one, answer in full instead of the one-line form:

1. The task type and complexity you assigned, and the signals that decided them.
2. The pick, and what produced it: the default table, a project override, the project's preference, or a limit. `node "${CLAUDE_SKILL_DIR}/scripts/advisor.mjs" pick --task <type> --complexity <level>` prints the model and the rule behind it.
3. One tier down and one tier up, and what about the task would justify each.
4. How to use it: the model to switch to, or that you will delegate. When the task has several parts, also say whether one agent or a team fits and why, using the checklist in `references/teams.md`, with the model for each role.

If the project has no `.model-advisor.json`, add one line saying that "set up model advisor" would tailor the picks to this project.

## Learning from corrections

A correction is the best calibration data there is. When the person says a pick was too weak or needlessly strong, or a piece had to be escalated after failing twice:

1. Use the model they want now, and finish the task.
2. Then offer once to record it in `.model-advisor.json`: as a `classificationHints` sentence for a kind of work or a path ("Changes to the pricing engine are high complexity"), or as an `overrides` entry when a whole task type at one level should use a different model in this project.
3. Write it only on a clear yes. Show the exact change, then run `advisor.mjs validate`. If the project has a "Model selection" block in `CLAUDE.md`, refresh it with `advisor.mjs claude-md --write`.

Record patterns, not single tasks: a hint should still make sense for the next ten tasks of that kind.

## Checking the setup

`node "${CLAUDE_SKILL_DIR}/scripts/advisor.mjs" resolve --json` shows which config files apply, the resolved table, the settings and any warnings. Report in a few lines: whether routing rules are in context and where they came from (the plugin's session hook, the project's `CLAUDE.md`, or this skill), which files calibrate this project, and anything the script warns about. Show the table when the person asks for it.

## Files in this skill

- `references/classification.md`: worked examples and hard calls for classifying.
- `references/delegation.md`: splitting work, briefing smaller models, checking results, reasoning effort.
- `references/teams.md`: one agent or a team, the four team shapes, file ownership, worker briefs, team size and cost, the check before reporting.
- `references/setup.md`: calibrating a project and making routing the default for a team.
- `references/config.md`: every config field, how personal and project files combine, and how to apply them by hand.
- `scripts/advisor.mjs`: resolves and validates config, prints the routing rules, and maintains the `CLAUDE.md` block. Needs Node 18 or later.
- `policy.md` and `routing.json`: the wording of the rules and the default table. Maintainers edit these, not the generated block above.
