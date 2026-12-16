# Changelog

## 1.2.1

Fix for the session hook on Linux.

- The hook now waits for its input when the caller writes it a moment after starting the hook. Before, on Linux, it could read nothing and carry on without knowing the session source or whether it was running inside a subagent. The refresh then fell back to the "out of date" note, and a subagent could be given the rules text it does not need. macOS and Windows were not affected in our runs.
- One new test covers input that arrives late.

## 1.2.0

Opt-in refresh of the `CLAUDE.md` section.

- New setting `refreshClaudeMd` for the project's `.model-advisor.json` (default `false`). When it is `true` and `CLAUDE.md` already holds a "Model selection" section that is out of date, the session hook rewrites that section at session start, resume or clear, and Claude mentions once that the file changed and should be committed.
- The hook stays read-only unless a project turns this on. It never adds the section, never changes text outside it, keeps line endings, and leaves the file alone when it is a symbolic link, read-only, not valid UTF-8, larger than 1 MB, or when a config file has errors. It does not write on compaction or inside subagents.
- Only a project file can turn the refresh on. `"refreshClaudeMd": false` in the personal file turns it off everywhere.
- `/model-advisor:setup` offers the setting as a question of its own, after you agree to add the section to `CLAUDE.md`.
- `advisor.mjs validate` rejects a value that is not `true` or `false`, and `advisor.mjs resolve --json` reports the setting and where it came from. `claude-md --write`, `--check` and `--remove` are unchanged.
- One new eval case: a project that opted in gets its out-of-date section rewritten by the hook.
- `policy.md` gained a section for the new note, so a "Model selection" section written by an earlier version is reported as out of date once, although the rules did not change. Refresh it with `advisor.mjs claude-md --write`, or turn the new setting on.

## 1.1.0

One agent or a team.

- New reference `skills/model-advisor/references/teams.md`: a checklist for when a task should be split across several subagents (most should not), four team shapes with a model for each role, file ownership rules for parallel workers, a brief template, team size and cost against a single run, the check before anything is merged or reported, and when to go back to one agent.
- One new line in the routing rules, and four words in the line after them: several subagents on one task only when the person asks, or the task has three or more independent pieces that are each sizeable and checkable. The session text grows by about 340 characters.
- `/model-advisor:explain` and "which model" answers now also say whether one agent or a team fits a task with several parts.
- Three new eval cases: a small task that must stay with one agent, a large task where the person asks for a team, which should split with a model set per piece, and a coupled change that should not be split. Left to itself, sonnet keeps even a three-module build with one agent, which is the intended default.
- The wording of the rules changed, so a "Model selection" section already written to a project's `CLAUDE.md` is reported as out of date. Refresh it with `/model-advisor:setup`, or with `advisor.mjs claude-md --write`.

## 1.0.0

First shared release.

- Routing is on by default through a SessionStart hook that puts the rules, resolved for the current project, into every session.
- Per-project (`.model-advisor.json`) and personal (`model-advisor.json`) calibration, with validation.
- Direction-aware delegation rules: they differ depending on whether the session's model is larger or smaller than the pick.
- A generated "Model selection" section for `CLAUDE.md`.
- The `/model-advisor:setup`, `/model-advisor:explain` and `/model-advisor:status` commands.
- Tests and eval cases.
