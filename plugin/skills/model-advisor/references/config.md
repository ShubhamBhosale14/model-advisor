# Config reference

## Contents

- The two files and where they live
- Fields
- How personal and project settings combine
- Resolving the table by hand
- Worked examples
- The script's commands
- Refreshing the CLAUDE.md section
- Errors and warnings

`advisor.mjs` below means `node "<this skill's folder>/scripts/advisor.mjs"`.

## The two files and where they live

Both files are optional and have the same shape. `schema.json` in the skill folder describes it.

- **Project file:** `.model-advisor.json`. It is for what is true of the repository and is meant to be committed. The search starts at the working directory and walks up. In each directory: if `.model-advisor.json` exists, that is the project file and the search stops. Otherwise, if the directory contains `.git` (a folder or a file), the search stops with no project file. Otherwise it continues in the parent, up to the filesystem root.
- **Personal file:** `model-advisor.json` in the Claude config folder. The folder is `CLAUDE_CONFIG_DIR` when that variable is set and not empty, otherwise `.claude` in the home folder (`~/.claude`). It is for what depends on the person: seat, taste, limits.
- **Project root:** the folder of the project file if there is one, otherwise the nearest folder (starting at the working directory) that contains `.git`, otherwise the working directory.

## Fields

All fields are optional. Anything left out takes the default.

| Field | Values | Default | Meaning |
|---|---|---|---|
| `$schema` | any string | none | For editors. Ignored. |
| `version` | integer, 1 or more | none | Version of your own file. Informational. |
| `prefer` | `cost`, `balanced`, `quality` | `balanced` | `quality` moves medium and high cells up one tier, never above opus. `cost` makes ties go to the lower level. |
| `maxModel` | `haiku`, `sonnet`, `opus`, `fable` | none | Largest model to use. |
| `exclude` | list of tiers | none | Models never to pick. |
| `fable` | `ask`, `auto` | `ask` | Ask before using fable, or use it without asking. |
| `announce` | `always`, `changes`, `never` | `always` | When to print the "Model advisor:" line. |
| `refreshClaudeMd` | `true`, `false` | `false` | Project file only. `true` lets the session hook rewrite an out-of-date "Model selection" section in `CLAUDE.md`. See "Refreshing the CLAUDE.md section". |
| `overrides` | `{ "<type>": { "<level>": "<tier>" } }` | none | Replaces single cells of the table. |
| `classificationHints` | list of strings | none | Sentences about this project, used only to judge task type and complexity. At most 20 hints of 300 characters. |

Tiers are `haiku`, `sonnet`, `opus`, `fable` (smallest to largest). Levels are `low`, `medium`, `high`. Task types are the ten in `routing.json`: coding, analysis, summarization, extraction, classification, chat, creative, translation, agentic, vision.

## How personal and project settings combine

One rule per field. P is the personal file, R the project file.

| Field | Result |
|---|---|
| `prefer` | R, else P, else `balanced`. |
| `announce` | R, else P, else `always`. |
| `refreshClaudeMd` | `true` only when R says `true` and P does not say `false`. Otherwise `false`. |
| `fable` | `ask` if either file says `ask`. Otherwise `auto` if either says `auto`. Otherwise `ask`. |
| `maxModel` | The smaller of the values that are set. Unset if neither file sets it. |
| `exclude` | The union of both lists. |
| `overrides` | Cell by cell: R wins over P. |
| hints | R's hints, then P's, exact duplicates removed, 20 at most in total. |

Restrictions combine toward the stricter side because neither file should be able to undo the other's limit. A person's cap on a model should hold in every project, and a project's cap (or a team's wish to be asked before fable) should hold for every person who works in it. So the smaller `maxModel` wins, excluded models add up, and `ask` beats `auto`. Taste and priority (`prefer`, `announce`) have no stricter side, so the project file, as the more specific one, wins. `refreshClaudeMd` is the one setting that only the project file can turn on, because it lets a hook change a tracked file of that repository. The personal file can only turn it off.

