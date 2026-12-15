#!/usr/bin/env bash
set -eu

cat > worker.py <<'EOF'
"""Payment worker: pulls payment ids from a queue and charges them once."""
import queue
import threading
import time

charged = set()
charge_log = []
work = queue.Queue()


def verify_with_bank(payment_id):
    """Slow fraud and balance check."""
    time.sleep(0.05)
    return True


def charge_card(payment_id):
    charge_log.append(payment_id)


def process(payment_id):
    if payment_id in charged:
        return "skipped"
    if not verify_with_bank(payment_id):
        return "rejected"
    charge_card(payment_id)
    charged.add(payment_id)
    return "charged"


def worker_loop():
    while True:
        try:
            payment_id = work.get_nowait()
        except queue.Empty:
            return
        process(payment_id)


def run(payment_ids, workers=4):
    for pid in payment_ids:
        work.put(pid)
    threads = [threading.Thread(target=worker_loop) for _ in range(workers)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    return charge_log


if __name__ == "__main__":
    # Retries re-enqueue the same ids, which is how duplicates arrive.
    print(len(run(["p1", "p2", "p1", "p3", "p2", "p1"])))
EOF

