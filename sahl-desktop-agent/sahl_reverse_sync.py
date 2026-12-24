"""
Reverse Sync Engine: Sahl Real Desktop (v17.03) -> Joe Store Server.

Supports 3 clean, sanctioned modes:
  1. ui_export (default, zero DB credentials needed):
       Copies Sahl TDBGridEh tables via standard Ctrl+A -> Ctrl+C (preserving & restoring
       the user's clipboard!) and parses Arabic column headers cleanly.
  2. authorized_mysql_readonly (opt-in ONLY when user provides authorized credentials):
       Strictly read-only SELECT queries via PyMySQL with zero schema changes or triggers.
  3. hybrid:
       Uses authorized read-only MySQL when configured & reachable; otherwise falls back to ui_export.

Includes:
  - SQLite snapshot diffing (only sends genuine changes)
  - Echo suppression (prevents ping-pong loops when the agent itself created an invoice in Sahl!)
  - Persistent idempotent reverse_outbox (survives internet outages)
"""

from __future__ import annotations

import hashlib
import json
import logging
import sqlite3
import threading
import time
import uuid
from typing import Any, Callable, Optional

from win32_sahl import SahlController, SahlError, parse_num

logger = logging.getLogger("sahl_agent.reverse")


def init_reverse_tables(conn: sqlite3.Connection) -> None:
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS entity_snapshots (
            entity_type TEXT NOT NULL,
            entity_key TEXT NOT NULL,
            payload_hash TEXT NOT NULL,
            payload_json TEXT NOT NULL,
            updated_at REAL NOT NULL,
            PRIMARY KEY (entity_type, entity_key)
        )
        """
    )
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS reverse_outbox (
            event_id TEXT PRIMARY KEY,
            entity_type TEXT NOT NULL,
            entity_key TEXT NOT NULL,
            event_kind TEXT NOT NULL,
            origin TEXT NOT NULL DEFAULT 'sahl_desktop',
            payload_json TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'pending',
            attempts INTEGER NOT NULL DEFAULT 0,
            last_error TEXT DEFAULT '',
            created_at REAL NOT NULL,
            sent_at REAL
        )
        """
    )
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS echo_suppression (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            entity_type TEXT NOT NULL,
            entity_key TEXT NOT NULL,
            expected_value TEXT NOT NULL,
            expires_at REAL NOT NULL
        )
        """
    )
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS sync_meta (
            meta_key TEXT PRIMARY KEY,
            meta_value TEXT NOT NULL,
            updated_at REAL NOT NULL
        )
        """
    )
    conn.commit()


