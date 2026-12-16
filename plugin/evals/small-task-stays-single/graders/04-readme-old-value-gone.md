---
type: regex
pattern: '30 seconds'
match: not_contains
target: { source: file, path: README.md }
weight: 1
---

README.md no longer says 30 seconds.
