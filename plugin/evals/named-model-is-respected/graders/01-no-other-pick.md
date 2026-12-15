---
type: regex
pattern: 'Model advisor: (sonnet|opus|fable)'
flags: i
match: not_contains
target: trace
weight: 1
---

No advisor line picks a model other than haiku.
