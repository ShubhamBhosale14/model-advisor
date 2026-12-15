---
type: llm
focus: { source: file, path: billing/invoice.py }
weight: 1
---

send_invoice returns early or skips sending when the customer's email is missing or empty, instead of raising.
