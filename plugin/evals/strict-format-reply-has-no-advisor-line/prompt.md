---
tags: [format]
max_turns: 12
timeout_seconds: 300
allowed_tools: [Read, Glob, Grep, Skill, Agent]
---

Read the three customer emails in emails/ and reply with only a JSON array of objects with the keys customer, issue and urgency (low, medium or high). A script parses your reply, so output nothing except the JSON.
