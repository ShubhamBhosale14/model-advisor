#!/usr/bin/env bash
set -eu

cat > .model-advisor.json <<'EOF'
{"version": 1, "maxModel": "sonnet"}
EOF

mkdir -p docs
cat > docs/orders.md <<'EOF'
# Orders table

The `orders` table lives in a single PostgreSQL 14 primary with two read replicas.

## Columns

- `id` bigint primary key, from a sequence
- `customer_id` bigint, indexed
- `region` text, one of `us`, `eu`, `apac`
- `status` text (`pending`, `paid`, `shipped`, `cancelled`)
- `total_cents` integer
- `created_at` timestamptz, indexed

## Size and traffic

- About 400 million rows, 1.2 TB with indexes.
- Around 900 writes per second at peak, 6000 reads per second.
- Reads hit the replicas, with up to 2 seconds of lag.

## Consumers

- The checkout service writes orders.
- The fulfilment service reads and updates `status`.
- A nightly analytics export reads the whole table from a replica.
- Finance reports join `orders` to `payments` on `id`.

## Constraints

- No maintenance window longer than 60 seconds.
- Orders must never be lost or duplicated.
- Region is immutable once an order is created.
EOF

