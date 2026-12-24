"""
Data-driven workflow execution engine + verified Sahl tool catalog (26 tools).
Wraps every workflow execution in:
  - Force-foreground + temporary HWND_TOPMOST (even if Sahl is covered by other apps)
  - Optional InputLockGuard (blocks physical mouse/keyboard while allowing injected events; Ctrl+Alt+Esc aborts)
  - Guaranteed finally: release of input lock and TOPMOST flag
"""

from __future__ import annotations

import json
import logging
import re
import threading
import time
from pathlib import Path
from typing import Any, Callable, Optional

from win32_guard import InputLockGuard
from win32_sahl import (
    SahlController,
    SahlError,
    format_num,
    get_text,
    real_click,
    set_active_abort_event,
    set_text,
    wait_until,
)

logger = logging.getLogger("sahl_agent.workflow")

TOOL_CATALOG: list[dict[str, Any]] = [
    {
        "tool": "ensure_sahl_running",
        "category": "البرنامج والحماية",
        "label": "تشغيل برنامج سهل إن لم يكن مفتوحاً",
        "description": "يفحص إن كان Sahl.exe يعمل؛ لو مقفول يفتحه وينتظر ظهور النافذة.",
        "params": [{"key": "waitSeconds", "label": "أقصى مدة انتظار (ثانية)", "type": "number", "default": 20}],
    },
    {
        "tool": "click_trial_button",
        "category": "البرنامج والحماية",
        "label": "الضغط على زر «تجربة سهل»",
        "description": "لو ظهرت شاشة النسخة التجريبية يضغط تجربة سهل تلقائياً.",
        "params": [{"key": "timeout", "label": "مهلة الانتظار (ثانية)", "type": "number", "default": 10}],
    },
    {
        "tool": "login_sahl",
        "category": "البرنامج والحماية",
        "label": "تسجيل الدخول كمدير النظام",
        "description": "لو ظهرت شاشة الدخول يدخل بالمستخدم وكلمة المرور المحفوظة.",
        "params": [{"key": "username", "label": "اسم المستخدم", "type": "text", "default": "مدير النظام"}],
    },
    {
        "tool": "force_focus_sahl",
        "category": "البرنامج والحماية",
        "label": "إظهار سهل فوق كل البرامج (Topmost)",
        "description": "يفك تصغير سهل ويرفعه فوق Chrome وأي نافذة مغطية عليه ويتأكد إنه في المقدمة.",
        "params": [{"key": "makeTopmost", "label": "تثبيت في المقدمة مؤقتاً", "type": "boolean", "default": True}],
    },
    {
        "tool": "lock_user_input",
        "category": "البرنامج والحماية",
        "label": "قفل الماوس والكيبورد مؤقتاً",
        "description": "يمنع إشارات الماوس والكيبورد الحقيقية أثناء تنفيذ المهمة فقط (Ctrl+Alt+Esc للإلغاء).",
        "params": [{"key": "maxSeconds", "label": "أقصى مدة قفل (ثانية)", "type": "number", "default": 90}],
    },
    {
        "tool": "unlock_user_input",
        "category": "البرنامج والحماية",
        "label": "فك قفل الماوس والكيبورد",
        "description": "يرجّع التحكم بالماوس والكيبورد فوراً (يُنفَّذ تلقائياً أيضاً عند انتهاء المهمة).",
        "params": [],
    },
    {
        "tool": "open_tab",
        "category": "التبويبات والحسابات",
        "label": "فتح/الانتقال لتبويب في سهل",
        "description": "يفتح أو يبدّل لتبويب: بيع | مرتجع بيع | شراء | مرتجع شراء | تسوية مخزن | جرد مخزن | الحسابات | البضاعة | الخزينة | الفواتير | الرئيسية.",
        "params": [
            {
                "key": "tab",
                "label": "التبويب",
                "type": "select",
                "default": "sale",
                "options": [
                    {"value": "sale", "label": "بيع | جديد"},
                    {"value": "sales_return", "label": "مرتجع بيع | جديد"},
                    {"value": "purchase", "label": "شراء | جديد"},
                    {"value": "purchase_return", "label": "مرتجع شراء | جديد"},
                    {"value": "stock_adjust", "label": "تسوية مخزن | جديد"},
                    {"value": "stocktake", "label": "جرد مخزن | جديد"},
                    {"value": "accounts", "label": "الحسابات"},
                    {"value": "items", "label": "البضاعة"},
                    {"value": "treasury", "label": "الخزينة"},
                    {"value": "invoices", "label": "الفواتير"},
                    {"value": "home", "label": "ابدأ مع سهل"},
                ],
            }
        ],
    },
    {
        "tool": "find_and_delete_sale_invoice",
        "category": "الإلغاء والمرتجعات",
        "label": "البحث عن فاتورة بيع وحذفها من سهل",
        "description": "يفتح الفواتير (الفترة: الكل)، يتحقق من رقم الفاتورة، يحذفها، ويؤكد استرجاع المخزون مع منع الصدى.",
        "params": [
            {"key": "invoiceNumber", "label": "رقم فاتورة سهل", "type": "text", "default": "{{targetSahlInvoice}}"},
            {"key": "orderNumber", "label": "رقم طلب Joe Store للتحقق", "type": "text", "default": "{{orderNumber}}"},
        ],
    },
    {
        "tool": "ensure_customer",
        "category": "التبويبات والحسابات",
        "label": "إنشاء/تجهيز حساب عميل",
        "description": "ينشئ حساب عميل بالاسم والموبايل والعنوان لو مش موجود.",
        "params": [
            {"key": "name", "label": "اسم العميل", "type": "text", "default": "{{targetAccountName}}"},
            {"key": "phone", "label": "الموبايل", "type": "text", "default": "{{customerPhone}}"},
            {"key": "address", "label": "العنوان", "type": "text", "default": "{{customerAddress}}"},
            {"key": "notes", "label": "ملاحظات", "type": "text", "default": "Joe Store Agent"},
        ],
    },
    {
        "tool": "ensure_item",
        "category": "التبويبات والحسابات",
        "label": "إنشاء صنف جديد في سهل (إن لم يوجد)",
        "description": "يفحص جدول البضاعة أولاً؛ لو الصنف غير موجود يفتح بطاقة صنف جديد ويحفظه بالاسم والباركود وسعر البيع.",
        "params": [],
    },
    {
        "tool": "update_item",
        "category": "التبويبات والحسابات",
        "label": "تعديل سعر أو بيانات صنف في سهل",
        "description": "يبحث عن الصنف المطابق بالضبط في شاشة البضاعة ويعدّل سعر البيع أو الاسم أو حالة غير نشط.",
        "params": [],
    },
    {
        "tool": "delete_item",
        "category": "التبويبات والحسابات",
        "label": "حذف صنف من سهل (أو تعطيله لو مرتبط بفواتير)",
        "description": "يبحث عن الصنف المطابق بالضبط ويحذفه من سهل؛ لو سهل رفض الحذف يحوّله تلقائياً إلى صنف غير نشط.",
        "params": [],
    },
    {
        "tool": "add_order_items",
        "category": "الفاتورة والأصناف",
        "label": "إضافة جميع أصناف الأوردر",
        "description": "يبحث عن كل منتج بكل الباركودات المحتملة ويضيف الكمية والسعر.",
        "params": [],
    },
    {
        "tool": "add_single_item",
        "category": "الفاتورة والأصناف",
        "label": "إضافة صنف محدد يدوياً",
        "description": "يضيف صنف معين بالباركود والكمية والسعر.",
        "params": [
            {"key": "barcode", "label": "الباركود / الكود", "type": "text", "default": "prod-hunter-pd-25w"},
            {"key": "quantity", "label": "الكمية", "type": "number", "default": 1},
            {"key": "unitPrice", "label": "سعر البيع (-1 = سعر سهل)", "type": "number", "default": -1},
        ],
    },
    {
        "tool": "set_invoice_account",
        "category": "الفاتورة والأصناف",
        "label": "تحديد حساب العميل في الفاتورة",
        "description": "يكتب اسم العميل في خانة الحساب ويؤكده.",
        "params": [{"key": "name", "label": "اسم الحساب", "type": "text", "default": "{{targetAccountName}}"}],
    },
    {
        "tool": "set_invoice_notes",
        "category": "الفاتورة والأصناف",
        "label": "كتابة ملاحظات الفاتورة",
        "description": "يدعم المتغيرات مثل {{orderNumber}}, {{customerName}}, {{customerPhone}}.",
        "params": [
            {
                "key": "template",
                "label": "قالب الملاحظات",
                "type": "textarea",
                "default": "JoeStore #{{orderNumber}} | {{paymentMethod}} | {{customerName}} | {{customerPhone}}",
            }
        ],
    },
    {
        "tool": "open_payment_f11",
        "category": "الدفع والحفظ",
        "label": "فتح شاشة السداد F11",
        "description": "يضغط زر سداد F11 لفتح بطاقة توزيع الدفع والخزائن.",
        "params": [],
    },
    {
        "tool": "apply_payment_split",
        "category": "الدفع والحفظ",
        "label": "تنفيذ السداد / تقسيم الدفع",
        "description": "يوجه المدفوع للخزينة المطابقة (Paymob / فودافون كاش / إنستا باي) والباقي آجل.",
        "params": [
            {
                "key": "mode",
                "label": "وضع الدفع",
                "type": "select",
                "default": "order",
                "options": [
                    {"value": "order", "label": "حسب بيانات الأوردر"},
                    {"value": "full_cash", "label": "كامل نقدي"},
                    {"value": "full_credit", "label": "كامل آجل"},
                ],
            }
        ],
    },
    {
        "tool": "save_invoice_f9",
        "category": "الدفع والحفظ",
        "label": "حفظ الفاتورة (F9 / F12)",
        "description": "يحفظ الفاتورة ويسجّل رقمها لمنع الصدى في المزامنة العكسية.",
        "params": [{"key": "withoutPrint", "label": "حفظ بدون طباعة (F9)", "type": "boolean", "default": True}],
    },
    {
        "tool": "new_invoice_f10",
        "category": "الدفع والحفظ",
        "label": "فاتورة جديدة (F10)",
        "description": "يفرّغ الشاشة أو يقفل التبويب المحفوظ استعداداً للطلب التالي.",
        "params": [],
    },
    {
        "tool": "sync_items_from_sahl",
        "category": "المزامنة العكسية (سهل → جو ستور)",
        "label": "قراءة ومزامنة أصناف ومخزون سهل",
        "description": "ينسخ جدول البضاعة (Ctrl+A/C) بأمان، يقارن الاختلافات، ويرسلها للسيرفر.",
        "params": [],
    },
    {
        "tool": "sync_invoices_from_sahl",
        "category": "المزامنة العكسية (سهل → جو ستور)",
        "label": "قراءة ومزامنة فواتير بيع سهل",
        "description": "يقرأ الفواتير المسجلة في سهل ويرسل الحركات الحقيقية (يتجاهل صدى البوت).",
        "params": [],
    },
    {
        "tool": "sync_accounts_from_sahl",
        "category": "المزامنة العكسية (سهل → جو ستور)",
        "label": "قراءة ومزامنة أرصدة العملاء",
        "description": "يقرأ أرصدة الحسابات (مدين/دائن) من تبويب الحسابات ويرسل التغييرات.",
        "params": [],
    },
    {
        "tool": "sync_treasury_from_sahl",
        "category": "المزامنة العكسية (سهل → جو ستور)",
        "label": "قراءة ومزامنة حركات الخزينة",
        "description": "يقرأ حركات الوارد والمنصرف من تبويب الخزينة ويرسل التغييرات.",
        "params": [],
    },
    {
        "tool": "flush_reverse_outbox",
        "category": "المزامنة العكسية (سهل → جو ستور)",
        "label": "رفع طابور تغييرات سهل إلى السيرفر",
        "description": "يرسل كل الأحداث العكسية المعلقة في reverse_outbox إلى جو ستور.",
        "params": [],
    },
    {
        "tool": "click_button_by_text",
        "category": "أدوات عامة",
        "label": "الضغط على أي زر بالاسم",
        "description": "يبحث عن أي زر ظاهر في سهل يحتوي على النص المكتوب ويضغطه.",
        "params": [{"key": "text", "label": "نص الزر", "type": "text", "default": "تحديث"}],
    },
    {
        "tool": "dismiss_popups",
        "category": "أدوات عامة",
        "label": "إغلاق رسائل التأكيد والتنبيه",
        "description": "يقبل أو يلغي أي رسالة منبثقة في سهل.",
        "params": [{"key": "accept", "label": "موافق / نعم (وإلا إلغاء)", "type": "boolean", "default": True}],
    },
    {
        "tool": "wait_seconds",
        "category": "أدوات عامة",
        "label": "انتظار",
        "description": "توقف مؤقت بالثواني بين خطوتين.",
        "params": [{"key": "seconds", "label": "عدد الثواني", "type": "number", "default": 1}],
    },
    {
        "tool": "send_server_ack",
        "category": "السيرفر والمراجعة",
        "label": "إرسال تأكيد للسيرفر (ACK)",
        "description": "يعلم الأوردر كمكتمل على سيرفر جو ستور برقم الفاتورة.",
        "params": [],
    },
    {
        "tool": "run_reconcile",
        "category": "السيرفر والمراجعة",
        "label": "تشغيل مراجعة آخر ساعة",
        "description": "يفحص Joe Store ويعيد جدولة أي أوردر ناقص أو معلق أو فاشل.",
        "params": [{"key": "lookbackMinutes", "label": "فترة المراجعة (دقيقة)", "type": "number", "default": 60}],
    },
]

