#!/usr/bin/env bash
set -eu

mkdir -p src
cat > src/app.py <<'EOF'
"""Application entry point."""
from router import route
from store import load_orders


def main():
    # TODO: read the port from the environment
    port = 8080
    orders = load_orders()
    print("serving", len(orders), "orders on", port)
    return route("/orders", orders)


if __name__ == "__main__":
    main()
EOF

mkdir -p src
cat > src/router.py <<'EOF'
"""Tiny request router."""

ROUTES = {}


def register(path, handler):
    ROUTES[path] = handler


def route(path, payload):
    handler = ROUTES.get(path)
    if handler is None:
        return {"status": 404}
    # TODO: add request logging here
    return {"status": 200, "body": handler(payload)}
EOF

mkdir -p src
cat > src/store.py <<'EOF'
"""Order storage."""
import json

CACHE = {}


def load_orders(path="orders.json"):
    # TODO: replace the JSON file with a real database
    try:
        with open(path) as f:
            return json.load(f)
    except FileNotFoundError:
        return []


def save_orders(orders, path="orders.json"):
    # TODO: write atomically to avoid partial files
    with open(path, "w") as f:
        json.dump(orders, f)
EOF

mkdir -p src
cat > src/utils.py <<'EOF'
"""Helpers."""


def cents_to_str(cents):
    return "%d.%02d" % divmod(cents, 100)


def chunk(items, size):
    for i in range(0, len(items), size):
        yield items[i:i + size]


# TODO: remove once all callers use cents_to_str
def legacy_format(value):
    return "%.2f" % value
EOF

mkdir -p docs
cat > docs/architecture.md <<'EOF'
# Architecture

## Overview

The service is a small HTTP application written in Python. A single process
accepts requests, routes them, and reads or writes orders.

## Components

- **App** (`src/app.py`): starts the server and wires the other parts together.
- **Router** (`src/router.py`): maps request paths to handler functions and
  returns a 404 for unknown paths.
- **Store** (`src/store.py`): persists orders. Today it uses one JSON file on
  local disk, which is simple but not safe for several writers.
- **Utils** (`src/utils.py`): money formatting and list helpers.

## Data flow

1. A request arrives at the app.
2. The router finds the handler for the path.
3. The handler loads orders from the store and builds a response.
4. Writes go back to the store, which rewrites the file.

## Deployment

The service runs as one container behind a load balancer. Because the store is
a local file, only one instance can run at a time.

## Known limits

- No authentication on any route.
- No request logging or metrics.
- The JSON store will not scale past a few thousand orders.

## Planned work

Move storage to PostgreSQL, add logging and a metrics endpoint, then allow
several instances behind the load balancer.
EOF

