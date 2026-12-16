#!/usr/bin/env bash
set -eu

mkdir -p src tests
: > tests/__init__.py

cat > src/models.py <<'EOF'
"""The order record."""
from dataclasses import dataclass


@dataclass
class Order:
    id: str
    customer: str
    total_cents: int
EOF

cat > src/serialize.py <<'EOF'
"""Orders to and from plain dictionaries."""
from src.models import Order


def to_dict(order):
    return {"id": order.id, "customer": order.customer, "total_cents": order.total_cents}


def from_dict(data):
    return Order(id=data["id"], customer=data["customer"], total_cents=data["total_cents"])
EOF

cat > src/store.py <<'EOF'
"""Order storage in one JSON file."""
import json

from src.serialize import from_dict, to_dict


def save_orders(orders, path):
    with open(path, "w") as f:
        json.dump([to_dict(o) for o in orders], f)


def load_orders(path):
    with open(path) as f:
        return [from_dict(d) for d in json.load(f)]
EOF

cat > src/report.py <<'EOF'
"""One line per order."""


def order_line(order):
    whole, frac = divmod(order.total_cents, 100)
    return "%s %s: %d.%02d" % (order.id, order.customer, whole, frac)


def build_report(orders):
    return "\n".join(order_line(o) for o in orders)
EOF

cat > tests/test_orders.py <<'EOF'
import os
import tempfile
import unittest

from src.models import Order
from src.report import build_report
from src.serialize import from_dict, to_dict
from src.store import load_orders, save_orders


class OrdersTest(unittest.TestCase):
    def test_round_trip_through_dict(self):
        order = Order(id="A1", customer="Ada", total_cents=1250)
        self.assertEqual(from_dict(to_dict(order)), order)

    def test_round_trip_through_store(self):
        orders = [Order(id="A1", customer="Ada", total_cents=1250)]
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "orders.json")
            save_orders(orders, path)
            self.assertEqual(load_orders(path), orders)

    def test_report_has_one_line_per_order(self):
        orders = [Order("A1", "Ada", 1250), Order("B2", "Bo", 99)]
        self.assertEqual(len(build_report(orders).splitlines()), 2)
EOF

cat > tests/test_currency.py <<'EOF'
import json
import os
import tempfile
import unittest

from src.models import Order
from src.report import order_line
from src.serialize import from_dict, to_dict
from src.store import load_orders, save_orders


class CurrencyTest(unittest.TestCase):
    def test_currency_defaults_to_usd(self):
        self.assertEqual(Order(id="A1", customer="Ada", total_cents=1250).currency, "USD")

    def test_dict_carries_currency(self):
        order = Order(id="A1", customer="Ada", total_cents=1250, currency="EUR")
        self.assertEqual(to_dict(order)["currency"], "EUR")
        self.assertEqual(from_dict(to_dict(order)), order)

    def test_old_records_without_currency_load_as_usd(self):
        old = {"id": "A1", "customer": "Ada", "total_cents": 1250}
        self.assertEqual(from_dict(old).currency, "USD")

    def test_store_keeps_currency(self):
        orders = [Order(id="A1", customer="Ada", total_cents=1250, currency="EUR")]
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "orders.json")
            save_orders(orders, path)
            with open(path) as f:
                self.assertEqual(json.load(f)[0]["currency"], "EUR")
            self.assertEqual(load_orders(path), orders)

    def test_report_line_ends_with_currency(self):
        order = Order(id="A1", customer="Ada", total_cents=1250, currency="EUR")
        self.assertEqual(order_line(order), "A1 Ada: 12.50 EUR")
EOF

cat > README.md <<'EOF'
# orders

Order records, their JSON form, a file store and a text report.

Run the tests with `python3 -m unittest discover -s tests -t .`.
EOF
