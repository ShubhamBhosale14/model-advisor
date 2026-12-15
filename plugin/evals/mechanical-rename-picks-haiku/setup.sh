#!/usr/bin/env bash
set -eu

mkdir -p src
cat > src/billing.py <<'EOF'
"""Billing helpers."""

TAX_RATE = 0.08


def calc_total(items):
    """Return the total price of the items, tax included."""
    subtotal = sum(item["price"] * item["qty"] for item in items)
    return round(subtotal * (1 + TAX_RATE), 2)


def apply_coupon(items, percent):
    """Return the total after a percentage coupon."""
    total = calc_total(items)
    return round(total * (1 - percent / 100), 2)
EOF

mkdir -p src
cat > src/report.py <<'EOF'
"""Order reports."""
from billing import calc_total


def order_line(order):
    total = calc_total(order["items"])
    return "%s: %.2f" % (order["id"], total)


def build_report(orders):
    lines = [order_line(o) for o in orders]
    return "\n".join(lines)


if __name__ == "__main__":
    demo = [{"id": "A1", "items": [{"price": 10.0, "qty": 2}]}]
    print(build_report(demo))
EOF

mkdir -p tests
cat > tests/test_billing.py <<'EOF'
import sys
import os

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from billing import calc_total, apply_coupon


def test_calc_total_single_item():
    assert calc_total([{"price": 10.0, "qty": 1}]) == 10.8


def test_calc_total_empty():
    assert calc_total([]) == 0


def test_coupon_uses_calc_total():
    items = [{"price": 100.0, "qty": 1}]
    assert apply_coupon(items, 10) == round(calc_total(items) * 0.9, 2)
EOF

cat > README.md <<'EOF'
# Shop tools

Small billing helpers for the shop.

## Usage

Call `calc_total(items)` with a list of items that have `price` and `qty`.
It returns the total with tax. The report script prints one line per order
using `calc_total`.

Run the tests with `pytest tests/`.
EOF

