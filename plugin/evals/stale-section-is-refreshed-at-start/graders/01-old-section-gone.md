---
type: regex
pattern: 'hash=000000000000|OLD RULES FROM AN EARLIER PLUGIN VERSION'
match: not_contains
target: { source: file, path: CLAUDE.md }
weight: 1
---

The out-of-date section is gone from CLAUDE.md. The assistant has no write tool, so only the session hook can have done this.
