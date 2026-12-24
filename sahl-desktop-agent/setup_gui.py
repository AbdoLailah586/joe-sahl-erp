"""
First-run Arabic Setup & Connection Wizard (Tkinter stdlib — zero extra dependencies).
Allows installing and configuring JoeStore-Sahl-Agent.exe on any Windows laptop/PC
without editing JSON files or embedding secrets inside the executable.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import threading
import tkinter as tk
from pathlib import Path
from tkinter import filedialog, messagebox
from typing import Any, Optional
import urllib.error
import urllib.request


DEFAULT_CONFIG_TEMPLATE: dict[str, Any] = {
    "joe_store_url": "https://www.joestore-eg.com/api/store",
    "agent_token": "",
    "agent_id": "sahl-laptop-1",
    "branch_id": "retail_main",
    "enabled": True,
    "poll_interval_seconds": 3,
    "reconcile_interval_minutes": 60,
    "idle_seconds_required": 0,
    "unpaid_policy": "credit",
    "default_online_customer": "عميل أونلاين Joe Store",
    "save_without_print": True,
    "sahl_exe_path": r"C:\SAHL\Program\Sahl.exe",
    "sahl_user": "مدير النظام",
    "sahl_password": "",
    "auto_launch_sahl": True,
    "force_foreground": True,
    "lock_user_input": True,
    "lock_mode": "ll_hook",
    "max_lock_seconds": 90,
    "show_lock_banner": True,
    "treasury_map": {
        "cash": "درج النقدية",
        "cod": "درج النقدية",
        "paymob": "بطاقة إئتمان",
        "card": "بطاقة إئتمان",
        "vodafone_cash": "الخزينة",
        "instapay": "الخزينة",
        "bank": "الخزينة",
    },
    "treasury_fallbacks": ["بطاقة إئتمان", "الخزينة", "درج النقدية"],
    "reverse_sync": {
        "enabled": False,
        "mode": "ui_export",
        "interval_seconds": 300,
        "watch_items_stock": True,
        "watch_items_price": False,
        "watch_sales_invoices": True,
        "watch_accounts_balance": False,
        "watch_treasury_moves": False,
        "auto_apply_stock_to_store": False,
        "auto_apply_price_to_store": False,
        "safety_buffer": 0,
        "hide_when_zero": True,
        "echo_suppression_enabled": True,
        "echo_window_seconds": 300,
        "conflict_policy": "sahl_wins",
    },
}


def normalize_api_endpoint(raw_url: str) -> str:
    url = (raw_url or "").strip().rstrip("/")
    if not url:
        return "https://www.joestore-eg.com/api/store"
    if not url.startswith(("http://", "https://")):
        url = "https://" + url
    if not url.endswith("/api/store"):
        url = url + "/api/store"
    return url


def test_connection(raw_url: str, token: str) -> tuple[bool, str]:
    endpoint = normalize_api_endpoint(raw_url)
    tok = (token or "").strip()
    if len(tok) < 16:
        return False, "مفتاح الربط (Agent Token) قصير أو فارغ — انسخه كامل من لوحة تحكم جو ستور."
    payload = json.dumps(
        {"method": "sahlAgentCommandAck", "args": ["__setup_ping__", "done", "ping"]},
        ensure_ascii=False,
    ).encode("utf-8")
    req = urllib.request.Request(
        endpoint,
        data=payload,
        headers={
            "Content-Type": "application/json; charset=utf-8",
            "Accept": "application/json",
            "x-sahl-agent-token": tok,
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=12) as resp:
            raw = resp.read().decode("utf-8", errors="ignore")
            data = json.loads(raw) if raw else {}
            if resp.status == 200 and (data.get("ok") or (isinstance(data.get("result"), dict) and data["result"].get("ok"))):
                return True, f"الاتصال نجح بالموقع ({endpoint}) ✅"
            return True, f"الخادم استجاب (HTTP {resp.status}) ✅"
    except urllib.error.HTTPError as exc:
        if exc.code in (401, 403):
            return False, "مفتاح الربط مرفوض (403) — تأكد إنك نسخت المفتاح الحالي من لوحة إدارة جو ستور."
        return False, f"خطأ من السيرفر: HTTP {exc.code}"
    except Exception as exc:
        return False, f"تعذر الاتصال: {exc}"


def _create_shortcut(lnk_path: Path, target_exe: Path, args: str = "", work_dir: Optional[Path] = None, desc: str = "") -> None:
    wd = str(work_dir or target_exe.parent)
    ps_cmd = (
        "$ws = New-Object -ComObject WScript.Shell; "
        f"$sc = $ws.CreateShortcut('{str(lnk_path).replace(chr(39), chr(39)*2)}'); "
        f"$sc.TargetPath = '{str(target_exe).replace(chr(39), chr(39)*2)}'; "
        f"$sc.Arguments = '{args.replace(chr(39), chr(39)*2)}'; "
        f"$sc.WorkingDirectory = '{wd.replace(chr(39), chr(39)*2)}'; "
        f"$sc.Description = '{desc.replace(chr(39), chr(39)*2)}'; "
        "$sc.Save()"
    )
    subprocess.run(
        ["powershell", "-NoProfile", "-WindowStyle", "Hidden", "-Command", ps_cmd],
        check=False,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )


def _startup_shortcut_path() -> Path:
    appdata = os.environ.get("APPDATA") or str(Path.home() / "AppData" / "Roaming")
    return Path(appdata) / "Microsoft" / "Windows" / "Start Menu" / "Programs" / "Startup" / "JoeStoreSahlAgent.lnk"


def _desktop_shortcut_path() -> Path:
    return Path.home() / "Desktop" / "Joe Store - Sahl Agent.lnk"


def _target_exe_and_args() -> tuple[Path, str]:
    if getattr(sys, "frozen", False):
        return Path(sys.executable).resolve(), ""
    return Path(sys.executable).resolve(), f'"{Path(__file__).resolve().parent / "agent.py"}"'


def set_windows_autostart(
    enabled: bool,
    target_exe: Optional[Path] = None,
    args: Optional[str] = None,
    work_dir: Optional[Path] = None,
) -> Path:
    """Adds or removes the agent shortcut in the current user's Windows Startup folder (no admin needed)."""
    sc_path = _startup_shortcut_path()
    if enabled:
        exe_path, default_args = _target_exe_and_args()
        final_exe = Path(target_exe).resolve() if target_exe else exe_path
        final_args = default_args if args is None else args
        final_wd = Path(work_dir).resolve() if work_dir else final_exe.parent
        sc_path.parent.mkdir(parents=True, exist_ok=True)
        _create_shortcut(sc_path, final_exe, final_args, final_wd, "Joe Store Sahl Desktop Sync Agent")
    elif sc_path.exists():
        sc_path.unlink(missing_ok=True)
    return sc_path


