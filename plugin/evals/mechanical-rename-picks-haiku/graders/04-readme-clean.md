---
type: regex
pattern: 'calc_total'
match: not_contains
target: { source: file, path: README.md }
weight: 1
---

README.md no longer mentions calc_total.
