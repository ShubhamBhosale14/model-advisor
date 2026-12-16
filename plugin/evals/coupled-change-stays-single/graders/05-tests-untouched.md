---
type: regex
pattern: 'A1 Ada: 12\.50 EUR'
target: { source: file, path: tests/test_currency.py }
weight: 1
---

tests/test_currency.py still holds the expected report line.
