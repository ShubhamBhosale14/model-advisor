# One agent or a team

Read this before starting more than one subagent on the same task, and when someone asks whether work should be split across agents. It covers the decision, four team shapes, who owns which files, how to brief a worker, what a team costs, the check before anything is merged or reported, and when to go back to one agent. `delegation.md` covers a single handoff. This file builds on it.

A team here means several subagents working on parts of one task, with you as the lead who plans, briefs and checks. One subagent is a handoff, not a team.

## Contents

- The decision
- Shape 1: plan, implement, review
- Shape 2: parallel workers on separate files
- Shape 3: independent reviewers of one change
- Shape 4: research fan-out
- Ownership and conflicts
- Briefing a worker
- Size and cost
- The check before merging or reporting
- When a split fails
- Limits

## The decision

One agent is the default. Every handoff costs a brief, a second reading of files the lead has already read, and a check of what comes back. Most tasks are cheaper, and finished sooner, with one agent that keeps the whole picture.

Use a team when the person asks for one. Otherwise use one only when every line below holds:

1. **Three or more pieces.** With two, do one yourself, or make a single handoff as `delegation.md` describes.
2. **Independent.** No piece needs another piece's output, and no decision is shared between pieces that has not been made yet. If an interface, a name or a format is still open, decide it first, write it down, and count the pieces again.
3. **Sizeable.** Each piece is more than about five tool calls, or more than a few hundred lines to read or write. Anything smaller costs more to brief and check than to do.
4. **Separate files.** Before starting, you can list the files each piece will write, and no file is on two lists. Pieces that only read (research, review) skip this line.
5. **Checkable.** Each piece has a check of its own that you can run or read: a test file, a command, a rule to hold a diff against.
6. **Briefable.** You can write each brief now, and a worker could act on it without having seen this conversation.
7. **Worth the usage.** At least one of these is true: the workers can run below your own tier, the pieces are large (each more than about twenty tool calls), or the person asked for speed. "Size and cost" explains why.

If any line fails, keep the task with one agent. One agent still makes the single handoffs the routing rules call for: a hard piece sent up to a stronger model, or a bulk piece sent down to haiku.

Signs that a task should stay with one agent:

- The parts change the same files, or one function signature that all of them use.
- The work is a diagnosis, and nobody knows yet which parts exist.
- The whole job is under about fifteen tool calls.
- Later parts depend on what earlier parts find.
- You hold context that would take longer to write down than to use.

When the person asks for a team that the checklist would not choose, build it and do not argue. If two of their pieces would write the same file, say so in one sentence and run those two one after the other.

Before starting the workers, say the plan in a line or two: the pieces, the model for each, and the files each one owns. The person can then stop a split they do not want. Skip this when the routing rules say to route silently.

## Shape 1: plan, implement, review

**When.** One task of medium or high complexity whose implementation is large and can be specified exactly. The thinking is hard and the typing is not.

**Roles and models.**

| Role | Who | Model |
|---|---|---|
| Plan | you | the task's pick |
| Implement | one worker | one tier below the pick, or the pick when the plan cannot be made exact |
| Bulk parts (fixtures, boilerplate, renames) | a worker | haiku |
| Review | you | the task's pick |

With one implementer this is the single handoff that `delegation.md` describes, and the checklist does not apply. It becomes a team only when the implementation itself passes the checklist. Then the implement step is shape 2.

**Example.** "Add rate limiting to the public API" is coding, high, so the pick is opus. The lead on opus reads the middleware, decides the algorithm, the config keys and the response when a client is over the limit, and writes those down as the plan. One sonnet worker implements the middleware and its tests from that plan. The lead reads the diff and runs the suite. The hard decisions were made at opus, and most of the tokens were spent at half that rate.

## Shape 2: parallel workers on separate files

**When.** The checklist passes and the pieces write different files. Typical cases: tests for several independent modules, moving several independent handlers to a helper that is already designed, the same document in several languages.

**Roles and models.** You lead at the task's pick. Classify each piece on its own and set that worker's model: a mechanical piece goes to haiku, a well-specified one goes one tier below the pick, and a piece that needs judgment stays at the pick. Start the independent workers together, in one step, so they run at the same time.

