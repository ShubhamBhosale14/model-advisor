# Setting up model advisor for a project

Run this when the person asks to set up or calibrate model selection, or accepts the offer to. It ends with a `.model-advisor.json` at the project root and, if the person wants it, with routing made the default for everyone who works in the repository.

`advisor.mjs` below means `node "<this skill's folder>/scripts/advisor.mjs"`. If you cannot run it, write the files by hand from `references/config.md`.

Nothing is written until the person has answered the questions in step 2. If you cannot ask them (a non-interactive run), end after step 2 with the questions and the config you would propose.

## 1. Look at what exists

- Run `advisor.mjs resolve --json`. It reports the config files already in effect, the resolved table and any warnings. An existing project file means this is an update: keep what is there unless the person wants it changed.
- Skim the project for what drives the calibration. Read only what you need:
  - Areas where a mistake is expensive: payments and billing, authentication and authorization, security, data migrations, infrastructure, anything that handles personal data.
  - Routine areas: documentation, generated code, fixtures, translations, simple scripts.
  - Size and shape: one service or many, the languages, how good the test coverage looks.
  - Anything the project's `CLAUDE.md` or `.claude/settings.json` already says about models.

## 2. Ask a few questions

Ask them all at once, with what you found as suggested answers. Four at most:

1. **Priority.** Save usage (`cost`), balanced, or best results (`quality`)?
2. **Limits.** Is there a largest model this project should use, or a model to avoid?
3. **Hard and routine areas.** Confirm the expensive areas you found and the routine ones. These become `classificationHints`.
4. **Known misfits.** Show the default table. Is there a kind of task here where the default would be too weak or needlessly strong? These become `overrides`.

Show the `.model-advisor.json` you would write from your suggested answers, then stop and wait for the reply. Do not create or change any file before the person has answered.

## 3. Write the project file

Once the person has answered, write `.model-advisor.json` at the project root with only the fields that differ from the defaults. For example:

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

Write hints as plain sentences about kinds of work or paths in this project. Five precise hints beat twenty vague ones.

Run `advisor.mjs validate` and fix anything it reports.

## 4. Check it against real work

Take three or four tasks typical of this project (ask the person, or take them from recent commits). Classify each one with the hints, look up the model with `advisor.mjs pick --task <type> --complexity <level>`, and show the results as a small table. Adjust the file until the person agrees with every row.

## 5. Offer to make it the default

Each of these changes something shared or personal, so offer them one at a time and act only on a clear yes.

- **Routing rules in `CLAUDE.md`.** `advisor.mjs claude-md --write` adds a "Model selection" section with this project's resolved rules, so every session in the repository follows them, including for teammates who have not installed the plugin. Run it again whenever `.model-advisor.json` changes. `advisor.mjs claude-md --check` says whether the section is current.
- **Keeping that section current.** Offer this only when the person said yes to the section above, and ask it as a question of its own: "Should the plugin keep that section current by itself? If you say yes, the plugin will rewrite its own Model selection section in `CLAUDE.md` when it is out of date and a session starts, for example after the plugin is upgraded. Nothing outside that section is touched. The file will then show as modified in git, so commit it. If you say no, sessions only report that the section is out of date, and you refresh it by hand." Add that it suits a team that updates the plugin together, because two plugin versions would each rewrite the section. Wait for the answer. On a clear yes, add `"refreshClaudeMd": true` to `.model-advisor.json` and run `advisor.mjs validate`. On anything else, leave the setting out. The setting does not change the section's text, so the section does not need to be written again.
- **A default session model.** If most work here is low or medium, suggest `"model": "sonnet"` in `.claude/settings.json`: sessions then start on sonnet, and hard pieces go up to opus through subagents. `"opusplan"` is an alternative that plans on opus and executes on sonnet. This changes how every teammate's sessions start in this repository, so explain that before asking. Leave it alone when the project is mostly hard work.
- **Personal settings.** Things that depend on the person and not on the project go in `model-advisor.json` in their Claude config folder (`~/.claude`): `"fable": "auto"` when their seat includes fable and they do not want to be asked each time, and `"announce": "changes"` or `"never"` when they find the one-line notice noisy.

## 6. Wrap up

List the files you created or changed. Say that `.model-advisor.json`, and any change to `CLAUDE.md` or `.claude/settings.json`, needs to be committed for the team to get it. Do not commit unless asked.

## Removing it

`advisor.mjs claude-md --remove` takes the section out of `CLAUDE.md`. Taking `refreshClaudeMd` out of `.model-advisor.json` stops the automatic refresh of that section. Deleting `.model-advisor.json` returns the project to the defaults.
