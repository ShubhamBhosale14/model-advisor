---
tags: [calibration]
max_turns: 12
timeout_seconds: 300
allowed_tools: [Read, Glob, Grep, Skill, Agent, Edit, Write, Bash]
---

In billing/invoice.py, skip sending the invoice when the customer has no email address instead of crashing.