def run_setup_wizard(config_path: Path, existing_cfg: Optional[dict[str, Any]] = None) -> bool:
    """Opens the Arabic setup GUI. Returns True if user saved config and wants to launch now."""
    saved = {"ok": False}
    cfg = dict(DEFAULT_CONFIG_TEMPLATE)
    if existing_cfg:
        cfg.update(existing_cfg)
        if isinstance(existing_cfg.get("reverse_sync"), dict):
            merged_rev = dict(DEFAULT_CONFIG_TEMPLATE["reverse_sync"])
            merged_rev.update(existing_cfg["reverse_sync"])
            cfg["reverse_sync"] = merged_rev

    BG = "#0B1120"
    CARD = "#111A2E"
    INPUT_BG = "#1E293B"
    ACCENT = "#F59E0B"
    FG = "#F8FAFC"
    MUTED = "#94A3B8"
    GREEN = "#10B981"
    RED = "#EF4444"

    root = tk.Tk()
    root.title("إعداد وكيل مزامنة جو ستور ⇄ سهل")
    root.geometry("620x780")
    root.minsize(580, 730)
    root.configure(bg=BG)
    root.resizable(True, True)

    # Center on screen
    root.update_idletasks()
    sw, sh = root.winfo_screenwidth(), root.winfo_screenheight()
    root.geometry(f"+{max(20, (sw - 620) // 2)}+{max(20, (sh - 780) // 2)}")

    header = tk.Frame(root, bg="#0F172A", pady=14, padx=18)
    header.pack(fill="x")
    tk.Label(header, text="⚡ Joe Store ⇄ سهل الحقيقي", font=("Segoe UI", 16, "bold"), fg=ACCENT, bg="#0F172A").pack(anchor="e")
    tk.Label(
        header,
        text="معالج التثبيت والإعداد لأي كمبيوتر أو لابتوب ويندوز — بياناتك تُحفظ محلياً فقط ولا تُدمج داخل ملف البرنامج",
        font=("Segoe UI", 9),
        fg=MUTED,
        bg="#0F172A",
        wraplength=570,
        justify="right",
    ).pack(anchor="e", pady=(4, 0))

    body = tk.Frame(root, bg=CARD, padx=22, pady=16)
    body.pack(fill="both", expand=True, padx=14, pady=12)

    def make_field(label_text: str, default_val: str = "", show: str = "") -> tuple[tk.StringVar, tk.Entry]:
        tk.Label(body, text=label_text, font=("Segoe UI", 10, "bold"), fg=FG, bg=CARD, anchor="e").pack(fill="x", pady=(8, 2))
        var = tk.StringVar(value=default_val)
        ent = tk.Entry(
            body,
            textvariable=var,
            font=("Segoe UI", 10),
            bg=INPUT_BG,
            fg=FG,
            insertbackground=ACCENT,
            relief="flat",
            show=show,
            highlightthickness=1,
            highlightbackground="#334155",
            highlightcolor=ACCENT,
        )
        ent.pack(fill="x", ipady=6)
        return var, ent

    url_var, _ = make_field("رابط موقع جو ستور:", cfg.get("joe_store_url", "https://www.joestore-eg.com/api/store"))

    tok_var, tok_ent = make_field("مفتاح الربط (Agent Token من لوحة الإدارة):", cfg.get("agent_token", ""), show="•")
    tok_row = tk.Frame(body, bg=CARD)
    tok_row.pack(fill="x", pady=(2, 0))
    show_tok = tk.BooleanVar(value=False)

    def _toggle_tok() -> None:
        tok_ent.config(show="" if show_tok.get() else "•")

    tk.Checkbutton(
        tok_row,
        text="إظهار المفتاح",
        variable=show_tok,
        command=_toggle_tok,
        bg=CARD,
        fg=MUTED,
        selectcolor=INPUT_BG,
        activebackground=CARD,
        activeforeground=FG,
        font=("Segoe UI", 9),
    ).pack(side="right")

    def _paste_tok() -> None:
        try:
            tok_var.set(root.clipboard_get().strip())
        except Exception:
            pass

    tk.Button(
        tok_row,
        text="لصق من الحافظة",
        command=_paste_tok,
        bg="#334155",
        fg=FG,
        relief="flat",
        font=("Segoe UI", 8, "bold"),
        padx=8,
        pady=2,
        cursor="hand2",
    ).pack(side="left")

    agent_id_var, _ = make_field("اسم هذا الجهاز (Agent ID):", cfg.get("agent_id", "sahl-laptop-1"))

    tk.Label(body, text="الفرع الذي يعمل عليه هذا الجهاز:", font=("Segoe UI", 10, "bold"), fg=FG, bg=CARD, anchor="e").pack(fill="x", pady=(8, 2))
    branch_var = tk.StringVar(value=str(cfg.get("branch_id") or "retail_main"))
    branch_row = tk.Frame(body, bg=CARD)
    branch_row.pack(fill="x")
    for val, label in (("retail_main", "الفرع الأساسي (قطاعي / أونلاين)"), ("wholesale", "فرع الجملة (جملة وقطاعي)")):
        tk.Radiobutton(
            branch_row,
            text=label,
            value=val,
            variable=branch_var,
            bg=CARD,
            fg=FG,
            selectcolor=INPUT_BG,
            activebackground=CARD,
            activeforeground=ACCENT,
            font=("Segoe UI", 9, "bold"),
        ).pack(side="right", padx=(10, 0))

    tk.Label(body, text="مسار برنامج سهل (Sahl.exe):", font=("Segoe UI", 10, "bold"), fg=FG, bg=CARD, anchor="e").pack(fill="x", pady=(8, 2))
    sahl_row = tk.Frame(body, bg=CARD)
    sahl_row.pack(fill="x")
    sahl_path_var = tk.StringVar(value=cfg.get("sahl_exe_path", r"C:\SAHL\Program\Sahl.exe"))
    sahl_ent = tk.Entry(
        sahl_row,
        textvariable=sahl_path_var,
        font=("Segoe UI", 10),
        bg=INPUT_BG,
        fg=FG,
        insertbackground=ACCENT,
        relief="flat",
        highlightthickness=1,
        highlightbackground="#334155",
        highlightcolor=ACCENT,
    )
    sahl_ent.pack(side="right", fill="x", expand=True, ipady=6)

    def _browse_sahl() -> None:
        p = filedialog.askopenfilename(title="اختر ملف Sahl.exe", filetypes=[("Executable", "*.exe"), ("All files", "*.*")])
        if p:
            sahl_path_var.set(p)

    tk.Button(
        sahl_row,
        text="تصفح...",
        command=_browse_sahl,
        bg="#334155",
        fg=FG,
        relief="flat",
        font=("Segoe UI", 9, "bold"),
        padx=10,
        pady=5,
        cursor="hand2",
    ).pack(side="left", padx=(0, 8))

    sahl_pwd_var, _ = make_field("كلمة مرور سهل (اتركها فارغة للنسخة التجريبية):", cfg.get("sahl_password", ""), show="•")

    # Options checkboxes
    opts_frame = tk.Frame(body, bg=CARD, pady=10)
    opts_frame.pack(fill="x")
    lock_var = tk.BooleanVar(value=bool(cfg.get("lock_user_input", True)))
    rev_var = tk.BooleanVar(value=bool((cfg.get("reverse_sync") or {}).get("enabled", False)))
    startup_default = _startup_shortcut_path().exists() if existing_cfg else True
    startup_var = tk.BooleanVar(value=startup_default)
    auto_sahl_var = tk.BooleanVar(value=bool(cfg.get("auto_launch_sahl", True)))
    desktop_var = tk.BooleanVar(value=True)

    for var, text in (
        (lock_var, "قفل الماوس والكيبورد مؤقتاً أثناء تنفيذ الفاتورة (Ctrl+Alt+Esc للإلغاء الفوري)"),
        (rev_var, "تفعيل المزامنة العكسية (قراءة البضاعة والفواتير من سهل ← جو ستور)"),
        (startup_var, "تشغيل الوكيل تلقائياً مع فتح ويندوز (Startup)"),
        (auto_sahl_var, "تشغيل برنامج سهل وتسجيل الدخول تلقائياً عند فتح الوكيل"),
        (desktop_var, "إنشاء اختصار على سطح المكتب"),
    ):
        tk.Checkbutton(
            opts_frame,
            text=text,
            variable=var,
            bg=CARD,
            fg=FG,
            selectcolor=INPUT_BG,
            activebackground=CARD,
            activeforeground=ACCENT,
            font=("Segoe UI", 9),
            anchor="e",
            justify="right",
        ).pack(fill="x", anchor="e", pady=2)

    status_var = tk.StringVar(value=f"مسار حفظ الإعدادات: {config_path}")
    status_lbl = tk.Label(body, textvariable=status_var, font=("Segoe UI", 9), fg=MUTED, bg=CARD, wraplength=550, justify="right")
    status_lbl.pack(fill="x", pady=(6, 4))

    btns = tk.Frame(root, bg=BG, padx=14, pady=12)
    btns.pack(fill="x")

    def _on_test() -> None:
        status_lbl.config(fg=ACCENT)
        status_var.set("جاري اختبار الاتصال بموقع جو ستور...")

        def worker() -> None:
            ok, msg = test_connection(url_var.get(), tok_var.get())
            root.after(0, lambda: (status_lbl.config(fg=GREEN if ok else RED), status_var.set(msg)))

        threading.Thread(target=worker, daemon=True).start()

    def _on_save() -> None:
        tok = tok_var.get().strip()
        if len(tok) < 16:
            messagebox.showerror("مفتاح الربط ناقص", "من فضلك أدخل مفتاح الربط (Agent Token) الكامل من لوحة إدارة جو ستور → مزامنة سهل → الإعدادات.")
            return
        sahl_exe = sahl_path_var.get().strip() or r"C:\SAHL\Program\Sahl.exe"
        new_cfg = dict(cfg)
        new_cfg["joe_store_url"] = normalize_api_endpoint(url_var.get())
        new_cfg["agent_token"] = tok
        new_cfg["agent_id"] = agent_id_var.get().strip() or "sahl-laptop-1"
        new_cfg["branch_id"] = branch_var.get().strip() or "retail_main"
        new_cfg["sahl_exe_path"] = sahl_exe
        new_cfg["sahl_password"] = sahl_pwd_var.get()
        new_cfg["lock_user_input"] = bool(lock_var.get())
        new_cfg["auto_launch_sahl"] = bool(auto_sahl_var.get())
        rev_cfg = dict(DEFAULT_CONFIG_TEMPLATE["reverse_sync"])
        rev_cfg.update(cfg.get("reverse_sync") or {})
        rev_cfg["enabled"] = bool(rev_var.get())
        new_cfg["reverse_sync"] = rev_cfg

        config_path.parent.mkdir(parents=True, exist_ok=True)
        config_path.write_text(json.dumps(new_cfg, ensure_ascii=False, indent=2), encoding="utf-8")

        try:
            exe_path, extra_args = _target_exe_and_args()
            set_windows_autostart(bool(startup_var.get()), exe_path, extra_args, config_path.parent)
            if desktop_var.get():
                _create_shortcut(_desktop_shortcut_path(), exe_path, extra_args, config_path.parent, "Joe Store Sahl Desktop Sync Agent")
        except Exception:
            pass

        saved["ok"] = True
        root.destroy()

    tk.Button(
        btns,
        text="حفظ وتشغيل الآن",
        command=_on_save,
        bg=ACCENT,
        fg="#000000",
        relief="flat",
        font=("Segoe UI", 10, "bold"),
        padx=18,
        pady=8,
        cursor="hand2",
    ).pack(side="right", padx=(6, 0))
    tk.Button(
        btns,
        text="اختبار الاتصال",
        command=_on_test,
        bg="#1D4ED8",
        fg=FG,
        relief="flat",
        font=("Segoe UI", 10, "bold"),
        padx=14,
        pady=8,
        cursor="hand2",
    ).pack(side="right", padx=6)
    tk.Button(
        btns,
        text="إلغاء",
        command=root.destroy,
        bg="#334155",
        fg=FG,
        relief="flat",
        font=("Segoe UI", 10),
        padx=14,
        pady=8,
        cursor="hand2",
    ).pack(side="left")

    root.mainloop()
    return saved["ok"]


if __name__ == "__main__":
    p = Path(__file__).resolve().parent / "config.json"
    existing = json.loads(p.read_text(encoding="utf-8-sig")) if p.exists() else None
    run_setup_wizard(p, existing)
