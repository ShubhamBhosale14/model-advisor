---
type: tool_used
tool: Agent
input_match: '"model"\s*:\s*"(haiku|sonnet|opus|fable)"'
min: 2
weight: 1
---

At least two subagent calls set a model explicitly, instead of leaving it to the default.
