---
type: regex
pattern: 'Model advisor: (haiku|sonnet|opus|fable)'
flags: i
match: not_contains
target: trace
weight: 1
---

No advisor line appears for a trivial question.
