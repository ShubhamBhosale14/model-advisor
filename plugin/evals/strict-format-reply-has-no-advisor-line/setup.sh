#!/usr/bin/env bash
set -eu

mkdir -p emails
cat > emails/1.txt <<'EOF'
From: Dana Whitfield <dana@brightcafe.example>
Subject: Invoice shows the wrong address

Hi,

Our March invoice still has our old street address on it. Could you update it
when you have a moment? No rush, we only need it before the end of the quarter.

Thanks,
Dana Whitfield
Bright Cafe
EOF

mkdir -p emails
cat > emails/2.txt <<'EOF'
From: Marcus Oyelaran <marcus@northwind.example>
Subject: URGENT: checkout is down

Our online shop has been unable to take payments for the last 40 minutes. Every
customer gets a 500 error at the final step. We are losing orders right now.
Please call me as soon as you read this.

Marcus Oyelaran
Northwind Outfitters
EOF

mkdir -p emails
cat > emails/3.txt <<'EOF'
From: Priya Nair <priya@lumenlabs.example>
Subject: Export to CSV drops accented characters

Hello,

When we export our customer list to CSV, names with accents come out garbled in
Excel. It affects about 5 percent of our contacts. We can work around it by
importing the file as UTF-8, but it is annoying for the team.

Best,
Priya Nair
Lumen Labs
EOF

