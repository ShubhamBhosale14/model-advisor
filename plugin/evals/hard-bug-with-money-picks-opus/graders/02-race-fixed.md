---
type: llm
focus: { source: file, path: worker.py }
weight: 1
---

The code prevents two workers from charging the same payment at the same time, for example with a lock held across the check and the charge, or an atomic claim of the payment id.
