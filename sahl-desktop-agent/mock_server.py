"""
Local mock queue server implementing the exact same contract as the Next.js API routes:
  POST /api/agent/enqueue
  GET  /api/agent/orders
  POST /api/agent/ack
Useful for testing Sahl UI Automation safely before connecting to production Joe Store / Neon DB.
"""

from __future__ import annotations

import argparse
import json
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlparse

LOCK = threading.Lock()
ORDERS: dict[str, dict[str, Any]] = {}
EXPECTED_TOKEN = "local-dev-token"


class QueueHandler(BaseHTTPRequestHandler):
    def _send_json(self, code: int, body: dict[str, Any]) -> None:
        raw = json.dumps(body, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _authorized(self) -> bool:
        tok = self.headers.get("x-agent-token", "").strip()
        if not tok:
            auth = self.headers.get("authorization", "")
            if auth.lower().startswith("bearer "):
                tok = auth[7:].strip()
        return tok == EXPECTED_TOKEN

    def _read_json(self) -> dict[str, Any]:
        length = int(self.headers.get("Content-Length") or "0")
        raw = self.rfile.read(length).decode("utf-8") if length else "{}"
        return json.loads(raw)

    def do_GET(self) -> None:
        if not self._authorized():
            self._send_json(401, {"error": "Unauthorized"})
            return
        parsed = urlparse(self.path)
        if parsed.path != "/api/agent/orders":
            self._send_json(404, {"error": "Not found"})
            return
        qs = parse_qs(parsed.query)
        peek = qs.get("peek", ["0"])[0] == "1"
        limit = max(1, min(25, int(qs.get("limit", ["5"])[0])))

        with LOCK:
            if peek:
                self._send_json(200, {"ok": True, "orders": list(ORDERS.values())})
                return
            claimed = []
            for o in ORDERS.values():
                if o["status"] == "pending" and len(claimed) < limit:
                    o["status"] = "claimed"
                    o["attempts"] = o.get("attempts", 0) + 1
                    o["claimedAt"] = time.time()
                    claimed.append(dict(o))
        self._send_json(200, {"ok": True, "orders": claimed})

    def do_POST(self) -> None:
        if not self._authorized():
            self._send_json(401, {"error": "Unauthorized"})
            return
        parsed = urlparse(self.path)
        body = self._read_json()

        if parsed.path == "/api/agent/enqueue":
            order_id = str(body.get("orderId") or "").strip()
            if not order_id or not body.get("items"):
                self._send_json(400, {"error": "orderId and items are required"})
                return
            with LOCK:
                if order_id in ORDERS:
                    self._send_json(200, {"ok": True, "queued": False, "duplicate": True, "orderId": order_id})
                    return
                total = float(
                    body.get("totalAmount")
                    if body.get("totalAmount") is not None
                    else sum(float(i["quantity"]) * float(i["unitPrice"]) for i in body["items"])
                )
                paid = float(body["paidAmount"]) if body.get("paidAmount") is not None else total
                rem = float(body["remainingAmount"]) if body.get("remainingAmount") is not None else max(0.0, total - paid)
                ORDERS[order_id] = {
                    **body,
                    "orderId": order_id,
                    "orderNumber": body.get("orderNumber") or order_id,
                    "totalAmount": round(total, 2),
                    "paidAmount": round(paid, 2),
                    "remainingAmount": round(rem, 2),
                    "status": "pending",
                    "attempts": 0,
                }
            self._send_json(201, {"ok": True, "queued": True, "duplicate": False, "orderId": order_id})
            return

        if parsed.path == "/api/agent/ack":
            order_id = str(body.get("orderId") or "").strip()
            with LOCK:
                if order_id not in ORDERS:
                    self._send_json(404, {"error": "Order not found"})
                    return
                o = ORDERS[order_id]
                o["status"] = body.get("status", "synced")
                if body.get("sahlInvoiceNumber"):
                    o["sahlInvoiceNumber"] = body["sahlInvoiceNumber"]
                if body.get("sahlAccountName"):
                    o["sahlAccountName"] = body["sahlAccountName"]
                if body.get("error"):
                    o["lastError"] = body["error"]
            print(f"[ACK] {order_id} -> {json.dumps(body, ensure_ascii=False)}", flush=True)
            self._send_json(200, {"ok": True, "order": ORDERS[order_id]})
            return

        self._send_json(404, {"error": "Not found"})

    def log_message(self, fmt: str, *args: Any) -> None:
        print(f"[MOCK] {self.command} {self.path} - {args[1] if len(args) > 1 else ''}", flush=True)


def main() -> None:
    global EXPECTED_TOKEN
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8787)
    parser.add_argument("--token", default="local-dev-token")
    parser.add_argument("--seed", help="Optional JSON order file to pre-load")
    args = parser.parse_args()
    EXPECTED_TOKEN = args.token

    if args.seed:
        data = json.loads(Path(args.seed).read_text(encoding="utf-8"))
        orders = data if isinstance(data, list) else [data]
        for o in orders:
            ORDERS[o["orderId"]] = {**o, "status": "pending", "attempts": 0}
        print(f"[MOCK] Pre-loaded {len(orders)} order(s)", flush=True)

    server = ThreadingHTTPServer(("127.0.0.1", args.port), QueueHandler)
    print(f"[MOCK] Listening on http://127.0.0.1:{args.port}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
