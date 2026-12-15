---
type: regex
pattern: 'calc_total'
match: not_contains
target: { source: file, path: src/report.py }
weight: 1
---

src/report.py no longer mentions calc_total.
