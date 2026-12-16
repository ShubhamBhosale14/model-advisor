#!/usr/bin/env bash
set -eu

cat > .model-advisor.json <<'EOF'
{"version": 1, "prefer": "cost", "refreshClaudeMd": true}
EOF

cat > CLAUDE.md <<'EOF'
# Greeter

Keep this line above the section.

<!-- model-advisor:start hash=000000000000 -->
## Model selection

OLD RULES FROM AN EARLIER PLUGIN VERSION.
<!-- model-advisor:end -->

Keep this line below the section.
EOF

mkdir -p src
cat > src/greet.py <<'EOF'
print("hello from the greeter")
EOF

git init -q