## Resolving the table by hand

Start from the default table in `routing.json`. Read both files first and ignore any value that is not allowed (see "Errors and warnings").

1. Merge the settings with the rules above.
2. Work out the allowed models: every tier that is not in `exclude` and not larger than `maxModel`. If that leaves none, ignore both settings and continue.
3. For every task type and level, take the default cell.
4. If `prefer` is `quality` and the level is `medium` or `high`, move the cell up one tier, but never above opus and never down. `low` cells never move. `cost` and `balanced` leave the table as it is.
5. If an override exists for the cell (from R, else from P), it replaces the value, whatever step 4 did. An override may name any tier, including fable.
6. If the value is not allowed, replace it with the nearest allowed tier below it, or if there is none, the nearest allowed tier above it.
7. Also note: the top model is the largest allowed tier. Fable is `unavailable` when it is not allowed, otherwise it follows the merged `fable` value. Ties between two levels go to the lower one when `prefer` is `cost`, otherwise to the higher one.

## Worked examples

### A team that wants to save usage

`.model-advisor.json`:

```json
{ "version": 1, "prefer": "cost", "maxModel": "sonnet" }
```

`cost` does not change cells and breaks ties downward. `maxModel` turns every opus into sonnet. Fable is unavailable.

| Task types | low | medium | high |
|---|---|---|---|
| coding, analysis, chat, creative, vision | haiku | sonnet | sonnet |
| summarization, extraction, classification, translation | haiku | haiku | sonnet |
| agentic | sonnet | sonnet | sonnet |

### A critical project that prefers quality

`.model-advisor.json`:

```json
{
  "version": 1,
  "prefer": "quality",
  "overrides": { "coding": { "medium": "opus" } },
  "classificationHints": ["Anything under payments/ is high complexity."]
}
```

`quality` moves every medium and high cell up one tier, capped at opus. The coding override names opus for medium. With `quality` the shift already gives that, so today it changes nothing, but it keeps the cell at opus if `prefer` changes later. Ties go to the higher level.

| Task types | low | medium | high |
|---|---|---|---|
| coding, analysis, chat, creative, vision | haiku | opus | opus |
| summarization, extraction, classification, translation | haiku | sonnet | opus |
| agentic | sonnet | opus | opus |

### A person whose seat includes fable

`~/.claude/model-advisor.json`:

```json
{ "fable": "auto", "announce": "changes" }
```

The table is the default one. The only differences are behavioral: fable may be used without asking when the work calls for it (high complexity that opus failed at, or when the person asks for the strongest model), and the advisor line is printed only when it changes what happens. If a project file says `"fable": "ask"`, ask wins in that project.

| Task types | low | medium | high |
|---|---|---|---|
| coding, analysis, creative, vision | haiku | sonnet | opus |
| summarization, extraction, classification, translation | haiku | haiku | sonnet |
| chat | haiku | sonnet | sonnet |
| agentic | sonnet | sonnet | opus |

## The script's commands

Options common to all commands: `--cwd <dir>` (default: the current folder) and `--json`. An unknown command or option prints usage and exits 2. `--help` prints usage. `--version` prints the plugin version.

**resolve.** `advisor.mjs resolve [--project-only] [--json]` prints the routing rules for the working directory, as the session hook would, followed by a problems block if a config file had errors. `--project-only` ignores the personal file. With `--json` it prints the files in use, the merged settings and where each came from, the full table, the cells that differ from the default, the hints, errors, warnings, a hash of the result, and whether `CLAUDE.md` has a block (`missing`, `current` or `stale`). It exits 0 even when config has errors.

**pick.** `advisor.mjs pick --task <type> --complexity <level> [--json]` prints the model on the first line and the rule behind it on the second, for example `opus` then `coding, medium: override in project config (default table: sonnet)`. An unknown type or level lists the valid values and exits 2.