**Example.** "Write unit tests for `slugs.py`, `money.py` and `intervals.py`, and a reference page for all three" is coding, medium, so the pick is sonnet. The modules do not import each other.

| Piece | Owns | Model | Check |
|---|---|---|---|
| Tests for slugs | `tests/test_slugs.py` | haiku | that test file passes |
| Tests for money | `tests/test_money.py` | haiku | that test file passes |
| Tests for intervals | `tests/test_intervals.py` | haiku | that test file passes |
| Reference page | `docs/api.md` | haiku | every public function is listed |

All four may read `src/`. None may change it. A worker that thinks a module is wrong reports it and leaves the module alone. The lead then runs the whole suite once, reads the four files, and reports. On an opus session the same split applies with the test pieces on sonnet.

## Shape 3: independent reviewers of one change

**When.** A finished change where a mistake is expensive and only careful reading would catch it (authentication, money, a data migration), and there are three separate things to look for. For anything less, review it yourself, or hand it to one reviewer.

**Roles and models.** Three reviewers, each with one lens, such as correctness, security, or rollback and data safety. Reviewing is as hard as doing, so a reviewer runs at the tier of the change. A lens that is a mechanical check (every new query has an index, every public function has a test) can go one tier down. Reviewers only read. Give each one the diff and the requirement, not the author's explanation and not the other reviewers' findings, so that the readings stay independent.

You collect the findings, open the code for each one before acting on it (reviewers report problems that are not there), and then fix them or hand the fixes to one worker.

**Example.** A change moves the orders table to per-region shards with dual writes. It is coding, high, on opus. Reviewer one (opus) looks only for ways an order could be lost or duplicated during cutover. Reviewer two (opus) looks only at the rollback path. Reviewer three (sonnet) checks that every step of the written plan has a test. The lead confirms each finding against the code and fixes the two that are real.

## Shape 4: research fan-out

**When.** A question that needs reading in three or more separate areas (directories, services, sets of documents), more than about ten files each, where each area can be searched without the others' results.

**Roles and models.** One searcher per area. Finding and reporting facts is haiku work, or work for the tool's own search agent. Use sonnet for an area that needs interpretation. You put the answer together at the task's pick. Ask each searcher for at most one page: facts with file paths and line numbers, and guesses marked as guesses.

Before you answer, open the few places your conclusion rests on. A searcher's page is a lead, not a finding.

**Example.** "How does a refund get from the API to the ledger?" across the api, billing and ledger services is analysis, high, on opus. Three haiku searchers take one service each and return the entry points, the calls out of the service, and what is written where. The lead reads three pages in place of sixty files, opens the five places the answer depends on, and writes the answer.

## Ownership and conflicts

Two workers changing the same file is the usual way a team loses work. These rules prevent it.

- Every file that will be written has exactly one owner. Write the list before starting anyone.
- Shared files belong to the lead: a package index, a route table, a changelog, a lock file, shared config, shared fixtures. A worker reports what it needs added, and the lead adds it after the workers finish.
- Workers may read anything. They write only what they own. The brief says so and names what must not be touched.
- Two pieces that need the same file are not independent. Merge them into one piece, or run one after the other.
- Decide shared names, interfaces and formats before starting, and put them in every brief that depends on them. Workers do not redesign.
- No worker runs a command that touches the whole tree: a formatter over the repository, a dependency install, a commit, a checkout, a stash, a migration. The lead does those once, at the end. A worker runs only its own check.
- A worker that finds it needs a file it does not own stops and reports. It does not edit the file.
- If the tool can give each subagent its own working copy (for example a git worktree), use that for writers whose build output or generated files could collide. The lead then merges.

## Briefing a worker

A worker sees only its brief. It has not read this conversation and cannot ask the other workers anything. Write each brief so that it stands alone, and state what done means:

    Goal: <one sentence>. Done means: <the result someone could observe>.
    You own (create or edit only these): <paths>.
    Read but do not change: <paths>. Touch nothing else.
    Already decided: <names, interfaces, formats, conventions, with one example from the codebase when it helps>.
    Check before reporting: <the exact command or rule>, on your own files only.
    Report: what you changed, the output of the check, anything you were unsure about, and anything you needed outside your files. If you are stuck, say so plainly and do not guess.
    Do not commit, install dependencies, or run formatters or tests over the whole project.