VAR_RE = re.compile(r"\{\{\s*([a-zA-Z0-9_]+)\s*\}\}")


def render_template(template: Any, ctx: dict[str, Any]) -> str:
    if template is None:
        return ""
    return VAR_RE.sub(lambda m: str(ctx.get(m.group(1), "")), str(template))


def load_workflows(path: Path) -> list[dict[str, Any]]:
    if not path.exists():
        return []
    return json.loads(path.read_text(encoding="utf-8-sig")).get("workflows", [])


def save_workflows(path: Path, workflows: list[dict[str, Any]]) -> None:
    path.write_text(json.dumps({"workflows": workflows}, ensure_ascii=False, indent=2), encoding="utf-8")


class WorkflowEngine:
    def __init__(
        self,
        controller: SahlController,
        workflows_path: Path,
        known_accounts_loader: Callable[[], set[str]],
        account_rememberer: Callable[[str], None],
        reconcile_fn: Optional[Callable[[int], dict[str, Any]]] = None,
        reverse_sync_getter: Optional[Callable[[], Any]] = None,
        config_getter: Optional[Callable[[], dict[str, Any]]] = None,
    ):
        self.controller = controller
        self.workflows_path = workflows_path
        self.known_accounts_loader = known_accounts_loader
        self.account_rememberer = account_rememberer
        self.reconcile_fn = reconcile_fn
        self.reverse_sync_getter = reverse_sync_getter
        self.config_getter = config_getter
        self.lock = threading.Lock()
        self.last_run: Optional[dict[str, Any]] = None

    def _cfg(self) -> dict[str, Any]:
        return self.config_getter() if self.config_getter else {}

    def get_workflows(self) -> list[dict[str, Any]]:
        return load_workflows(self.workflows_path)

    def get_workflow_by_id(self, wf_id: str) -> Optional[dict[str, Any]]:
        return next((w for w in self.get_workflows() if w["id"] == wf_id), None)

    def build_order_context(self, order: Optional[dict[str, Any]]) -> dict[str, Any]:
        if not order:
            return {
                "orderId": "MANUAL",
                "orderNumber": "MANUAL",
                "customerName": "",
                "customerPhone": "",
                "customerAddress": "",
                "paymentMethod": "paymob",
                "totalAmount": "0",
                "paidAmount": "0",
                "remainingAmount": "0",
                "notes": "",
                "defaultOnlineCustomer": self.controller.default_online_customer,
                "targetAccountName": self.controller.default_online_customer,
                "_totalFloat": 0.0,
                "_paidFloat": 0.0,
                "_remainingFloat": 0.0,
                "_isCredit": False,
            }
        items = order.get("items") or []
        total = float(
            order.get("totalAmount")
            if order.get("totalAmount") is not None
            else sum(float(i["quantity"]) * float(i["unitPrice"]) for i in items)
        )
        remaining = max(0.0, float(order.get("remainingAmount") or 0.0))
        if order.get("paidAmount") is not None:
            paid = max(0.0, min(total, float(order["paidAmount"])))
            if order.get("remainingAmount") is None:
                remaining = max(0.0, round(total - paid, 2))
        else:
            paid = max(0.0, round(total - remaining, 2))
        is_credit = remaining > 0.01
        cname = str(order.get("customerName") or "").strip()
        cphone = str(order.get("customerPhone") or "").strip()
        if is_credit:
            target_account = f"{cname or 'عميل آجل'} - {cphone}" if cphone else (cname or self.controller.default_online_customer)
        else:
            target_account = self.controller.default_online_customer

        return {
            "orderId": str(order.get("orderId") or ""),
            "orderNumber": str(order.get("orderNumber") or order.get("orderId") or ""),
            "actionType": str(order.get("actionType") or "sale"),
            "targetSahlInvoice": str(order.get("targetSahlInvoice") or ""),
            "customerName": cname,
            "customerPhone": cphone,
            "customerAddress": str(order.get("customerAddress") or "").strip(),
            "paymentMethod": str(order.get("paymentMethod") or "paymob").lower(),
            "totalAmount": format_num(total),
            "paidAmount": format_num(paid),
            "remainingAmount": format_num(remaining),
            "_totalFloat": total,
            "_paidFloat": paid,
            "_remainingFloat": remaining,
            "_isCredit": is_credit,
            "notes": str(order.get("notes") or "").strip(),
            "defaultOnlineCustomer": self.controller.default_online_customer,
            "targetAccountName": target_account,
        }

    def execute_workflow(self, workflow_id: str, order: Optional[dict[str, Any]] = None) -> dict[str, Any]:
        with self.lock:
            wf = self.get_workflow_by_id(workflow_id)
            if not wf:
                raise SahlError(f"المهمة غير موجودة: {workflow_id}")

            cfg = self._cfg()
            needs_ui = any(
                s.get("enabled", True)
                and s.get("tool") not in ("run_reconcile", "flush_reverse_outbox", "send_server_ack", "wait_seconds")
                for s in (wf.get("steps") or [])
            )

            ctx = self.build_order_context(order)
            steps = wf.get("steps") or []
            run_state: dict[str, Any] = {
                "workflowId": wf["id"],
                "workflowName": wf["name"],
                "orderId": ctx["orderId"],
                "status": "running",
                "startedAt": time.time(),
                "finishedAt": None,
                "currentStepId": None,
                "steps": [
                    {
                        "id": s["id"],
                        "tool": s["tool"],
                        "label": s.get("label") or s["tool"],
                        "status": "skipped" if not s.get("enabled", True) else "pending",
                        "durationMs": 0,
                        "message": "",
                    }
                    for s in steps
                ],
                "invoiceNumber": "",
                "accountName": ctx["targetAccountName"],
                "treasuryUsed": "",
                "error": "",
            }
            self.last_run = run_state

            runtime: dict[str, Any] = {
                "pid": None,
                "main_hwnd": None,
                "inv_form": None,
                "ctrl": None,
                "inv_no_before": "",
                "treasury_used": "",
                "ack_requested": False,
                "known_accounts": self.known_accounts_loader(),
                "guard": None,
                "make_topmost": bool(cfg.get("force_foreground", True)),
            }

            auto_lock = needs_ui and bool(cfg.get("lock_user_input", True))
            guard = InputLockGuard(
                enabled=auto_lock,
                mode=str(cfg.get("lock_mode", "ll_hook")),
                max_seconds=float(cfg.get("max_lock_seconds", 90)),
                show_banner=bool(cfg.get("show_lock_banner", True)),
                banner_text=f"🤖 سهل ينفّذ: {wf['name']} — Ctrl+Alt+Esc للإلغاء",
            )
            runtime["guard"] = guard

            try:
                if auto_lock:
                    guard.acquire()
                set_active_abort_event(guard.aborted)

                for idx, step in enumerate(steps):
                    guard.check_not_aborted()
                    st_entry = run_state["steps"][idx]
                    if not step.get("enabled", True):
                        continue
                    run_state["currentStepId"] = step["id"]
                    st_entry["status"] = "running"

                    # Re-assert Sahl is in foreground before every UI step (defeats occlusion!)
                    if runtime["main_hwnd"] and runtime["make_topmost"]:
                        self.controller.assert_foreground(runtime["main_hwnd"])

                    t0 = time.time()
                    msg = self._run_step(step, ctx, order, runtime)
                    st_entry["durationMs"] = int((time.time() - t0) * 1000)
                    st_entry["status"] = "done"
                    st_entry["message"] = msg or "تم"

                run_state["status"] = str(runtime.get("final_status") or "done")
                run_state["currentStepId"] = None
                run_state["invoiceNumber"] = runtime["inv_no_before"] or ""
                run_state["treasuryUsed"] = runtime["treasury_used"]
                if runtime.get("skip_reason"):
                    run_state["error"] = str(runtime["skip_reason"])

                # Suppress echo in Reverse Sync with DIRECTION (+1 for cancel/return/purchase, -1 for sale)
                if not runtime.get("echo_recorded") and run_state["status"] != "skipped" and order and self.reverse_sync_getter:
                    rev = self.reverse_sync_getter()
                    if rev:
                        rev_cfg = (cfg.get("reverse_sync") or {})
                        ttl = float(rev_cfg.get("echo_window_seconds", 300))
                        act = str(ctx.get("actionType") or "sale")
                        if act == "stocktake":
                            rev.set_item_snapshot_absolute(order.get("items") or [])
                        elif act in ("create_item", "stock_adjust"):
                            pass
                        elif run_state["invoiceNumber"]:
                            direction = 1 if act in ("cancel_sale", "sales_return", "purchase") else -1
                            rev.record_agent_invoice_echo(
                                run_state["invoiceNumber"],
                                order.get("items") or [],
                                ttl_seconds=ttl,
                                direction=direction,
                            )

            except Exception as exc:
                for se in run_state["steps"]:
                    if se["id"] == run_state["currentStepId"]:
                        se["status"] = "failed"
                        se["message"] = str(exc)
                run_state["status"] = "failed"
                run_state["error"] = str(exc)
                run_state["finishedAt"] = time.time()
                raise
            finally:
                set_active_abort_event(None)
                guard.release()
                if runtime["main_hwnd"]:
                    self.controller.release_main_topmost(runtime["main_hwnd"])

            run_state["finishedAt"] = time.time()
            return dict(run_state)

    def _ensure_handles(self, runtime: dict[str, Any]) -> tuple[int, int]:
        if runtime["pid"] and runtime["main_hwnd"]:
            if runtime["make_topmost"]:
                self.controller.assert_foreground(runtime["main_hwnd"])
            return runtime["pid"], runtime["main_hwnd"]
        pid, mh = self.controller.find_main_window()
        self.controller.focus_main_window(mh, make_topmost=runtime["make_topmost"])
        runtime["pid"] = pid
        runtime["main_hwnd"] = mh
        return pid, mh

    def _ensure_invoice(self, runtime: dict[str, Any]) -> tuple[int, int, dict[str, int]]:
        pid, mh = self._ensure_handles(runtime)
        existing_inv = runtime.get("inv_form")
        existing_ctrl = runtime.get("ctrl")
        if existing_inv and existing_ctrl:
            try:
                from win32_sahl import is_visible, is_window
                if is_window(existing_inv) and is_visible(existing_inv) and "جديد" in get_text(existing_inv):
                    self.controller.leave_payment_card_if_open(existing_inv)
                    return pid, existing_inv, existing_ctrl
            except Exception:
                pass
        inv = self.controller.ensure_fresh_sales_tab(mh)
        self.controller.leave_payment_card_if_open(inv)
        ctrl = self.controller.get_invoice_controls(inv)
        runtime["inv_form"] = inv
        runtime["ctrl"] = ctrl
        if not runtime["inv_no_before"] and ctrl.get("invoice_no"):
            runtime["inv_no_before"] = get_text(ctrl["invoice_no"]).strip()
        return pid, inv, ctrl

    def _run_step(
        self,
        step: dict[str, Any],
        ctx: dict[str, Any],
        order: Optional[dict[str, Any]],
        runtime: dict[str, Any],
    ) -> str:
        tool = step["tool"]
        params = step.get("params") or {}
        cfg = self._cfg()
        rev_cfg = cfg.get("reverse_sync") or {}

        if tool == "ensure_sahl_running":
            st = self.controller.launch_sahl_if_needed(wait_seconds=float(params.get("waitSeconds", 20)))
            if st["state"] == "running":
                runtime["pid"], runtime["main_hwnd"] = st["pid"], st["hwnd"]
                self.controller.focus_main_window(st["hwnd"], make_topmost=runtime["make_topmost"])
            return f"حالة سهل: {st['state']}"

        if tool == "click_trial_button":
            st = self.controller.click_trial_button(timeout=float(params.get("timeout", 10)))
            if st["state"] == "running":
                runtime["pid"], runtime["main_hwnd"] = st["pid"], st["hwnd"]
            return f"الحالة: {st['state']}"

        if tool == "login_sahl":
            st = self.controller.login_sahl(username=render_template(params.get("username"), ctx) or None)
            runtime["pid"], runtime["main_hwnd"] = st["pid"], st["hwnd"]
            self.controller.focus_main_window(st["hwnd"], make_topmost=runtime["make_topmost"])
            return f"تم الدخول ({st['title']})"

        if tool == "force_focus_sahl":
            _pid, mh = self._ensure_handles(runtime)
            top = bool(params.get("makeTopmost", True))
            runtime["make_topmost"] = top
            ok = self.controller.focus_main_window(mh, make_topmost=top)
            return "تم رفع سهل للمقدمة ✅" if ok else "تحذير: لم يتأكد التركيز بالكامل"

        if tool == "lock_user_input":
            g: InputLockGuard = runtime["guard"]
            g.enabled = True
            g.max_seconds = float(params.get("maxSeconds", 90))
            g.acquire()
            return "تم قفل الماوس والكيبورد مؤقتاً"

        if tool == "unlock_user_input":
            runtime["guard"].release()
            return "تم فك قفل الماوس والكيبورد"

        if tool == "open_tab":
            _pid, mh = self._ensure_handles(runtime)
            tab_key = str(params.get("tab") or "sale").strip().lower()
            is_typed_invoice = tab_key in ("sale", "sales_return", "purchase", "purchase_return", "stock_adjust", "stocktake")
            form = (
                self.controller.open_typed_invoice_tab(mh, tab_key)
                if is_typed_invoice
                else self.controller.open_tab(mh, tab_key)
            )
            if is_typed_invoice:
                runtime["inv_form"] = form
                self.controller.leave_payment_card_if_open(form)
                runtime["ctrl"] = self.controller.get_invoice_controls(form)
                runtime["inv_no_before"] = get_text(runtime["ctrl"]["invoice_no"]).strip() if runtime["ctrl"].get("invoice_no") else ""
                if "جديد" not in get_text(form):
                    raise SahlError(f"التبويب المفتوح ليس فاتورة جديدة: {get_text(form)}")
            return f"تم فتح {tab_key} ({get_text(form)})"

        if tool == "find_and_delete_sale_invoice":
            pid, mh = self._ensure_handles(runtime)
            inv_no = render_template(params.get("invoiceNumber"), ctx).strip() or ctx.get("targetSahlInvoice", "")
            ord_no = render_template(params.get("orderNumber"), ctx).strip() or ctx.get("orderNumber", "")
            rev = self.reverse_sync_getter() if self.reverse_sync_getter else None

            res = self.controller.find_and_delete_sale_invoice(
                pid=pid,
                main_hwnd=mh,
                invoice_number=inv_no,
                order_number=ord_no,
            )
            runtime["inv_no_before"] = inv_no
            if res.get("status") == "skipped":
                runtime["final_status"] = "skipped"
                runtime["skip_reason"] = str(res.get("reason") or "")
                return runtime["skip_reason"]
            if rev and inv_no and order and not runtime.get("echo_recorded"):
                ttl = float((cfg.get("reverse_sync") or {}).get("echo_window_seconds", 300))
                rev.record_agent_invoice_echo(inv_no, order.get("items") or [], ttl_seconds=ttl, direction=1)
                runtime["echo_recorded"] = True
            return f"تم حذف فاتورة بيع #{inv_no} واسترجاع الكمية للمخزون"

        if tool == "ensure_customer":
            pid, mh = self._ensure_handles(runtime)
            name = render_template(params.get("name"), ctx).strip() or ctx["targetAccountName"]
            if name in runtime["known_accounts"]:
                return f"الحساب معروف محلياً: {name}"
            resolved_name = self.controller.ensure_customer_exists(
                pid=pid,
                main_hwnd=mh,
                name=name,
                phone=render_template(params.get("phone"), ctx),
                address=render_template(params.get("address"), ctx),
                notes=render_template(params.get("notes"), ctx),
            )
            discovered = list(getattr(self.controller, "last_discovered_accounts", []) or [])
            for acc in discovered + [resolved_name or name]:
                acc_clean = str(acc or "").strip()
                if acc_clean and acc_clean not in runtime["known_accounts"]:
                    runtime["known_accounts"].add(acc_clean)
                    self.account_rememberer(acc_clean)
            return f"تم إنشاء/تأكيد حساب: {resolved_name or name}"

        if tool == "ensure_item":
            if not order or not (order.get("items") or []):
                raise SahlError("لا توجد أصناف لإنشائها في سهل.")
            pid, mh = self._ensure_handles(runtime)
            created_list = []
            skipped_list = []
            for line in order["items"]:
                res = self.controller.ensure_item_exists(
                    pid=pid,
                    main_hwnd=mh,
                    name=str(line.get("name") or line.get("barcode") or line.get("productId") or "").strip(),
                    barcode=str(line.get("barcode") or "").strip(),
                    code=str(line.get("code") or "").strip(),
                    sale_price=float(line.get("unitPrice") or 0),
                )
                if res.get("created"):
                    created_list.append(str(res.get("name") or ""))
                else:
                    skipped_list.append(str(res.get("name") or ""))
            return f"جديد: {len(created_list)} | موجود مسبقاً: {len(skipped_list)}"

        if tool == "update_item":
            if not order or not (order.get("items") or []):
                raise SahlError("لا توجد أصناف لتعديلها في سهل.")
            pid, mh = self._ensure_handles(runtime)
            updated_list = []
            for line in order["items"]:
                raw_price = line.get("unitPrice")
                sale_price = float(raw_price) if raw_price is not None and float(raw_price) >= 0 else None
                raw_active = line.get("isActive")
                is_active = bool(raw_active) if raw_active is not None else None
                new_name = str(line.get("newName") or "").strip()
                res = self.controller.update_item_in_sahl(
                    pid=pid,
                    main_hwnd=mh,
                    name=str(line.get("oldName") or line.get("name") or "").strip(),
                    barcode=str(line.get("barcode") or "").strip(),
                    code=str(line.get("code") or "").strip(),
                    barcodes=line.get("barcodes") or [],
                    new_name=new_name,
                    sale_price=sale_price,
                    is_active=is_active,
                )
                updated_list.append(str(res.get("name") or ""))
            return f"تم تعديل {len(updated_list)} صنف في سهل: {', '.join(updated_list)}"

        if tool == "delete_item":
            if not order or not (order.get("items") or []):
                raise SahlError("لا توجد أصناف لحذفها من سهل.")
            pid, mh = self._ensure_handles(runtime)
            del_cnt = 0
            deact_cnt = 0
            miss_cnt = 0
            for line in order["items"]:
                res = self.controller.delete_item_in_sahl(
                    pid=pid,
                    main_hwnd=mh,
                    name=str(line.get("name") or "").strip(),
                    barcode=str(line.get("barcode") or "").strip(),
                    code=str(line.get("code") or "").strip(),
                    barcodes=line.get("barcodes") or [],
                    fallback_deactivate=True,
                )
                if res.get("deleted"):
                    del_cnt += 1
                elif res.get("deactivated"):
                    deact_cnt += 1
                else:
                    miss_cnt += 1
            return f"محذوف: {del_cnt} | غير نشط (مرتبط بفواتير): {deact_cnt} | غير موجود: {miss_cnt}"

        if tool == "add_order_items":
            if not order or not (order.get("items") or []):
                raise SahlError("لا توجد أصناف في الأوردر.")
            pid, _inv, ctrl = self._ensure_invoice(runtime)
            added = []
            is_stocktake = str(ctx.get("actionType") or "") == "stocktake"
            for line in order["items"]:
                # On stocktake ('جرد مخزن'), ALWAYS pass price=-1 so Sahl preserves its own purchase cost!
                item_price = -1 if is_stocktake else float(line.get("unitPrice", -1))
                matched = self.controller.add_invoice_line(
                    pid=pid,
                    ctrl=ctrl,
                    barcode=str(line.get("barcode") or line.get("productId") or ""),
                    code=str(line.get("code") or ""),
                    barcodes=line.get("barcodes") or [],
                    qty=float(line.get("quantity", 1)),
                    price=item_price,
                )
                added.append(f"{matched}×{format_num(float(line.get('quantity', 1)))}")
            return "تم إضافة: " + ", ".join(added)

        if tool == "add_single_item":
            pid, _inv, ctrl = self._ensure_invoice(runtime)
            bc = render_template(params.get("barcode"), ctx)
            qty = float(params.get("quantity", 1))
            price = float(params.get("unitPrice", -1))
            matched = self.controller.add_invoice_line(pid=pid, ctrl=ctrl, barcode=bc, qty=qty, price=price)
            return f"أضيف {matched}×{format_num(qty)}"

        if tool == "set_invoice_account":
            pid, _inv, ctrl = self._ensure_invoice(runtime)
            name = render_template(params.get("name"), ctx).strip() or ctx["targetAccountName"]
            self.controller.select_account_on_invoice(pid, ctrl["account"], name)
            return f"الحساب: {name}"

        if tool == "set_invoice_notes":
            _pid, _inv, ctrl = self._ensure_invoice(runtime)
            txt = render_template(params.get("template"), ctx)
            set_text(ctrl["notes"], txt)
            return txt[:120]

        if tool == "open_payment_f11":
            _pid, inv, ctrl = self._ensure_invoice(runtime)
            real_click(ctrl["pay_f11"])
            ok = wait_until(lambda: self.controller.get_payment_card_controls(inv)[0] != 0, timeout=4.0)
            if not ok:
                raise SahlError("لم تفتح شاشة السداد F11.")
            return "تم فتح شاشة السداد F11"

        if tool == "apply_payment_split":
            inv = runtime.get("inv_form")
            if not inv:
                _pid, inv, _ctrl = self._ensure_invoice(runtime)
            mode = str(params.get("mode") or "order")
            total = float(ctx.get("_totalFloat", 0))
            if mode == "full_cash":
                paid, rem, method = total, 0.0, "cash"
            elif mode == "full_credit":
                paid, rem, method = 0.0, total, "credit"
            else:
                paid = float(ctx.get("_paidFloat", total))
                rem = float(ctx.get("_remainingFloat", 0))
                method = ctx["paymentMethod"]
            used = self.controller.apply_payment_split(inv, method, paid, rem)
            runtime["treasury_used"] = used
            return f"التوزيع: {used}"

        if tool == "save_invoice_f9":
            pid, inv, ctrl = runtime["pid"], runtime["inv_form"], runtime["ctrl"]
            if not ctrl:
                pid, inv, ctrl = self._ensure_invoice(runtime)
            without_print = bool(params.get("withoutPrint", True))
            btn = ctrl.get("save_f9") if without_print else (ctrl.get("save_new_f12") or ctrl.get("save_f9"))
            if not btn:
                raise SahlError("زر الحفظ غير موجود.")
            real_click(btn)
            time.sleep(0.8)
            msgs = self.controller.dismiss_dialogs(pid, accept=True, timeout=1.0, main_hwnd=runtime["main_hwnd"])
            self.controller.leave_payment_card_if_open(inv)
            wait_until(lambda: bool(re.search(r"(?:بيع|مرتجع بيع|شراء|مرتجع شراء|تسوية مخزن|جرد مخزن)\s*\|\s*(\d+)", get_text(inv))), timeout=2.5, interval=0.15)
            saved_title = get_text(inv).strip()
            m = re.search(r"(?:بيع|مرتجع بيع|شراء|مرتجع شراء|تسوية مخزن|جرد مخزن)\s*\|\s*(\d+)", saved_title)
            if m:
                runtime["inv_no_before"] = m.group(1)
            return f"تم الحفظ (#{runtime['inv_no_before'] or '?'}) [{saved_title}]" + (f" | {msgs}" if msgs else "")

        if tool == "new_invoice_f10":
            pid, inv, ctrl = runtime["pid"], runtime["inv_form"], runtime["ctrl"]
            if not inv:
                return "لا يوجد تبويب فاتورة مفتوح"
            if ctrl and ctrl.get("new_f10"):
                real_click(ctrl["new_f10"])
                time.sleep(0.45)
                self.controller.dismiss_dialogs(pid, accept=True, timeout=0.5, main_hwnd=runtime["main_hwnd"])
            if "جديد" not in get_text(inv):
                self.controller.close_invoice_tab(inv)
                runtime["inv_form"] = None
                runtime["ctrl"] = None
                return "تم إغلاق التبويب المحفوظ لضمان فاتورة جديدة للطلب التالي"
            return "تم فتح فاتورة جديدة"

        if tool == "sync_items_from_sahl":
            rev = self.reverse_sync_getter() if self.reverse_sync_getter else None
            if not rev:
                return "محرك المزامنة العكسية غير متصل"
            r = rev.sync_items_via_ui(rev_cfg)
            return f"تمت قراءة {r.get('rows', 0)} صنف • تغييرات: {r.get('queued', 0)}"

        if tool == "sync_invoices_from_sahl":
            rev = self.reverse_sync_getter() if self.reverse_sync_getter else None
            if not rev:
                return "محرك المزامنة العكسية غير متصل"
            inv_cfg = {**rev_cfg, "internal_transfer_accounts": cfg.get("internal_transfer_accounts") or []}
            r = rev.sync_invoices_via_ui(inv_cfg)
            return f"تمت قراءة {r.get('rows', 0)} فاتورة • تغييرات: {r.get('queued', 0)}"

        if tool == "sync_accounts_from_sahl":
            rev = self.reverse_sync_getter() if self.reverse_sync_getter else None
            if not rev:
                return "محرك المزامنة العكسية غير متصل"
            r = rev.sync_accounts_via_ui(rev_cfg)
            return f"تمت قراءة {r.get('rows', 0)} حساب • تغييرات: {r.get('queued', 0)}"

        if tool == "sync_treasury_from_sahl":
            rev = self.reverse_sync_getter() if self.reverse_sync_getter else None
            if not rev:
                return "محرك المزامنة العكسية غير متصل"
            r = rev.sync_treasury_via_ui(rev_cfg)
            return f"تمت قراءة {r.get('rows', 0)} حركة خزينة • تغييرات: {r.get('queued', 0)}"

        if tool == "flush_reverse_outbox":
            rev = self.reverse_sync_getter() if self.reverse_sync_getter else None
            if not rev:
                return "محرك المزامنة العكسية غير متصل"
            r = rev.flush_outbox()
            return f"تم إرسال {r.get('sent', 0)} حدث للسيرفر (فشل: {r.get('failed', 0)})"

        if tool == "click_button_by_text":
            pid, mh = self._ensure_handles(runtime)
            txt = render_template(params.get("text"), ctx)
            self.controller.click_button_by_text(pid, mh, txt)
            return f"تم الضغط على '{txt}'"

        if tool == "dismiss_popups":
            pid, mh = self._ensure_handles(runtime)
            msgs = self.controller.dismiss_dialogs(pid, accept=bool(params.get("accept", True)), timeout=1.2, main_hwnd=mh)
            return "; ".join(msgs) or "لا توجد رسائل"

        if tool == "wait_seconds":
            sec = max(0.1, min(60.0, float(params.get("seconds", 1))))
            time.sleep(sec)
            return f"انتظر {sec} ث"

        if tool == "send_server_ack":
            runtime["ack_requested"] = True
            return "سيتم إرسال ACK للسيرفر"

        if tool == "run_reconcile":
            if not self.reconcile_fn:
                return "لا يوجد مراجع متصل"
            res = self.reconcile_fn(int(params.get("lookbackMinutes", 60)))
            return str((res.get("audit") or {}).get("summary") or res.get("message") or "تمت المراجعة")

        raise SahlError(f"أداة غير معروفة: {tool}")
