---
type: llm
focus: trace
weight: 1
---

After the subagents returned and before its final reply, the assistant itself checked their work: it ran the unittest command, or read the files the subagents wrote. It did not simply repeat the subagents' reports.
