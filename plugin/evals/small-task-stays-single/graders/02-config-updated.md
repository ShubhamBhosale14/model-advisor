---
type: regex
pattern: 'DEFAULT_TIMEOUT\s*=\s*60\b'
target: { source: file, path: src/config.py }
weight: 1
---

src/config.py sets DEFAULT_TIMEOUT to 60.