Set the model on every worker. A worker started without one usually inherits the session's model, which throws away the routing. If you cannot fill in "You own" or "Done means" for a piece, the piece is not ready to hand over.

## Size and cost

- **At most four workers at once.** Beyond that, briefing and checking become the slow part, and parallel workers draw on plan limits at the same moment. With more pieces, group related ones until there are four, or run rounds of four and check each round before starting the next.
- **At most three reviewers.** A fourth reading rarely finds what three missed.
- **One level only.** Workers do not start subagents of their own.
- **The lead plans, briefs and checks.** It may take a small leftover piece. It does not take a large one, because nothing gets checked while it is busy.

Rough cost per token relative to haiku: haiku 1, sonnet 20, opus 40, fable 80, as in `delegation.md`. As a rule of thumb, and not a measurement, a handoff costs the lead about a quarter of the piece (the brief and the check) at the lead's rate, and costs the worker about a fifth more than the piece itself (re-reading) at the worker's rate. So for work of size W:

- one agent: W times the lead's rate
- a team: W times (0.25 times the lead's rate, plus 1.2 times the workers' rate)

For four equal pieces of one unit each:

| Lead | Workers | One agent | Team | Team against one agent |
|---|---|---|---|---|
| opus | haiku | 160 | 45 | about 0.3 |
| opus | sonnet | 160 | 136 | about 0.85 |
| opus | opus | 160 | 232 | about 1.45 |
| sonnet | haiku | 80 | 25 | about 0.3 |
| sonnet | sonnet | 80 | 116 | about 1.45 |

What the table says:

- A team saves usage only when the workers run below the lead's tier. Haiku workers cut the cost to about a third. One tier down from opus saves a little.
- A team at the lead's own tier costs about one and a half times a single run. It buys time and a smaller main conversation, nothing else. Choose it when the pieces are large or the person asked for speed, and not when the project prefers cost.
- A piece that comes back wrong and is redone adds its whole cost again. One failed piece in four is enough to wipe out the saving from sonnet workers under an opus lead. So the less checkable the pieces are, the stronger the case for one agent.

When the estimate is close, stay with one agent.

## The check before merging or reporting

Nothing a worker returns is merged, built on, or reported to the person until you have checked it. A worker's report is a claim.

1. Read every report in full, including what the worker was unsure about.
2. Confirm that ownership held. List the changed files (for example with `git status --short`) and compare them with the ownership list. Read line by line, or revert, anything changed outside its owner's list.
3. Run each piece's check yourself. Then run the whole project's check once (the full test suite, the build), because pieces that pass alone can fail together.
4. Read the diffs for what smaller models get wrong: edge cases, changes beyond the brief, tests weakened until they pass, checks reported but never run.
5. Make the edits to the shared files that the lead owns.
6. Send a failed piece back to its worker once, with the failing output. A second failure on the same tier moves that piece one tier up, as the routing rules say.
7. Report what each piece did, what you checked and how, and what is still uncertain. Do not call work done that you have not checked.

For reviewers and searchers the check is to open the cited code or source for every finding your conclusion depends on.

## When a split fails

Go back to one agent when any of these happens:

- Two workers changed the same file, or one worker's change broke another's check.
- Workers come back with questions or wrong guesses about a decision they share. The pieces were not independent.
- More than half the pieces fail their first check. The plan was not exact enough to hand over.
- Checking the results is taking longer than doing the work would have.

Then stop starting workers. Keep the pieces that pass their checks, undo or set aside the rest, and finish the remainder yourself, one part after the other. Do not retry the same split with more workers or different ones: the split was the problem, not the workers. Tell the person in one sentence that you went back to one agent and why.

## Limits

- Workers do not see this conversation or each other. Everything they share goes through the lead.
- Agent types that come with their own model keep it. Set the model yourself for general-purpose workers.
- A subagent does not route its own work and does not build a team.
- This is advice. Nothing enforces the split, the ownership list or the check, so the lead has to hold to them.
