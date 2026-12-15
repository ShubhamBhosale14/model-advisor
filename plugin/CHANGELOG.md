# Changelog

## 1.0.0

First shared release.

- Routing is on by default through a SessionStart hook that puts the rules, resolved for the current project, into every session.
- Per-project (`.model-advisor.json`) and personal (`model-advisor.json`) calibration, with validation.
- Direction-aware delegation rules: they differ depending on whether the session's model is larger or smaller than the pick.
- A generated "Model selection" section for `CLAUDE.md`.
- The `/model-advisor:setup`, `/model-advisor:explain` and `/model-advisor:status` commands.
- Tests and eval cases.