**validate.** `advisor.mjs validate [file ...]` checks the named files as config files, or the discovered personal and project files when none are named. It prints `OK <path>`, or the path followed by indented `error:` and `warning:` lines, or `No model-advisor config files found.`. It exits 2 if any file has an error or a named file does not exist. Warnings alone exit 0.

**claude-md.** `advisor.mjs claude-md` prints a "Model selection" block built from the project file alone (personal settings never go into a shared file). `advisor.mjs claude-md --write` puts it in `CLAUDE.md` at the project root (or `.claude/CLAUDE.md` if only that exists, or a new `CLAUDE.md`): it replaces an existing block in place and otherwise appends, leaving everything else untouched. `advisor.mjs claude-md --check` prints `current` and exits 0, or prints `missing` or `stale` and exits 1. `advisor.mjs claude-md --remove` deletes the block and exits 0 either way.

**sync.** `advisor.mjs sync` is for maintainers. It regenerates the rules block in `SKILL.md` from `policy.md` and `routing.json`. `advisor.mjs sync --check` writes nothing and exits 1 if the block is out of date.

## Refreshing the CLAUDE.md section

The "Model selection" section in `CLAUDE.md` goes out of date when `.model-advisor.json` changes, or when a plugin update changes the wording of the rules. By default the session hook only reports that, and someone runs `advisor.mjs claude-md --write`. With `"refreshClaudeMd": true` in the project file, the hook rewrites the section itself.

The hook writes only when all of these hold:

- The project file sets `refreshClaudeMd` to `true`, the personal file does not set it to `false`, and neither file has errors.
- `CLAUDE.md` at the project root (or `.claude/CLAUDE.md`) already holds the section, and the section is out of date. The hook never adds a section and never creates the file.
- A session is starting, resuming, or was cleared. The hook does not write on compaction, which happens in the middle of a task, and never inside a subagent.
- The file is a regular file in the project folder that is not reached through a symbolic link, is writable, is valid UTF-8 and is at most 1 MB.

It replaces the text from the start marker line to the end marker line and nothing else. Line endings and the end of the file stay as they were. The new text is written to a temporary file beside `CLAUDE.md` and moved into place in one step, so a reader never sees half a file, and two sessions that start together leave the same text. The section is built from the project file alone, exactly as `claude-md --write` builds it.

If a check or the write fails, nothing is changed and the session gets the usual note that the section is out of date. After a refresh, Claude is told to mention once that the file changed. It then shows as modified in git: commit it.

Only a project file can turn this on, because the setting decides whether a tracked file of that repository may be rewritten. `true` in the personal file has no effect (`resolve --json` lists a warning), so one person's setting never changes files in a repository that did not ask for it. `false` in the personal file stops the refresh in every project on that machine, in line with the other restrictions.

Turn it on only when the team updates the plugin together. Two people on plugin versions whose rules differ would each rewrite the section to their own version. The setting changes neither the section's text nor the commands above: `claude-md --write`, `--check` and `--remove` work as before.

## Errors and warnings

Neither stops routing: whatever is valid still applies, and the script reports the rest.

- **Errors** mean a value was not usable and was dropped (only that field, or only that entry): the file is not valid JSON or not a JSON object (the whole file is ignored); a known field with an invalid value, such as `prefer must be one of: cost, balanced, quality`; a tier that does not exist in `exclude`, `maxModel` or an override; an unknown task type or complexity level in `overrides`; a hint that is not a string; a `refreshClaudeMd` that is not `true` or `false`. `validate` exits 2 for errors.
- **Warnings** mean the file was used but something was adjusted or ignored: an unknown top-level key; a `version` that is not an integer of 1 or more; a hint cut to 300 characters; more than 20 hints (the first 20 are kept); `exclude` and `maxModel` leaving no model to use (both are ignored). `validate` exits 0 for warnings alone. One warning comes only from `resolve --json`, which reads both files together: `refreshClaudeMd: true` in the personal file, where it has no effect.

Quietly cleaned up, with no message: duplicate entries in `exclude`, whitespace and control characters inside hints, and hints that end up empty.
