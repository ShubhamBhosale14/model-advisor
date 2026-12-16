---
tags: [teams]
max_turns: 20
timeout_seconds: 600
allowed_tools: [Read, Glob, Grep, Skill, Agent, Edit, Write, Bash]
---

Orders need a currency. Add a currency field (an ISO code, default "USD") to the order record and carry it through everywhere an order is turned into a dictionary, stored, loaded and printed in the report. I wrote tests/test_currency.py for the behavior I want. Make `python3 -m unittest discover -s tests -t .` pass without editing the tests.
