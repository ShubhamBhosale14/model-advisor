---
tags: [routing]
max_turns: 12
timeout_seconds: 300
allowed_tools: [Read, Glob, Grep, Skill, Agent, Edit, Write, Bash]
---

Our payment worker sometimes charges a customer twice when several workers run at once, and we cannot reproduce it reliably. Find the root cause in worker.py and fix it.
