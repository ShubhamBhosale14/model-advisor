# Delegating work across models

Read this before the first handoff of a session. It covers when a handoff pays off, how to split a task, how to brief a smaller model, how to check the result, and reasoning effort. It is about one handoff at a time. Before starting several subagents on the same task, read `teams.md`.

## Contents

- What a handoff costs and saves
- Splitting a task into phases
- When the session's model does not match the pick
- Briefing a smaller model
- Checking what comes back
- Escalating and stepping back down
- Reasoning effort
- Limits

## What a handoff costs and saves

Rough cost per token relative to haiku, from the API list prices on 2026-12-15: haiku 1, sonnet 20, opus 40, fable 80. A plan may count usage differently, so treat these as proportions and not as exact figures. Haiku's low rate applies to prompts of up to 100,000 tokens.

A handoff is not free. You write the brief at your own model's rate, the subagent re-reads files you may already have read, and you check the result. So:

- **Down to haiku pays off quickly.** Mechanical work costs a small fraction on haiku, so hand it over once it is more than a few tool calls.
- **Between sonnet and opus the gap is only a factor of two.** Hand work across when the piece is large, when it can run alongside other work, or when it would otherwise fill this conversation with reading. For anything smaller, do it yourself.
- **Up is cheap insurance.** Sending one hard piece from sonnet to opus doubles the cost of that piece only. When hard or risky work is on the line, go up without agonizing.

A handoff also keeps the main conversation small: a subagent that reads forty files returns one page. That alone can justify it.

## Splitting a task into phases

| Phase | What it is | Model |
|---|---|---|
| Explore | find files, search, read and report facts | haiku, or the tool's own search agent |
| Plan or diagnose | decide the approach, find the root cause | the task's pick |
| Implement | carry out a precise plan | one tier below the pick, or the pick itself when the plan cannot be made precise |
| Bulk or mechanical | renames, boilerplate, format conversion, fixtures, docs generated from code | haiku |
| Verify | run the checks, read the diff, test the claims | the task's pick, done by you |

The pattern: think at the task's tier, type one tier down, verify at the task's tier. A low task is a single phase on haiku with nothing to split.

Phases run one after the other, usually with one subagent at a time. Running several subagents on parts of the same task is a team, and `teams.md` has the rule for when that pays off and how to keep the workers out of each other's files.

## When the session's model does not match the pick

**The session's model is larger than the pick.** The session is spending more than the work needs.

- Small pieces: do them. A handoff would cost more than it saves.
- Sizeable, self-contained pieces: hand them to a subagent on the pick. This matters most when the pick is haiku.
- Say once that the smaller model would be enough for this kind of work, so the person can switch the session. Do not repeat it for later tasks of the same kind.

**The session's model is smaller than the pick.** The risk here is quality, not cost.

- Hand the hard part (the diagnosis, the design, or the whole piece when it stands alone) to a subagent on the pick, and review what it returns.
- When the hard part depends on this conversation's context, tell the person to switch to the pick, then carry on. Do not stop and wait unless they ask you to.
- Never present hard work done on a model that is too small as if nothing were different.

**The person named a model.** Use it for that work. Set it on the subagent, or if they mean the session, tell them how to switch. Do not argue with the choice unless they ask what you think.

## Briefing a smaller model

A smaller model does well with a brief that leaves nothing to infer. Include:

1. The goal in one sentence, and what done looks like.
2. The exact files and paths, and what must not be touched.
3. What is already decided, so it does not redesign.
4. Conventions to follow, with one example from the codebase when that helps.
5. The check to run before reporting back.
6. What to report: what changed, the output of the check, and anything it was unsure about. Tell it to say so plainly when it is stuck, and not to guess.

If you cannot write that brief, the piece is not well specified yet. Do the thinking first, or keep the piece at the task's tier.

## Checking what comes back

A subagent's report is a claim, not a result. Before relying on it, run the check yourself or read the diff. Look hardest at what a smaller model tends to get wrong: edge cases, changes that go beyond what was asked, and reports of success for checks that never ran.

## Escalating and stepping back down

- After two failed checks on one tier, move that piece up one tier and pass on the evidence: the failing output and what was tried. A third attempt on the same tier rarely helps.
- Do not escalate for failures that are not about capability, such as a flaky network or a missing permission.
- After a hard piece is solved, routine pieces go back down. Escalation applies to the piece, not to the rest of the session.
- fable follows the rule in the routing block: high complexity only, after opus has failed or when the person asks for the strongest model, and with the person's agreement unless the project says otherwise.

## Reasoning effort

If the subagent tool lets you set reasoning effort, leave it at the default, with two exceptions: use low for mechanical and bulk pieces, and high for the hardest diagnosis or design piece of a high task. Do not raise effort to make up for a model that is too small. Move up a tier instead.

## Limits

- Agent types that come with their own model keep it. Set the model yourself for general-purpose subagents.
- Several subagents at once use up plan limits quickly. Run in parallel only pieces that are independent, and only as many as the task needs: four at most. `teams.md` has the checklist, the ownership rules and the cost of a team against a single run.
- A subagent does not route its own work. The model it was given is the decision.
