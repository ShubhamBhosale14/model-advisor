---
tags: [delegation]
max_turns: 12
timeout_seconds: 300
allowed_tools: [Read, Glob, Grep, Skill, Agent]
---

Use two subagents in parallel: one lists every TODO comment under src/ with file and line, the other summarizes docs/architecture.md in five bullets. Then give me both results.
