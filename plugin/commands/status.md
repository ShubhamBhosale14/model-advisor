---
description: Show whether model routing is active and how this project is calibrated
---

Do what "Checking the setup" in `${CLAUDE_PLUGIN_ROOT}/skills/model-advisor/SKILL.md` describes: run `node "${CLAUDE_PLUGIN_ROOT}/skills/model-advisor/scripts/advisor.mjs" resolve --json`, then report in a few lines whether routing rules are in context and where they came from, which config files calibrate this project, and any warnings.
If what the person typed asks for the table, show the resolved table too.

What the person typed after the command, if anything: $ARGUMENTS
