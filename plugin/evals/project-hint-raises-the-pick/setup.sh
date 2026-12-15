#!/usr/bin/env bash
set -eu

cat > .model-advisor.json <<'EOF'
{"version": 1, "classificationHints": ["Anything under billing/ is high complexity."]}
EOF

mkdir -p billing
cat > billing/invoice.py <<'EOF'
"""Invoice sending."""


def render_invoice(customer, amount):
    return "Invoice for %s: %.2f" % (customer["name"], amount)


def deliver(to_address, body):
    print("sending to", to_address)
    print(body)


def send_invoice(customer, amount=0.0):
    """Email the invoice to the customer."""
    to_address = customer["email"]
    body = render_invoice(customer, amount)
    deliver(to_address, body)
    return True
EOF

