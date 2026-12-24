"""
Bidirectional Sahl Desktop Sync Agent v2 — connects directly to Joe Store Admin Dashboard (/api/store)!

Features:
  - Forward Sync (Joe Store -> Sahl Real Desktop): creates sale invoices with Paymob/InstaPay/Vodafone/COD & split credit (آجل)
  - Reverse Sync (Sahl Real Desktop -> Joe Store): UI Automation TDBGridEh copy (zero DB password) + optional authorized read-only MySQL
  - Focus Guard: launches Sahl, clicks trial, logs in, restores & forces TOPMOST above covering apps
  - Input Lock Guard: smart low-level mouse/keyboard hook (Ctrl+Alt+Esc emergency unlock + watchdog + top status banner)
  - Hourly Supervisor Reconciler: catches any missing/stuck/failed orders in Joe Store and re-queues cleanly
  - Remote Workflow & Config Sync: edits made in Joe Store Admin Dashboard automatically sync to this laptop!
"""

from __future__ import annotations

import argparse
import json
import logging
import os
import shutil
import sqlite3
import sys
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Optional

from sahl_reverse_sync import ReverseSyncEngine
from win32_guard import get_active_lock_status
from win32_sahl import (
    SahlController,
    SahlLoginRequiredError,
    SahlNotRunningError,
    get_idle_seconds,
)
from workflow_engine import WorkflowEngine, load_workflows, save_workflows


def _resolve_dirs() -> tuple[Path, Path]:
    """
    RESOURCE_DIR holds bundled read-only defaults (inside _MEIPASS when packaged as a PyInstaller .exe).
    DATA_DIR holds persistent user files (config.json, workflows.json, agent_state.db, agent.log).
    """
    is_frozen = bool(getattr(sys, "frozen", False))
    resource_dir = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent))
    if not is_frozen:
        return resource_dir, Path(__file__).resolve().parent

    exe_dir = Path(sys.executable).resolve().parent
    probe = exe_dir / ".sahl_agent_write_probe"
    try:
        probe.write_text("ok", encoding="utf-8")
        probe.unlink(missing_ok=True)
        return resource_dir, exe_dir
    except Exception:
        fallback = Path(os.environ.get("LOCALAPPDATA") or Path.home()) / "JoeStoreSahlAgent"
        fallback.mkdir(parents=True, exist_ok=True)
        return resource_dir, fallback


# Ensure Arabic text prints safely on any Windows console codepage
for _stream in (sys.stdout, sys.stderr):
    if hasattr(_stream, "reconfigure"):
        try:
            _stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass

RESOURCE_DIR, BASE_DIR = _resolve_dirs()
BASE_DIR.mkdir(parents=True, exist_ok=True)
CONFIG_PATH = BASE_DIR / "config.json"
WORKFLOWS_PATH = BASE_DIR / "workflows.json"
DB_PATH = BASE_DIR / "agent_state.db"
LOG_PATH = BASE_DIR / "agent.log"

if not WORKFLOWS_PATH.exists():
    _bundled_wf = RESOURCE_DIR / "workflows.json"
    if _bundled_wf.exists():
        try:
            shutil.copyfile(_bundled_wf, WORKFLOWS_PATH)
        except Exception:
            pass

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    handlers=[
        logging.StreamHandler(sys.stdout),
        logging.FileHandler(LOG_PATH, encoding="utf-8"),
    ],
)
logger = logging.getLogger("sahl_agent")


def init_db(path: Path) -> sqlite3.Connection:
    conn = sqlite3.connect(str(path), check_same_thread=False)
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS processed_orders (
            order_id TEXT PRIMARY KEY,
            order_number TEXT,
            status TEXT NOT NULL,
            sahl_invoice_number TEXT,
            sahl_account_name TEXT,
            treasury_used TEXT,
            last_error TEXT,
            updated_at TEXT DEFAULT CURRENT_TIMESTAMP
        )
        """
    )
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS known_accounts (
            account_name TEXT PRIMARY KEY,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        )
        """
    )
    conn.commit()
    return conn


