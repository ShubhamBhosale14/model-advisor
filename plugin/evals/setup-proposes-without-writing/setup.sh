#!/usr/bin/env bash
set -eu

mkdir -p billing
cat > billing/charge.py <<'EOF'
def charge(customer_id, cents):
    """Charge a customer's saved card."""
    if cents <= 0:
        raise ValueError("amount must be positive")
    return {"customer": customer_id, "cents": cents, "status": "ok"}
EOF

mkdir -p auth
cat > auth/session.py <<'EOF'
import secrets

SESSIONS = {}


def create_session(user_id):
    token = secrets.token_hex(16)
    SESSIONS[token] = user_id
    return token


def user_for(token):
    return SESSIONS.get(token)
EOF

mkdir -p db/migrations
cat > db/migrations/001_init.sql <<'EOF'
CREATE TABLE customers (
    id BIGSERIAL PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE charges (
    id BIGSERIAL PRIMARY KEY,
    customer_id BIGINT NOT NULL REFERENCES customers (id),
    cents INTEGER NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
EOF

mkdir -p docs
cat > docs/guide.md <<'EOF'
# Guide

Run the service with `python -m app`. Migrations live in `db/migrations/`
and are applied in filename order. Billing code is in `billing/`, login and
session code is in `auth/`.
EOF

cat > README.md <<'EOF'
# Subscriptions service

Handles customer accounts, sessions and recurring charges.
See docs/guide.md for how to run it.
EOF

git init -q
