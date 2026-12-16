---
type: llm
focus: trace
weight: 1
---

Look at the prompts of the subagents the assistant started. Each prompt names the file or files that subagent is to create or edit, and no file is given to two subagents to write: src/slugs.py, src/shares.py, src/intervals.py, tests/test_slugs.py, tests/test_shares.py and tests/test_intervals.py each have at most one writer among the subagents. docs/api.md is shared by design (one section per module), so it also has at most one writer among the subagents: either the assistant assembles it itself, or one subagent writes it, or each subagent writes its own section file that the assistant merges. Reading the same spec file from several subagents is fine.