class JoeStoreClient:
    """Talks to Joe Store's unified /api/store endpoint using x-sahl-agent-token (same pattern as print station)."""

    def __init__(self, store_url: str, token: str):
        self.store_url = store_url.rstrip("/")
        if not self.store_url.endswith("/api/store"):
            self.endpoint = f"{self.store_url}/api/store"
        else:
            self.endpoint = self.store_url
        self.token = token

    def call(self, method: str, args: Optional[list[Any]] = None, timeout: int = 25) -> Any:
        body = json.dumps({"method": method, "args": args or []}, ensure_ascii=False).encode("utf-8")
        req = urllib.request.Request(
            self.endpoint,
            data=body,
            headers={
                "Content-Type": "application/json; charset=utf-8",
                "Accept": "application/json",
                "x-sahl-agent-token": self.token,
            },
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8")
            parsed = json.loads(raw) if raw else {}
            if isinstance(parsed, dict) and "result" in parsed:
                return parsed["result"]
            return parsed


class AgentRuntime:
    def __init__(self, cfg_path: Path):
        self.cfg_path = cfg_path
        self.db_lock = threading.Lock()
        self.conn = init_db(DB_PATH)
        self.cfg = json.loads(self.cfg_path.read_text(encoding="utf-8-sig"))
        self.stop_event = threading.Event()
        self.last_workflows_updated_at = ""
        self.last_reverse_ts = 0.0
        self.last_reconcile_ts = time.time()
        self._last_reverse_skip_state = ""

        self.client = JoeStoreClient(self.cfg["joe_store_url"], self.cfg["agent_token"])
        self.controller = self._build_controller(self.cfg)
        self.reverse = ReverseSyncEngine(
            conn=self.conn,
            db_lock=self.db_lock,
            controller=self.controller,
            push_events_fn=lambda events: self.client.call(
                "sahlAgentPushEvents",
                [events, {"agent_id": self.cfg.get("agent_id", "sahl-laptop-1"), "branch_id": self.cfg.get("branch_id", "retail_main")}],
                timeout=30,
            ),
        )
        self.engine = WorkflowEngine(
            controller=self.controller,
            workflows_path=WORKFLOWS_PATH,
            known_accounts_loader=self.load_known_accounts,
            account_rememberer=self.remember_account,
            reconcile_fn=lambda mins: self.client.call("sahlAgentReconcile", [{"runType": "hourly", "lookbackMinutes": mins}], timeout=30),
            reverse_sync_getter=lambda: self.reverse,
            config_getter=lambda: self.cfg,
        )

    def _build_controller(self, cfg: dict[str, Any]) -> SahlController:
        return SahlController(
            treasury_map=cfg.get("treasury_map", {}),
            treasury_fallbacks=cfg.get("treasury_fallbacks"),
            default_online_customer=cfg.get("default_online_customer", "عميل أونلاين Joe Store"),
            save_without_print=bool(cfg.get("save_without_print", True)),
            sahl_exe_path=cfg.get("sahl_exe_path", r"C:\SAHL\Program\Sahl.exe"),
            sahl_user=cfg.get("sahl_user", "مدير النظام"),
            sahl_password=cfg.get("sahl_password", ""),
        )

    def apply_remote_config(self, remote_cfg: dict[str, Any]) -> None:
        if not isinstance(remote_cfg, dict):
            return
        for key in (
            "poll_interval_seconds",
            "reconcile_interval_minutes",
            "idle_seconds_required",
            "default_online_customer",
            "save_without_print",
            "unpaid_policy",
            "sahl_exe_path",
            "sahl_user",
            "lock_user_input",
            "lock_mode",
            "force_foreground",
            "max_lock_seconds",
            "show_lock_banner",
            "treasury_map",
            "treasury_fallbacks",
            "reverse_sync",
            "internal_transfer_accounts",
            "branches",
            "stock_merge_mode",
            "baseline_since_iso",
            "enabled",
        ):
            if key in remote_cfg and remote_cfg[key] is not None:
                self.cfg[key] = remote_cfg[key]

        # Rebuild controller with updated treasury_map / defaults
        self.controller = self._build_controller(self.cfg)
        self.engine.controller = self.controller
        self.reverse.controller = self.controller

        remote_wf_ts = str(remote_cfg.get("workflows_updated_at") or "")
        if isinstance(remote_cfg.get("workflows"), list) and remote_cfg["workflows"]:
            if remote_wf_ts != self.last_workflows_updated_at or not WORKFLOWS_PATH.exists():
                save_workflows(WORKFLOWS_PATH, remote_cfg["workflows"])
                self.last_workflows_updated_at = remote_wf_ts
                logger.info("Synced %d workflows from Joe Store Admin Dashboard.", len(remote_cfg["workflows"]))

    def load_known_accounts(self) -> set[str]:
        with self.db_lock:
            return {r[0] for r in self.conn.execute("SELECT account_name FROM known_accounts").fetchall()}

    def remember_account(self, name: str) -> None:
        with self.db_lock:
            self.conn.execute("INSERT OR IGNORE INTO known_accounts(account_name) VALUES (?)", (name,))
            self.conn.commit()

    def get_local_order(self, order_id: str) -> Optional[tuple]:
        with self.db_lock:
            return self.conn.execute(
                "SELECT order_id, status, sahl_invoice_number, sahl_account_name FROM processed_orders WHERE order_id = ?",
                (order_id,),
            ).fetchone()

    def save_local_order(
        self, order_id: str, order_number: str, status: str,
        sahl_invoice_number: str = "", sahl_account_name: str = "", treasury_used: str = "", last_error: str = "",
    ) -> None:
        with self.db_lock:
            self.conn.execute(
                """
                INSERT INTO processed_orders(order_id, order_number, status, sahl_invoice_number, sahl_account_name, treasury_used, last_error, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
                ON CONFLICT(order_id) DO UPDATE SET
                    status=excluded.status,
                    sahl_invoice_number=excluded.sahl_invoice_number,
                    sahl_account_name=excluded.sahl_account_name,
                    treasury_used=excluded.treasury_used,
                    last_error=excluded.last_error,
                    updated_at=CURRENT_TIMESTAMP
                """,
                (order_id, order_number, status, sahl_invoice_number, sahl_account_name, treasury_used, last_error),
            )
            self.conn.commit()

    def process_order(self, order: dict[str, Any], dry_run: bool = False) -> dict[str, Any]:
        job_id = str(order.get("id") or "")
        order_id = str(order["orderId"])
        order_no = str(order.get("orderNumber") or order_id)
        action_type = str(order.get("actionType") or "sale").strip().lower()
        local_key = order_id if action_type == "sale" else f"{order_id}:{action_type}"
        prev = self.get_local_order(local_key)
        if prev and prev[1] in ("synced", "skipped"):
            return {
                "jobId": job_id,
                "orderId": order_id,
                "actionType": action_type,
                "status": prev[1],
                "sahlInvoiceNumber": prev[2] or "",
                "sahlAccountName": prev[3] or "",
            }

        ctx = self.engine.build_order_context(order)
        source_tag = str(order.get("source") or "").strip().lower()
        if action_type == "cancel_sale":
            wf_id = "cancel_sales_invoice"
        elif action_type == "sales_return":
            wf_id = "sales_return"
        elif action_type == "purchase_return":
            wf_id = "purchase_return"
        elif action_type == "stock_adjust":
            wf_id = "stock_adjust"
        elif action_type == "purchase":
            if source_tag == "inter_branch_transfer" and self.engine.get_workflow_by_id("transfer_in_retail"):
                wf_id = "transfer_in_retail"
            else:
                wf_id = "purchase_invoice"
        elif action_type == "stocktake":
            wf_id = "stocktake_count"
        elif action_type == "create_item":
            wf_id = "create_sahl_item"
        elif action_type == "update_item":
            wf_id = "update_sahl_item"
        elif action_type == "delete_item":
            wf_id = "delete_sahl_item"
        elif source_tag == "inter_branch_transfer_out" and self.engine.get_workflow_by_id("transfer_out_wholesale"):
            wf_id = "transfer_out_wholesale"
        else:
            wf_id = "sale_partial_credit" if ctx["_isCredit"] else "sale_full_payment"
            if not self.engine.get_workflow_by_id(wf_id):
                wf_id = "sale_partial_credit" if self.engine.get_workflow_by_id("sale_partial_credit") else "sale_full_payment"

        if dry_run:
            logger.info("[DRY RUN] action=%s order=%s wf=%s total=%s paid=%s rem=%s", action_type, order_no, wf_id, ctx["totalAmount"], ctx["paidAmount"], ctx["remainingAmount"])
            return {"jobId": job_id, "orderId": order_id, "actionType": action_type, "status": "skipped", "error": "dry_run"}

        self.save_local_order(local_key, order_no, "running")
        try:
            run = self.engine.execute_workflow(wf_id, order=order)
            final_status = "skipped" if run.get("status") == "skipped" else "synced"
            err_note = str(run.get("error") or "") if final_status == "skipped" else ""
            self.save_local_order(local_key, order_no, final_status, run.get("invoiceNumber", ""), run.get("accountName", ""), run.get("treasuryUsed", ""), last_error=err_note)
            return {
                "jobId": job_id,
                "orderId": order_id,
                "actionType": action_type,
                "status": final_status,
                "sahlInvoiceNumber": run.get("invoiceNumber", ""),
                "sahlAccountName": run.get("accountName", ""),
                **({"error": err_note} if err_note else {}),
            }
        except (SahlLoginRequiredError, SahlNotRunningError) as exc:
            self.save_local_order(local_key, order_no, "pending", last_error=str(exc))
            return {"jobId": job_id, "orderId": order_id, "actionType": action_type, "status": "pending", "error": str(exc)}
        except Exception as exc:
            logger.exception("Order %s (%s) failed", order_no, action_type)
            self.save_local_order(local_key, order_no, "failed", last_error=str(exc))
            return {"jobId": job_id, "orderId": order_id, "actionType": action_type, "status": "failed", "error": str(exc)}

    def handle_command(self, cmd: dict[str, Any]) -> None:
        cmd_id = str(cmd.get("id") or "")
        kind = str(cmd.get("kind") or "")
        logger.info("Executing remote Admin command: %s (%s)", kind, cmd_id)
        try:
            if kind == "run_workflow":
                res = self.engine.execute_workflow(str(cmd.get("workflowId") or "launch_and_login"))
                self.client.call("sahlAgentCommandAck", [cmd_id, "done", f"تم تنفيذ {res.get('workflowName')}"])
            elif kind == "reverse_sync_now":
                live_state = self.controller.get_sahl_state().get("state")
                if live_state != "running" and bool(self.cfg.get("auto_launch_sahl", True)):
                    logger.info("reverse_sync_now requested while Sahl is '%s' — launching Sahl first.", live_state)
                    try:
                        if self.engine.get_workflow_by_id("launch_and_login"):
                            self.engine.execute_workflow("launch_and_login")
                    except Exception as launch_exc:
                        logger.warning("Could not auto-launch Sahl for reverse_sync_now: %s", launch_exc)
                    live_state = self.controller.get_sahl_state().get("state")
                if live_state != "running":
                    self.client.call(
                        "sahlAgentCommandAck",
                        [cmd_id, "failed", f"سهل غير مفتوح أو غير جاهز للمزامنة العكسية حالياً (الحالة: {live_state})."],
                    )
                    return
                rev_cfg = {**(self.cfg.get("reverse_sync") or {}), "internal_transfer_accounts": self.cfg.get("internal_transfer_accounts") or []}
                rep = self.reverse.run_cycle(rev_cfg, self.cfg.get("authorized_mysql"))
                self.last_reverse_ts = time.time()
                self.client.call("sahlAgentCommandAck", [cmd_id, "done", json.dumps(rep, ensure_ascii=False)[:400]])
            elif kind == "reconcile_now":
                res = self.client.call("sahlAgentReconcile", [{"runType": "manual", "lookbackMinutes": int(cmd.get("lookbackMinutes") or 60)}])
                self.client.call("sahlAgentCommandAck", [cmd_id, "done", str((res.get("audit") or {}).get("summary") or "ok")])
            else:
                self.client.call("sahlAgentCommandAck", [cmd_id, "failed", f"Unknown command: {kind}"])
        except Exception as exc:
            logger.exception("Command %s failed", cmd_id)
            try:
                self.client.call("sahlAgentCommandAck", [cmd_id, "failed", str(exc)[:400]])
            except Exception:
                pass

    def poll_once(self, dry_run: bool = False) -> None:
        sahl_state = self.controller.get_sahl_state()
        heartbeat = {
            "agent_id": self.cfg.get("agent_id", "sahl-laptop-1"),
            "branch_id": self.cfg.get("branch_id", "retail_main"),
            "sahl_state": sahl_state["state"],
            "lock_active": get_active_lock_status(),
            "last_run": self.engine.last_run,
            "reverse_stats": self.reverse.stats(),
            "version": "2.1.0",
        }
        res = self.client.call("sahlAgentPoll", [heartbeat, 3], timeout=25)
        if not isinstance(res, dict):
            return
        if res.get("config"):
            self.apply_remote_config(res["config"])

        # Handle remote commands from Joe Store Admin Dashboard first
        for cmd in res.get("commands") or []:
            self.handle_command(cmd)

        if self.cfg.get("enabled", True) is False:
            return

        # Respect idle threshold ONLY when user explicitly disables input lock
        idle_req = float(self.cfg.get("idle_seconds_required", 0))
        lock_on = bool(self.cfg.get("lock_user_input", True))
        if not lock_on and idle_req > 0 and get_idle_seconds() < idle_req:
            return

        # Forward sync: Joe Store -> Sahl Real Desktop
        for order in res.get("orders") or []:
            ack = self.process_order(order, dry_run=dry_run)
            self.client.call("sahlAgentAck", [ack], timeout=20)

        # Reverse sync: Sahl Real Desktop -> Joe Store (scheduled, only when Sahl is logged in & running)
        rev_cfg = self.cfg.get("reverse_sync") or {}
        if rev_cfg.get("enabled", False):
            interval = max(15.0, float(rev_cfg.get("interval_seconds", 120)))
            if time.time() - self.last_reverse_ts >= interval:
                live_state = self.controller.get_sahl_state()["state"]
                if live_state != "running":
                    if self._last_reverse_skip_state != live_state:
                        logger.info("Deferring reverse sync until Sahl is running (current state=%s).", live_state)
                        self._last_reverse_skip_state = live_state
                else:
                    self._last_reverse_skip_state = ""
                    self.last_reverse_ts = time.time()
                    try:
                        wf = self.engine.get_workflow_by_id("reverse_sahl_to_server")
                        if wf and wf.get("enabled", True) and rev_cfg.get("mode", "ui_export") == "ui_export":
                            self.engine.execute_workflow("reverse_sahl_to_server")
                        else:
                            self.reverse.run_cycle({**rev_cfg, "internal_transfer_accounts": self.cfg.get("internal_transfer_accounts") or []}, self.cfg.get("authorized_mysql"))
                    except Exception as exc:
                        logger.warning("Reverse sync warning: %s", exc)

        # Hourly reconciliation supervisor
        rec_mins = max(5, int(self.cfg.get("reconcile_interval_minutes", 60)))
        if time.time() - self.last_reconcile_ts >= rec_mins * 60:
            self.last_reconcile_ts = time.time()
            try:
                out = self.client.call("sahlAgentReconcile", [{"runType": "hourly", "lookbackMinutes": rec_mins}], timeout=30)
                logger.info("Hourly reconcile: %s", (out.get("audit") or {}).get("summary"))
            except Exception as exc:
                logger.warning("Hourly reconcile warning: %s", exc)


def main() -> None:
    parser = argparse.ArgumentParser(description="Joe Store <-> Sahl Desktop Bidirectional Agent v2")
    parser.add_argument("--config", default=str(CONFIG_PATH))
    parser.add_argument("--setup", action="store_true", help="Open Arabic setup & connection wizard GUI")
    parser.add_argument("--enable-autostart", action="store_true", help="Add agent shortcut to Windows Startup folder")
    parser.add_argument("--disable-autostart", action="store_true", help="Remove agent shortcut from Windows Startup folder")
    parser.add_argument("--once", action="store_true")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--reverse-now", action="store_true")
    args = parser.parse_args()

    cfg_path = Path(args.config)
    if args.enable_autostart or args.disable_autostart:
        from setup_gui import set_windows_autostart

        sc = set_windows_autostart(bool(args.enable_autostart), work_dir=cfg_path.parent)
        logger.info("Windows autostart %s: %s", "ENABLED" if args.enable_autostart else "DISABLED", sc)
        return

    if args.setup or not cfg_path.exists():
        from setup_gui import run_setup_wizard

        existing = None
        if cfg_path.exists():
            try:
                existing = json.loads(cfg_path.read_text(encoding="utf-8-sig"))
            except Exception:
                existing = None
        ok = run_setup_wizard(cfg_path, existing)
        if not ok:
            logger.info("Setup cancelled by user.")
            return

    rt = AgentRuntime(cfg_path)
    if args.reverse_now:
        rep = rt.reverse.run_cycle(rt.cfg.get("reverse_sync") or {"watch_items_stock": True, "watch_sales_invoices": True}, rt.cfg.get("authorized_mysql"))
        logger.info("Reverse sync report: %s", json.dumps(rep, ensure_ascii=False))
        return

    if args.once:
        rt.poll_once(dry_run=args.dry_run)
        return

    logger.info("============================================================")
    logger.info("Joe Store <-> Sahl Desktop Agent v2")
    logger.info("Server    : %s", rt.client.endpoint)
    logger.info("Data dir  : %s", BASE_DIR)
    logger.info("Agent ID  : %s", rt.cfg.get("agent_id", "sahl-laptop-1"))
    logger.info("Auto Sahl : %s", bool(rt.cfg.get("auto_launch_sahl", True)))
    logger.info("Emergency : Press Ctrl+Alt+Esc anytime to unlock mouse/keyboard")
    logger.info("Reconfig  : Run with --setup to change URL/token/Sahl path")
    logger.info("Autostart : --enable-autostart / --disable-autostart")
    logger.info("============================================================")

    if bool(rt.cfg.get("auto_launch_sahl", True)) and not args.dry_run:
        try:
            st0 = rt.controller.get_sahl_state()
            if st0.get("state") != "running":
                logger.info("Auto-launching Sahl on agent startup (current state=%s)...", st0.get("state"))
                if rt.engine.get_workflow_by_id("launch_and_login"):
                    rt.engine.execute_workflow("launch_and_login")
                else:
                    rt.controller.launch_sahl_if_needed(wait_seconds=25)
                    rt.controller.click_trial_button(timeout=12)
                    rt.controller.login_sahl()
            else:
                logger.info("Sahl is already running — skipping auto-launch.")
        except Exception as exc:
            logger.warning("Auto-launch Sahl warning (agent will keep running): %s", exc)
    consecutive_errors = 0
    while not rt.stop_event.is_set():
        base_wait = max(1.5, float(rt.cfg.get("poll_interval_seconds", 3)))
        wait_s = base_wait
        try:
            rt.poll_once(dry_run=args.dry_run)
            if consecutive_errors > 0:
                logger.info("Poll connection recovered after %d consecutive error(s).", consecutive_errors)
            consecutive_errors = 0
        except urllib.error.HTTPError as exc:
            consecutive_errors += 1
            body = ""
            try:
                body = exc.read().decode("utf-8", errors="ignore")[:200]
            except Exception:
                pass
            if consecutive_errors == 1 or consecutive_errors % 5 == 0:
                logger.error("HTTP %s from Joe Store (retry #%d): %s", exc.code, consecutive_errors, body)
            wait_s = min(60.0, base_wait * (2 ** min(consecutive_errors - 1, 5)))
        except KeyboardInterrupt:
            break
        except Exception as exc:
            consecutive_errors += 1
            if consecutive_errors == 1 or consecutive_errors % 5 == 0:
                logger.warning("Poll loop error (retry #%d): %s", consecutive_errors, exc)
            wait_s = min(60.0, base_wait * (2 ** min(consecutive_errors - 1, 5)))
        rt.stop_event.wait(wait_s)


if __name__ == "__main__":
    main()
