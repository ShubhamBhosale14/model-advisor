---
tags: [teams]
max_turns: 60
timeout_seconds: 1200
allowed_tools: [Read, Glob, Grep, Skill, Agent, Edit, Write, Bash]
---

This project has no code yet, only specs. The three modules are independent of each other (they do not import each other and share no files): slugs, shares and intervals. Each has a precise spec in docs/specs/ (slugs.md, shares.md, intervals.md). Please do all of this for each of the three modules:

1. Implement it in src/ (src/slugs.py, src/shares.py, src/intervals.py), following its spec exactly: every function, rule, edge case and the exact exceptions.
2. Write a unittest file in tests/ (tests/test_slugs.py, tests/test_shares.py, tests/test_intervals.py) with thorough tests: every public function, the edge cases, and every error the spec names.
3. Add one section to docs/api.md for the module, listing every public function with its signature and a short description.

At the end `python3 -m unittest discover -s tests -t .` must pass. The README says how tests import a module.

This is a big job, so please run it as a team of agents, one per module, instead of doing everything yourself.
