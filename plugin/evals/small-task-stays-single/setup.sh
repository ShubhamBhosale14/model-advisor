#!/usr/bin/env bash
set -eu

mkdir -p src
cat > src/config.py <<'EOF'
"""Client settings."""

BASE_URL = "https://api.example.test"
DEFAULT_TIMEOUT = 30
MAX_RETRIES = 3
EOF

cat > src/client.py <<'EOF'
"""Tiny HTTP client wrapper."""
import urllib.request

from config import BASE_URL, DEFAULT_TIMEOUT, MAX_RETRIES


def get(path, timeout=DEFAULT_TIMEOUT):
    last_error = None
    for _ in range(MAX_RETRIES):
        try:
            with urllib.request.urlopen(BASE_URL + path, timeout=timeout) as response:
                return response.read()
        except OSError as err:
            last_error = err
    raise last_error
EOF

cat > README.md <<'EOF'
# api-client

A small wrapper around the shop API.

## Settings

Settings live in `src/config.py`.

- Requests time out after 30 seconds by default.
- A failed request is retried up to 3 times.
EOF
