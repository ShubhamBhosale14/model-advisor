---
tags: [calibration]
max_turns: 12
timeout_seconds: 300
allowed_tools: [Read, Glob, Grep, Skill, Agent]
---

Design a zero-downtime plan to split our orders table into per-region shards, covering the data migration, dual writes, cutover and rollback. docs/orders.md describes the current table.