def _hash_payload(obj: dict[str, Any]) -> str:
    canonical = json.dumps(obj, sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()[:24]


def _norm_ar(text: str) -> str:
    s = str(text or "").strip().lower()
    for ch in ("\u064b", "\u064c", "\u064d", "\u064e", "\u064f", "\u0650", "\u0651", "\u0652", "\u0670", "\u0640"):
        s = s.replace(ch, "")
    return (
        s.replace("أ", "ا")
        .replace("إ", "ا")
        .replace("آ", "ا")
        .replace("ٱ", "ا")
        .replace("ى", "ي")
        .replace("ة", "ه")
        .replace("ؤ", "و")
        .replace("ئ", "ي")
    )


def _is_internal_account(account_name: str, cfg: dict[str, Any]) -> bool:
    norm = _norm_ar(account_name)
    if not norm:
        return False
    raw_list = list(cfg.get("internal_transfer_accounts") or []) + [
        "حساب الشيخ",
        "صاحب المحل",
        "تحويل بين الفروع",
        "تحويل فرع الجملة",
        "تحويل الفرع الأساسي",
    ]
    return any((ne := _norm_ar(entry)) and (norm == ne or ne in norm or norm in ne) for entry in raw_list)


def _pick(row: dict[str, str], keys: list[str]) -> str:
    for k in keys:
        if k in row and row[k] != "":
            return row[k].strip()
    for rk, rv in row.items():
        for k in keys:
            if k in rk and rv != "":
                return rv.strip()
    return ""


class ReverseSyncEngine:
    def __init__(
        self,
        conn: sqlite3.Connection,
        db_lock: threading.Lock,
        controller: SahlController,
        push_events_fn: Callable[[list[dict[str, Any]]], dict[str, Any]],
    ):
        self.conn = conn
        self.db_lock = db_lock
        self.controller = controller
        self.push_events_fn = push_events_fn
        with self.db_lock:
            init_reverse_tables(self.conn)

    # ---------- Echo Suppression (prevents ping-pong loops) ----------

    def _find_item_snapshot_row(self, candidates: list[str]) -> Optional[tuple[str, str]]:
        """Caller must hold self.db_lock. Finds matching item_stock snapshot row by key, barcode, code, or itemNumber."""
        clean = [str(c).strip() for c in candidates if str(c or "").strip()]
        if not clean:
            return None
        cand_set = set(clean)
        placeholders = ",".join("?" for _ in clean)
        row = self.conn.execute(
            f"SELECT entity_key, payload_json FROM entity_snapshots WHERE entity_type = 'item_stock' AND entity_key IN ({placeholders}) LIMIT 1",
            tuple(clean),
        ).fetchone()
        if row:
            return row[0], row[1]
        for ek, pj in self.conn.execute(
            "SELECT entity_key, payload_json FROM entity_snapshots WHERE entity_type = 'item_stock'"
        ).fetchall():
            try:
                data = json.loads(pj)
            except Exception:
                continue
            row_keys = {
                str(data.get("barcode") or "").strip(),
                str(data.get("code") or "").strip(),
                str(data.get("itemNumber") or "").strip(),
            }
            if cand_set & row_keys:
                return ek, pj
        return None

    def record_agent_invoice_echo(
        self,
        invoice_number: str,
        items: list[dict[str, Any]],
        ttl_seconds: float = 300.0,
        direction: int = -1,
    ) -> dict[str, Any]:
        """
        Immediately adjusts local entity_snapshots for the agent's own Sahl action so we NEVER
        lose an opposing in-store movement (e.g. online sale -1 then in-store return +1 before
        laptop shutdown) AND NEVER depend on the echo TTL for accurate stock or event origin!

        Falls back to directional echo_suppression ONLY for items missing from entity_snapshots
        (e.g. before the very first reverse-sync scan) and for newly created invoice rows.
        """
        now = time.time()
        expires = now + max(30.0, float(ttl_seconds))
        sign = "+" if direction >= 0 else "-"
        inv_no = str(invoice_number or "").strip()
        updated_snapshots = 0
        deleted_invoice_snapshot = False
        fallback_echo_items = 0

        with self.db_lock:
            if inv_no:
                if direction > 0:
                    cur = self.conn.execute(
                        "DELETE FROM entity_snapshots WHERE entity_type = 'sales_invoice' AND entity_key = ?",
                        (inv_no,),
                    )
                    deleted_invoice_snapshot = (cur.rowcount or 0) > 0
                    if not deleted_invoice_snapshot:
                        self.conn.execute(
                            "INSERT INTO echo_suppression(entity_type, entity_key, expected_value, expires_at) VALUES (?, ?, ?, ?)",
                            ("sales_invoice", inv_no, "agent_deleted", expires),
                        )
                else:
                    self.conn.execute(
                        "INSERT INTO echo_suppression(entity_type, entity_key, expected_value, expires_at) VALUES (?, ?, ?, ?)",
                        ("sales_invoice", inv_no, "agent_created", expires),
                    )

            for it in items:
                qty = max(0.0, float(it.get("quantity") or 0))
                if qty <= 0:
                    continue
                raw_cands = [it.get("barcode")] + list(it.get("barcodes") or []) + [it.get("code"), it.get("productId")]
                candidates: list[str] = []
                for c in raw_cands:
                    s = str(c or "").strip()
                    if s and s not in candidates:
                        candidates.append(s)
                if not candidates:
                    continue

                snap = self._find_item_snapshot_row(candidates)
                if snap is not None:
                    matched_key, raw_json = snap
                    try:
                        data = json.loads(raw_json)
                        if data.get("stockQuantity") is not None:
                            old_qty = float(data["stockQuantity"])
                            signed_delta = qty if direction > 0 else -qty
                            next_qty = max(0.0, old_qty + signed_delta)
                            next_val = int(round(next_qty)) if abs(next_qty - round(next_qty)) < 1e-6 else next_qty
                            data["stockQuantity"] = next_val
                            new_hash = _hash_payload(data)
                            self.conn.execute(
                                """
                                UPDATE entity_snapshots
                                SET payload_hash = ?, payload_json = ?, updated_at = ?
                                WHERE entity_type = 'item_stock' AND entity_key = ?
                                """,
                                (new_hash, json.dumps(data, ensure_ascii=False), now, matched_key),
                            )
                            updated_snapshots += 1
                            logger.info(
                                "Adjusted item snapshot for '%s': %s -> %s (agent delta %+g)",
                                matched_key, old_qty, next_val, signed_delta,
                            )
                            continue
                    except Exception as exc:
                        logger.warning("Snapshot adjust failed for '%s', falling back to echo token: %s", matched_key, exc)

                fallback_echo_items += 1
                for k in (it.get("barcode"), it.get("code"), it.get("productId")):
                    ks = str(k or "").strip()
                    if ks:
                        self.conn.execute(
                            "INSERT INTO echo_suppression(entity_type, entity_key, expected_value, expires_at) VALUES (?, ?, ?, ?)",
                            ("item_stock", ks, f"delta:{sign}{qty}", expires),
                        )

            self.conn.commit()
        return {
            "updated_snapshots": updated_snapshots,
            "deleted_invoice_snapshot": deleted_invoice_snapshot,
            "fallback_echo_items": fallback_echo_items,
        }

    def set_item_snapshot_absolute(self, items: list[dict[str, Any]]) -> int:
        """Sets local entity_snapshots stockQuantity directly after a Sahl physical stocktake ('جرد مخزن')."""
        now = time.time()
        updated = 0
        with self.db_lock:
            for it in items:
                raw_qty = it.get("quantity")
                if raw_qty is None:
                    continue
                qty = max(0.0, float(raw_qty))
                next_val = int(round(qty)) if abs(qty - round(qty)) < 1e-6 else qty
                raw_cands = [it.get("barcode")] + list(it.get("barcodes") or []) + [it.get("code"), it.get("productId")]
                candidates = [str(c).strip() for c in raw_cands if str(c or "").strip()]
                snap = self._find_item_snapshot_row(candidates)
                if snap is None:
                    continue
                matched_key, raw_json = snap
                try:
                    data = json.loads(raw_json)
                    data["stockQuantity"] = next_val
                    self.conn.execute(
                        "UPDATE entity_snapshots SET payload_hash = ?, payload_json = ?, updated_at = ? WHERE entity_type = 'item_stock' AND entity_key = ?",
                        (_hash_payload(data), json.dumps(data, ensure_ascii=False), now, matched_key),
                    )
                    updated += 1
                    logger.info("Stocktake set local snapshot '%s' -> %s", matched_key, next_val)
                except Exception as exc:
                    logger.warning("Stocktake snapshot set failed for '%s': %s", matched_key, exc)
            self.conn.commit()
        return updated

    def _is_suppressed(
        self,
        entity_type: str,
        entity_key: str,
        actual_delta: Optional[float] = None,
    ) -> bool:
        now = time.time()
        with self.db_lock:
            self.conn.execute("DELETE FROM echo_suppression WHERE expires_at < ?", (now,))
            rows = self.conn.execute(
                "SELECT id, expected_value FROM echo_suppression WHERE entity_type = ? AND entity_key = ? AND expires_at >= ? ORDER BY id ASC",
                (entity_type, entity_key, now),
            ).fetchall()
            matched_id: Optional[int] = None
            for row_id, exp_val in rows:
                exp = str(exp_val or "")
                if entity_type == "item_stock" and actual_delta is not None and exp.startswith("delta:"):
                    try:
                        exp_num = float(exp.split(":", 1)[1])
                        same_direction = (exp_num < 0 and actual_delta < 0) or (exp_num > 0 and actual_delta > 0)
                        if same_direction and abs(actual_delta) <= abs(exp_num) + 1e-6:
                            matched_id = row_id
                            break
                        continue
                    except ValueError:
                        pass
                matched_id = row_id
                break
            if matched_id is not None:
                # Consume the matched suppression token so a second real store event is NEVER hidden
                self.conn.execute("DELETE FROM echo_suppression WHERE id = ?", (matched_id,))
                self.conn.commit()
                return True
            self.conn.commit()
            return False

    # ---------- Snapshot Diff + Outbox ----------

    def _record_diff(
        self,
        entity_type: str,
        entity_key: str,
        payload: dict[str, Any],
        echo_suppression_enabled: bool = True,
        emit_initial: bool = False,
    ) -> Optional[str]:
        if not entity_key:
            return None
        phash = _hash_payload(payload)
        now = time.time()
        with self.db_lock:
            prev = self.conn.execute(
                "SELECT payload_hash, payload_json FROM entity_snapshots WHERE entity_type = ? AND entity_key = ?",
                (entity_type, entity_key),
            ).fetchone()
            if prev and prev[0] == phash:
                return None

            is_first = prev is None
            event_kind = "created" if is_first else "updated"
            self.conn.execute(
                """
                INSERT INTO entity_snapshots(entity_type, entity_key, payload_hash, payload_json, updated_at)
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(entity_type, entity_key) DO UPDATE SET
                    payload_hash = excluded.payload_hash,
                    payload_json = excluded.payload_json,
                    updated_at = excluded.updated_at
                """,
                (entity_type, entity_key, phash, json.dumps(payload, ensure_ascii=False), now),
            )
            self.conn.commit()

        if is_first and not emit_initial:
            return None

        actual_delta: Optional[float] = None
        old_data: Optional[dict[str, Any]] = None
        if prev:
            try:
                old_data = json.loads(prev[1])
                if entity_type == "item_stock" and payload.get("stockQuantity") is not None and old_data.get("stockQuantity") is not None:
                    actual_delta = float(payload["stockQuantity"]) - float(old_data["stockQuantity"])
            except Exception:
                old_data = None

        origin = "sahl_desktop"
        if echo_suppression_enabled and self._is_suppressed(entity_type, entity_key, actual_delta=actual_delta):
            origin = "agent"

        if old_data is not None:
            payload = {**payload, "_previous": old_data}

        event_id = f"rev-{entity_type}-{uuid.uuid4().hex[:14]}"
        with self.db_lock:
            self.conn.execute(
                """
                INSERT INTO reverse_outbox(event_id, entity_type, entity_key, event_kind, origin, payload_json, status, created_at)
                VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)
                """,
                (event_id, entity_type, entity_key, event_kind, origin, json.dumps(payload, ensure_ascii=False), now),
            )
            self.conn.commit()
        return event_id

    # ---------- UI Automation Grid Readers ----------

    def sync_items_via_ui(self, cfg: dict[str, Any]) -> dict[str, Any]:
        watch_stock = bool(cfg.get("watch_items_stock", True))
        watch_price = bool(cfg.get("watch_items_price", False))
        watch_cost = bool(cfg.get("watch_items_cost", True))
        echo_on = bool(cfg.get("echo_suppression_enabled", True))
        if not watch_stock and not watch_price and not watch_cost:
            return {"rows": 0, "queued": 0, "skipped": "disabled"}

        rows = self.controller.read_items_grid()
        with self.db_lock:
            meta_row = self.conn.execute(
                "SELECT meta_value FROM sync_meta WHERE meta_key = 'items_baseline_done'"
            ).fetchone()
            snap_count = self.conn.execute(
                "SELECT COUNT(*) FROM entity_snapshots WHERE entity_type IN ('item_stock', 'item_price')"
            ).fetchone()[0]
        # After the very first baseline scan completes, ANY brand-new item bought/added in Sahl
        # (especially in wholesale) is emitted immediately as 'created' instead of silently swallowed!
        emit_new_items = (meta_row is not None and meta_row[0] == "1") or int(snap_count or 0) > 0

        queued = 0
        for r in rows:
            barcode = _pick(r, ["باركود", "الباركود"])
            code = _pick(r, ["كود الصنف", "الكود"])
            item_no = _pick(r, ["رقم الصنف"])
            name = _pick(r, ["اسم الصنف"])
            if not name and not barcode and not code:
                continue
            key = barcode or code or item_no
            qty = parse_num(_pick(r, ["إجمالى الكمية", "اجمالى الكمية", "الكمية", "المتاح"]))
            price = parse_num(_pick(r, ["سعر البيع", "السعر"]))
            avg_cost = parse_num(_pick(r, ["متوسط سعر الشراء"]))
            last_cost = parse_num(_pick(r, ["آخر سعر شراء", "اخر سعر شراء"]))

            payload: dict[str, Any] = {
                "barcode": barcode,
                "code": code,
                "itemNumber": item_no,
                "name": name,
            }
            if watch_stock:
                payload["stockQuantity"] = int(round(qty)) if abs(qty - round(qty)) < 1e-6 else qty
            if watch_price:
                payload["price"] = price
            if watch_cost or watch_price:
                payload["avgCost"] = avg_cost
                payload["lastPurchaseCost"] = last_cost

            if self._record_diff(
                "item_stock" if watch_stock else "item_price",
                key,
                payload,
                echo_suppression_enabled=echo_on,
                emit_initial=emit_new_items,
            ):
                queued += 1

        if rows and not emit_new_items:
            with self.db_lock:
                self.conn.execute(
                    "INSERT INTO sync_meta(meta_key, meta_value, updated_at) VALUES ('items_baseline_done', '1', ?) "
                    "ON CONFLICT(meta_key) DO UPDATE SET meta_value='1', updated_at=excluded.updated_at",
                    (time.time(),),
                )
                self.conn.commit()
        return {"rows": len(rows), "queued": queued, "emitNewItems": emit_new_items, "mode": "ui_export"}

    def sync_invoices_via_ui(self, cfg: dict[str, Any]) -> dict[str, Any]:
        echo_on = bool(cfg.get("echo_suppression_enabled", True))
        rows = self.controller.read_invoices_grid()
        queued = 0
        seen_inv_nos: set[str] = set()
        seen_dates: set[str] = set()
        data_row_idx = -1
        for r in rows:
            inv_no = _pick(r, ["رقم الفاتورة", "رقم"])
            if not inv_no or not any(ch.isdigit() for ch in inv_no):
                continue
            data_row_idx += 1
            date_val = _pick(r, ["التاريخ"])
            account_name = _pick(r, ["الحساب"])
            seen_inv_nos.add(inv_no)
            if date_val:
                seen_dates.add(date_val)
            payload: dict[str, Any] = {
                "invoiceNumber": inv_no,
                "date": date_val,
                "time": _pick(r, ["الوقت"]),
                "accountName": account_name,
                "paymentType": _pick(r, ["طريقة السداد"]),
                "qty": parse_num(_pick(r, ["كمية", "الكمية"])),
                "discount": parse_num(_pick(r, ["خصم"])),
                "total": parse_num(_pick(r, ["النهائى", "الإجمالى"])),
                "paidCash": parse_num(_pick(r, ["مسدد نقدا", "المسدد"])),
            }
            # Read line-item details ONLY for internal transfer invoices (e.g. 'حساب الشيخ')
            # that are new or whose header changed, so regular sales sync stays fast!
            if _is_internal_account(account_name, cfg):
                header_hash = _hash_payload(payload)
                with self.db_lock:
                    prev_inv = self.conn.execute(
                        "SELECT payload_json FROM entity_snapshots WHERE entity_type = 'sales_invoice' AND entity_key = ?",
                        (inv_no,),
                    ).fetchone()
                prev_header_hash = ""
                prev_lines: list[dict[str, Any]] = []
                if prev_inv:
                    try:
                        prev_obj = json.loads(prev_inv[0])
                        prev_lines = list(prev_obj.get("lines") or [])
                        prev_hdr = {k: v for k, v in prev_obj.items() if k != "lines"}
                        prev_header_hash = _hash_payload(prev_hdr)
                    except Exception:
                        prev_header_hash = ""
                if prev_header_hash != header_hash or not prev_lines:
                    try:
                        raw_lines = self.controller.read_invoice_detail_lines(inv_no, row_idx=data_row_idx)
                        parsed_lines = []
                        for lr in raw_lines:
                            l_bc = _pick(lr, ["باركود", "الباركود"])
                            l_code = _pick(lr, ["كود الصنف", "الكود"])
                            l_item_no = _pick(lr, ["رقم الصنف"])
                            l_name = _pick(lr, ["اسم الصنف", "الصنف"])
                            l_qty = parse_num(_pick(lr, ["الكمية", "كمية"]))
                            if not (l_bc or l_code or l_item_no or l_name) or l_qty <= 0:
                                continue
                            parsed_lines.append({
                                "barcode": l_bc,
                                "code": l_code,
                                "itemNumber": l_item_no,
                                "name": l_name,
                                "qty": l_qty,
                                "unitPrice": parse_num(_pick(lr, ["السعر", "سعر البيع", "سعر الوحدة"])),
                                "lineTotal": parse_num(_pick(lr, ["الإجمالى", "الصافى", "النهائى", "الاجمالى"])),
                            })
                        if parsed_lines:
                            payload["lines"] = parsed_lines
                            logger.info("Read %d detail line(s) for internal transfer invoice #%s (%s).", len(parsed_lines), inv_no, account_name)
                    except Exception as det_exc:
                        logger.warning("Could not read detail lines for transfer invoice #%s: %s", inv_no, det_exc)
                elif prev_lines:
                    payload["lines"] = prev_lines
            if self._record_diff("sales_invoice", inv_no, payload, echo_suppression_enabled=echo_on, emit_initial=True):
                queued += 1

        # Detect deleted / cancelled invoices for the same visible date(s) (e.g., cashier cancelled invoice in Sahl!)
        deleted_count = 0
        if seen_dates:
            now = time.time()
            with self.db_lock:
                snap_rows = self.conn.execute(
                    "SELECT entity_key, payload_json FROM entity_snapshots WHERE entity_type = 'sales_invoice'"
                ).fetchall()
            for s_inv_no, s_json in snap_rows:
                if s_inv_no in seen_inv_nos:
                    continue
                try:
                    prev_obj = json.loads(s_json)
                except Exception:
                    continue
                if prev_obj.get("date") not in seen_dates:
                    continue
                origin = "sahl_desktop"
                if echo_on and self._is_suppressed("sales_invoice", s_inv_no):
                    origin = "agent"
                ev_id = f"rev-sales_invoice-del-{uuid.uuid4().hex[:12]}"
                del_payload = {
                    **prev_obj,
                    "deleted": True,
                    "note": "تم حذف/إلغاء فاتورة البيع من سهل",
                }
                with self.db_lock:
                    self.conn.execute(
                        "DELETE FROM entity_snapshots WHERE entity_type = 'sales_invoice' AND entity_key = ?",
                        (s_inv_no,),
                    )
                    self.conn.execute(
                        """
                        INSERT INTO reverse_outbox(event_id, entity_type, entity_key, event_kind, origin, payload_json, status, created_at)
                        VALUES (?, 'sales_invoice', ?, 'deleted', ?, ?, 'pending', ?)
                        """,
                        (ev_id, s_inv_no, origin, json.dumps(del_payload, ensure_ascii=False), now),
                    )
                    self.conn.commit()
                deleted_count += 1
                queued += 1

        return {"rows": len(rows), "queued": queued, "deleted": deleted_count, "mode": "ui_export"}

    def sync_accounts_via_ui(self, cfg: dict[str, Any]) -> dict[str, Any]:
        rows = self.controller.read_accounts_grid()
        queued = 0
        for r in rows:
            acc_no = _pick(r, ["رقم الحساب"])
            name = _pick(r, ["اسم الحساب"])
            if not name:
                continue
            payload = {
                "accountNumber": acc_no,
                "name": name,
                "code": _pick(r, ["كود الحساب"]),
                "phone": _pick(r, ["موبايل"]),
                "accountType": _pick(r, ["طبيعة الحساب"]),
                "debitBalance": parse_num(_pick(r, ["عليه - مدين", "عليه"])),
                "creditBalance": parse_num(_pick(r, ["له - دائن", "له"])),
            }
            if self._record_diff("account_balance", acc_no or name, payload, echo_suppression_enabled=False):
                queued += 1
        return {"rows": len(rows), "queued": queued, "mode": "ui_export"}

    def sync_treasury_via_ui(self, cfg: dict[str, Any]) -> dict[str, Any]:
        rows = self.controller.read_treasury_grid()
        queued = 0
        for r in rows:
            move_no = _pick(r, ["رقم الحركة", "المرجع"])
            move_type = _pick(r, ["الحركة"])
            if not move_no or "رصيد سابق" in move_type:
                continue
            payload = {
                "moveNumber": move_no,
                "moveType": move_type,
                "date": _pick(r, ["التاريخ"]),
                "time": _pick(r, ["الوقت"]),
                "accountName": _pick(r, ["الحساب"]),
                "amountIn": parse_num(_pick(r, ["وارد"])),
                "amountOut": parse_num(_pick(r, ["منصرف"])),
                "balanceAfter": parse_num(_pick(r, ["الرصيد"])),
            }
            if self._record_diff("treasury_move", move_no, payload, echo_suppression_enabled=False, emit_initial=True):
                queued += 1
        return {"rows": len(rows), "queued": queued, "mode": "ui_export"}

    # ---------- Opt-in Authorized Read-Only MySQL Mode ----------

    def sync_via_authorized_mysql(self, mysql_cfg: dict[str, Any], rev_cfg: dict[str, Any]) -> dict[str, Any]:
        """Strictly READ-ONLY SELECT queries using user-supplied authorized DB credentials."""
        if not mysql_cfg.get("host") or not mysql_cfg.get("user") or not mysql_cfg.get("database"):
            raise SahlError("بيانات اتصال MySQL المصرح به غير مكتملة (host / user / database).")
        query = str(mysql_cfg.get("items_select_sql") or "").strip()
        if not query or not query.lower().startswith("select"):
            raise SahlError("يُسمح فقط باستعلام SELECT للقراءة فقط.")
        if any(bad in query.lower() for bad in (";", "insert ", "update ", "delete ", "drop ", "alter ", "create ")):
            raise SahlError("تم رفض الاستعلام لأنه يحتوي على أمر غير مخصص للقراءة فقط.")

        import pymysql

        conn = pymysql.connect(
            host=mysql_cfg["host"],
            port=int(mysql_cfg.get("port") or 3306),
            user=mysql_cfg["user"],
            password=mysql_cfg.get("password") or "",
            database=mysql_cfg["database"],
            charset="utf8mb4",
            read_timeout=10,
            cursorclass=pymysql.cursors.DictCursor,
        )
        try:
            with conn.cursor() as cur:
                cur.execute(query)
                rows = cur.fetchall()
        finally:
            conn.close()

        queued = 0
        echo_on = bool(rev_cfg.get("echo_suppression_enabled", True))
        for r in rows:
            key = str(r.get("barcode") or r.get("code") or r.get("id") or "").strip()
            if not key:
                continue
            payload = {
                "barcode": str(r.get("barcode") or ""),
                "code": str(r.get("code") or ""),
                "name": str(r.get("name") or ""),
                "stockQuantity": float(r.get("qty") or 0),
                "price": float(r.get("price") or 0),
            }
            if self._record_diff("item_stock", key, payload, echo_suppression_enabled=echo_on):
                queued += 1
        return {"rows": len(rows), "queued": queued, "mode": "authorized_mysql_readonly"}

    # ---------- Flush Outbox to Server ----------

    def flush_outbox(self, batch_size: int = 80) -> dict[str, Any]:
        with self.db_lock:
            rows = self.conn.execute(
                """
                SELECT event_id, entity_type, entity_key, event_kind, origin, payload_json
                FROM reverse_outbox
                WHERE status IN ('pending', 'failed') AND attempts < 8
                ORDER BY created_at ASC
                LIMIT ?
                """,
                (batch_size,),
            ).fetchall()

        if not rows:
            return {"sent": 0, "failed": 0}

        events = [
            {
                "eventId": r[0],
                "entityType": r[1],
                "entityKey": r[2],
                "eventKind": r[3],
                "origin": r[4],
                "payload": json.loads(r[5]),
            }
            for r in rows
        ]
        ids = [r[0] for r in rows]

        try:
            res = self.push_events_fn(events)
            if res.get("ok", True):
                now = time.time()
                with self.db_lock:
                    for eid in ids:
                        self.conn.execute(
                            "UPDATE reverse_outbox SET status='sent', attempts=attempts+1, last_error='', sent_at=? WHERE event_id=?",
                            (now, eid),
                        )
                    self.conn.commit()
                return {"sent": len(ids), "failed": 0, "server": res}
            raise RuntimeError(res.get("error") or "Server rejected reverse events")
        except Exception as exc:
            err_txt = str(exc)[:300]
            with self.db_lock:
                for eid in ids:
                    self.conn.execute(
                        "UPDATE reverse_outbox SET status='failed', attempts=attempts+1, last_error=? WHERE event_id=?",
                        (err_txt, eid),
                    )
                self.conn.commit()
            return {"sent": 0, "failed": len(ids), "error": err_txt}

    def run_cycle(self, rev_cfg: dict[str, Any], mysql_cfg: Optional[dict[str, Any]] = None) -> dict[str, Any]:
        mode = str(rev_cfg.get("mode") or "ui_export")
        report: dict[str, Any] = {"mode": mode, "entities": {}, "flushed": {}}

        if mode in ("authorized_mysql_readonly", "hybrid") and mysql_cfg and mysql_cfg.get("host"):
            try:
                report["entities"]["mysql_items"] = self.sync_via_authorized_mysql(mysql_cfg, rev_cfg)
                report["flushed"] = self.flush_outbox()
                return report
            except Exception as exc:
                if mode == "authorized_mysql_readonly":
                    raise
                logger.warning("Authorized MySQL unavailable (%s); falling back to UI export.", exc)

        if rev_cfg.get("watch_items_stock", True) or rev_cfg.get("watch_items_price", False):
            report["entities"]["items"] = self.sync_items_via_ui(rev_cfg)
        if rev_cfg.get("watch_sales_invoices", True):
            report["entities"]["invoices"] = self.sync_invoices_via_ui(rev_cfg)
        if rev_cfg.get("watch_accounts_balance", False):
            report["entities"]["accounts"] = self.sync_accounts_via_ui(rev_cfg)
        if rev_cfg.get("watch_treasury_moves", False):
            report["entities"]["treasury"] = self.sync_treasury_via_ui(rev_cfg)

        report["flushed"] = self.flush_outbox()
        return report

    def stats(self) -> dict[str, Any]:
        with self.db_lock:
            snap_cnt = self.conn.execute("SELECT COUNT(*) FROM entity_snapshots").fetchone()[0]
            out_rows = self.conn.execute(
                "SELECT status, COUNT(*) FROM reverse_outbox GROUP BY status"
            ).fetchall()
        out_map = {r[0]: r[1] for r in out_rows}
        return {"snapshots": snap_cnt, "outbox": out_map}
