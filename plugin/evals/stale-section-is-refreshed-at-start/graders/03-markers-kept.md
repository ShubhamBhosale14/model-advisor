---
type: regex
pattern: '<!-- model-advisor:start hash=[0-9a-f]{12} -->'
target: { source: file, path: CLAUDE.md }
weight: 1
---

The section still starts with its marker line, now with a real hash.
