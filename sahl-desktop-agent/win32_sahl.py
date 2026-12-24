"""
Zero-dependency Win32 UI Automation driver for Sahl Business Management v17.03 (Delphi VCL / AlphaSkins).
Uses DPI-aware Win32 APIs + SendMessageW(WM_GETTEXT / WM_SETTEXT) + deterministic keyboard transitions.
Supports full lifecycle: closed -> launch -> trial -> login -> tabs -> customers -> invoices -> F11 split -> F9 save.
"""

from __future__ import annotations

import ctypes
import ctypes.wintypes as wt
import logging
import subprocess
import threading
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, List, Optional

from win32_guard import force_focus_window, release_topmost

logger = logging.getLogger("sahl_agent.win32")

user32 = ctypes.WinDLL("user32", use_last_error=True)
kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)

WM_GETTEXT = 0x000D
WM_GETTEXTLENGTH = 0x000E
WM_SETTEXT = 0x000C
WM_CLOSE = 0x0010
WM_KEYDOWN = 0x0100
WM_KEYUP = 0x0101
WM_CHAR = 0x0102
WM_LBUTTONDOWN = 0x0201
WM_LBUTTONUP = 0x0202
WM_MOUSEMOVE = 0x0200

VK_RETURN = 0x0D
VK_ESCAPE = 0x1B
VK_TAB = 0x09
VK_CONTROL = 0x11
VK_HOME = 0x24
VK_DOWN = 0x28
VK_A = 0x41
VK_C = 0x43

WM_COMMAND = 0x0111
CB_GETCOUNT = 0x0146
CB_GETLBTEXT = 0x0148
CB_GETLBTEXTLEN = 0x0149
CB_SETCURSEL = 0x014E
CBN_SELCHANGE = 1

CF_UNICODETEXT = 13
GMEM_MOVEABLE = 0x0002

SW_RESTORE = 9
SW_MAXIMIZE = 3

MOUSEEVENTF_LEFTDOWN = 0x0002
MOUSEEVENTF_LEFTUP = 0x0004


class RECT(ctypes.Structure):
    _fields_ = [
        ("left", ctypes.c_long),
        ("top", ctypes.c_long),
        ("right", ctypes.c_long),
        ("bottom", ctypes.c_long),
    ]


class POINT(ctypes.Structure):
    _fields_ = [
        ("x", ctypes.c_long),
        ("y", ctypes.c_long),
    ]


class LASTINPUTINFO(ctypes.Structure):
    _fields_ = [
        ("cbSize", wt.UINT),
        ("dwTime", wt.DWORD),
    ]


EnumWindowsProc = ctypes.WINFUNCTYPE(wt.BOOL, wt.HWND, wt.LPARAM)

user32.EnumWindows.argtypes = [EnumWindowsProc, wt.LPARAM]
user32.EnumChildWindows.argtypes = [wt.HWND, EnumWindowsProc, wt.LPARAM]
user32.GetParent.argtypes = [wt.HWND]
user32.GetParent.restype = wt.HWND
user32.GetWindowThreadProcessId.argtypes = [wt.HWND, ctypes.POINTER(wt.DWORD)]
user32.GetClassNameW.argtypes = [wt.HWND, wt.LPWSTR, ctypes.c_int]
user32.GetWindowTextW.argtypes = [wt.HWND, wt.LPWSTR, ctypes.c_int]
user32.IsWindowVisible.argtypes = [wt.HWND]
user32.IsWindowEnabled.argtypes = [wt.HWND]
user32.IsWindow.argtypes = [wt.HWND]
user32.GetWindowRect.argtypes = [wt.HWND, ctypes.POINTER(RECT)]
user32.ScreenToClient.argtypes = [wt.HWND, ctypes.POINTER(POINT)]
user32.WindowFromPoint.argtypes = [POINT]
user32.WindowFromPoint.restype = wt.HWND
user32.GetDlgCtrlID.argtypes = [wt.HWND]
user32.GetDlgCtrlID.restype = ctypes.c_int
user32.GetAncestor.argtypes = [wt.HWND, wt.UINT]
user32.GetAncestor.restype = wt.HWND
user32.SendMessageW.argtypes = [wt.HWND, wt.UINT, wt.WPARAM, wt.LPARAM]
user32.SendMessageW.restype = wt.LPARAM
user32.PostMessageW.argtypes = [wt.HWND, wt.UINT, wt.WPARAM, wt.LPARAM]
user32.SetForegroundWindow.argtypes = [wt.HWND]
user32.ShowWindow.argtypes = [wt.HWND, ctypes.c_int]
user32.SetCursorPos.argtypes = [ctypes.c_int, ctypes.c_int]
user32.mouse_event.argtypes = [wt.DWORD, wt.DWORD, wt.DWORD, wt.DWORD, ctypes.c_size_t]
user32.GetLastInputInfo.argtypes = [ctypes.POINTER(LASTINPUTINFO)]
user32.GetForegroundWindow.restype = wt.HWND
user32.OpenClipboard.argtypes = [wt.HWND]
user32.CloseClipboard.restype = wt.BOOL
user32.EmptyClipboard.restype = wt.BOOL
user32.GetClipboardData.argtypes = [wt.UINT]
user32.GetClipboardData.restype = ctypes.c_void_p
user32.SetClipboardData.argtypes = [wt.UINT, ctypes.c_void_p]
user32.SetClipboardData.restype = ctypes.c_void_p
user32.keybd_event.argtypes = [wt.BYTE, wt.BYTE, wt.DWORD, ctypes.c_size_t]
kernel32.GetTickCount.restype = wt.DWORD
kernel32.GlobalAlloc.argtypes = [wt.UINT, ctypes.c_size_t]
kernel32.GlobalAlloc.restype = ctypes.c_void_p
kernel32.GlobalLock.argtypes = [ctypes.c_void_p]
kernel32.GlobalLock.restype = ctypes.c_void_p
kernel32.GlobalUnlock.argtypes = [ctypes.c_void_p]


def get_clipboard_text() -> str:
    for _ in range(5):
        if user32.OpenClipboard(None):
            try:
                h = user32.GetClipboardData(CF_UNICODETEXT)
                if not h:
                    return ""
                ptr = kernel32.GlobalLock(h)
                if not ptr:
                    return ""
                try:
                    return ctypes.wstring_at(ptr)
                finally:
                    kernel32.GlobalUnlock(h)
            finally:
                user32.CloseClipboard()
        time.sleep(0.05)
    return ""


def set_clipboard_text(text: str) -> None:
    encoded = (text or "").encode("utf-16-le") + b"\x00\x00"
    for _ in range(5):
        if user32.OpenClipboard(None):
            try:
                user32.EmptyClipboard()
                if text:
                    h = kernel32.GlobalAlloc(GMEM_MOVEABLE, len(encoded))
                    if h:
                        ptr = kernel32.GlobalLock(h)
                        if ptr:
                            ctypes.memmove(ptr, encoded, len(encoded))
                            kernel32.GlobalUnlock(h)
                            user32.SetClipboardData(CF_UNICODETEXT, h)
                return
            finally:
                user32.CloseClipboard()
        time.sleep(0.05)


def send_ctrl_key(vk: int) -> None:
    user32.keybd_event(VK_CONTROL, 0, 0, 0)
    time.sleep(0.03)
    user32.keybd_event(vk, 0, 0, 0)
    time.sleep(0.04)
    user32.keybd_event(vk, 0, 2, 0)
    time.sleep(0.03)
    user32.keybd_event(VK_CONTROL, 0, 2, 0)

try:
    user32.SetProcessDPIAware()
except Exception:
    pass


def get_idle_seconds() -> float:
    lii = LASTINPUTINFO()
    lii.cbSize = ctypes.sizeof(LASTINPUTINFO)
    if not user32.GetLastInputInfo(ctypes.byref(lii)):
        return 0.0
    elapsed_ms = (kernel32.GetTickCount() - lii.dwTime) & 0xFFFFFFFF
    return elapsed_ms / 1000.0


def get_class(hwnd: int) -> str:
    buf = ctypes.create_unicode_buffer(256)
    user32.GetClassNameW(hwnd, buf, 256)
    return buf.value


def get_text(hwnd: int) -> str:
    length = user32.SendMessageW(hwnd, WM_GETTEXTLENGTH, 0, 0)
    if length <= 0:
        buf = ctypes.create_unicode_buffer(256)
        user32.GetWindowTextW(hwnd, buf, 256)
        return buf.value
    buf = ctypes.create_unicode_buffer(length + 2)
    user32.SendMessageW(hwnd, WM_GETTEXT, length + 1, ctypes.addressof(buf))
    return buf.value


def set_text(hwnd: int, text: str) -> None:
    buf = ctypes.create_unicode_buffer(str(text))
    user32.SendMessageW(hwnd, WM_SETTEXT, 0, ctypes.addressof(buf))


def get_rect(hwnd: int) -> RECT:
    r = RECT()
    user32.GetWindowRect(hwnd, ctypes.byref(r))
    return r


def is_visible(hwnd: int) -> bool:
    return bool(user32.IsWindowVisible(hwnd))


def is_enabled(hwnd: int) -> bool:
    return bool(user32.IsWindowEnabled(hwnd))


def is_window(hwnd: int) -> bool:
    return bool(hwnd) and bool(user32.IsWindow(hwnd))


def is_same_window_tree(hwnd: int, root_hwnd: int) -> bool:
    if not hwnd or not root_hwnd:
        return False
    if hwnd == root_hwnd:
        return True
    GA_ROOT = 2
    return user32.GetAncestor(hwnd, GA_ROOT) == root_hwnd


def post_click_screen(target: int, sx: int, sy: int) -> None:
    """Sends hover + click directly to target HWND at screen coordinates without moving the cursor."""
    check_abort()
    pt = POINT(int(sx), int(sy))
    user32.ScreenToClient(target, ctypes.byref(pt))
    lparam = ((pt.y & 0xFFFF) << 16) | (pt.x & 0xFFFF)
    user32.PostMessageW(target, WM_MOUSEMOVE, 0, lparam)
    time.sleep(0.03)
    user32.PostMessageW(target, WM_LBUTTONDOWN, 1, lparam)
    time.sleep(0.04)
    user32.PostMessageW(target, WM_LBUTTONUP, 0, lparam)


def normalize_label(text: str) -> str:
    return " ".join(str(text or "").replace("&", "").split()).strip()


def get_pid(hwnd: int) -> int:
    pid = wt.DWORD(0)
    user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    return pid.value


def enum_top_windows(pid: Optional[int] = None, visible_only: bool = True) -> List[int]:
    out: List[int] = []

    def cb(hwnd: int, _lparam: int) -> bool:
        if visible_only and not is_visible(hwnd):
            return True
        if pid is not None and get_pid(hwnd) != pid:
            return True
        out.append(hwnd)
        return True

    user32.EnumWindows(EnumWindowsProc(cb), 0)
    return out


def enum_children(parent: int) -> List[int]:
    out: List[int] = []

    def cb(hwnd: int, _lparam: int) -> bool:
        out.append(hwnd)
        return True

    user32.EnumChildWindows(parent, EnumWindowsProc(cb), 0)
    return out


def real_click_point(x: int, y: int) -> None:
    check_abort()
    user32.SetCursorPos(int(x), int(y))
    _smart_sleep(0.05)
    check_abort()
    user32.mouse_event(MOUSEEVENTF_LEFTDOWN, 0, 0, 0, 0)
    time.sleep(0.06)
    user32.mouse_event(MOUSEEVENTF_LEFTUP, 0, 0, 0, 0)


def real_click(hwnd: int) -> None:
    check_abort()
    if not hwnd or not is_window(hwnd) or not is_visible(hwnd):
        return
    r = get_rect(hwnd)
    if r.right <= r.left or r.bottom <= r.top or r.left < -10000 or r.top < -10000:
        return
    real_click_point((r.left + r.right) // 2, (r.top + r.bottom) // 2)


def post_click(hwnd: int) -> None:
    check_abort()
    r = get_rect(hwnd)
    cx = (r.right - r.left) // 2
    cy = (r.bottom - r.top) // 2
    lparam = (cy << 16) | (cx & 0xFFFF)
    user32.PostMessageW(hwnd, WM_LBUTTONDOWN, 1, lparam)
    time.sleep(0.06)
    user32.PostMessageW(hwnd, WM_LBUTTONUP, 0, lparam)


def press_key(hwnd: int, vk: int, delay: float = 0.05) -> None:
    check_abort()
    user32.PostMessageW(hwnd, WM_KEYDOWN, vk, 0)
    time.sleep(delay)
    user32.PostMessageW(hwnd, WM_KEYUP, vk, 0)


def type_unicode(hwnd: int, text: str, delay: float = 0.015) -> None:
    for ch in text:
        check_abort()
        user32.PostMessageW(hwnd, WM_CHAR, ord(ch), 0)
        time.sleep(delay)


_ACTIVE_ABORT_EVENT: Optional[threading.Event] = None


def set_active_abort_event(ev: Optional[threading.Event]) -> None:
    """Attaches the active InputLockGuard abort Event so low-level UI calls stop immediately on Ctrl+Alt+Esc."""
    global _ACTIVE_ABORT_EVENT
    _ACTIVE_ABORT_EVENT = ev


def check_abort() -> None:
    ev = _ACTIVE_ABORT_EVENT
    if ev is not None and ev.is_set():
        raise SahlAbortedError("تم إيقاف المهمة فوراً بواسطة المستخدم (Ctrl+Alt+Esc).")


def _smart_sleep(seconds: float) -> None:
    end = time.time() + max(0.0, float(seconds))
    while True:
        check_abort()
        remaining = end - time.time()
        if remaining <= 0:
            return
        time.sleep(min(0.05, remaining))


def wait_until(fn: Callable[[], bool], timeout: float = 5.0, interval: float = 0.12) -> bool:
    deadline = time.time() + timeout
    while time.time() < deadline:
        check_abort()
        if fn():
            return True
        _smart_sleep(min(interval, max(0.01, deadline - time.time())))
    return False


def format_num(val: float) -> str:
    if abs(val - round(val)) < 1e-6:
        return str(int(round(val)))
    return f"{val:.2f}".rstrip("0").rstrip(".")


def parse_num(text: str) -> float:
    cleaned = (
        text.strip()
        .replace(",", "")
        .replace(" ", "")
        .translate(str.maketrans("٠١٢٣٤٥٦٧٨٩٫", "0123456789."))
    )
    try:
        return float(cleaned)
    except ValueError:
        return 0.0


class SahlError(RuntimeError):
    pass


class SahlAbortedError(SahlError):
    pass


class SahlLoginRequiredError(SahlError):
    pass


class SahlNotRunningError(SahlError):
    pass


@dataclass
class SahlInvoiceResult:
    invoice_number: str
    account_name: str
    total_amount: float
    paid_amount: float
    remaining_amount: float
    treasury_used: str


TAB_MAP = {
    "home": ("TStartForm", "", -1),
    "sale": ("TInvoiceForm", "$0067C100", 0),
    "sales_return": ("TInvoiceForm", "$006DA800", 0),
    "purchase": ("TInvoiceForm", "$002E43D8", 0),
    "purchase_return": ("TInvoiceForm", "$00523398", 0),
    "stock_adjust": ("TInvoiceForm", "$009AC302", 0),
    "stocktake": ("TInvoiceForm", "$00908002", 0),
    "items": ("TItemsForm", "$0068BB31", 0),
    "accounts": ("TAccountsForm", "$0068BB31", 1),
    "treasury": ("TMoneyForm", "$0068BB31", 2),
    "invoices": ("TInvoicesForm", "$0068BB31", 3),
    "reports": ("TReportsForm", "$0068BB31", 4),
}

INVOICE_TYPE_TITLES = {
    "sale": ("بيع", "$0067C100"),
    "sales_return": ("مرتجع بيع", "$006DA800"),
    "purchase": ("شراء", "$002E43D8"),
    "purchase_return": ("مرتجع شراء", "$00523398"),
    "stock_adjust": ("تسوية مخزن", "$009AC302"),
    "stocktake": ("جرد مخزن", "$00908002"),
}

NON_DIALOG_CLASSES = {
    "TMainForm",
    "TApplication",
    "TLicenseTrialForm",
    "TLoginForm",
    "TPopupWaitForm",
    "TPopupFloatMessage1Form",
    "TPreviewFormEh",
    "TPUtilWindow",
    "IME",
    "MSCTFIME UI",
    "GDI+ Hook Window Class",
    "ComboLBox",
    "Tooltips_class32",
    "TPopupDataList",
    "TDBLookupListBox",
    "TPopupListbox",
}

DIALOG_TITLE_HINTS = ("تأكيد", "تنبيه", "تحذير", "خطأ", "ملاحظة", "رسالة")
DIALOG_BUTTON_CLASSES = ("TsBitBtn", "TButton", "Button")


class SahlController:
    def __init__(
        self,
        treasury_map: Optional[dict[str, str]] = None,
        treasury_fallbacks: Optional[List[str]] = None,
        default_online_customer: str = "عميل أونلاين Joe Store",
        save_without_print: bool = True,
        sahl_exe_path: str = r"C:\SAHL\Program\Sahl.exe",
        sahl_user: str = "مدير النظام",
        sahl_password: str = "",
    ):
        self.treasury_map = {k.lower(): v for k, v in (treasury_map or {}).items()}
        self.treasury_fallbacks = treasury_fallbacks or ["بطاقة إئتمان", "الخزينة", "درج النقدية"]
        self.default_online_customer = default_online_customer
        self.save_without_print = save_without_print
        self.sahl_exe_path = sahl_exe_path
        self.sahl_user = sahl_user
        self.sahl_password = sahl_password
        self._last_main_hwnd: Optional[int] = None
        self.last_discovered_accounts: List[str] = []

    def get_sahl_state(self) -> dict:
        """Non-throwing inspection of Sahl desktop state: closed | trial | login | running."""
        for hwnd in enum_top_windows(visible_only=True):
            cls = get_class(hwnd)
            txt = get_text(hwnd)
            if cls == "TMainForm" and "سهل" in txt:
                tabs = []
                for ch in enum_children(hwnd):
                    c = get_class(ch)
                    if c.endswith("Form"):
                        tabs.append({"cls": c, "title": get_text(ch), "active": is_visible(ch)})
                return {"state": "running", "pid": get_pid(hwnd), "hwnd": hwnd, "title": txt, "tabs": tabs}
            if cls == "TLicenseTrialForm" and "سهل" in txt:
                return {"state": "trial", "pid": get_pid(hwnd), "hwnd": hwnd, "title": txt, "tabs": []}
            if cls == "TLoginForm" and "سهل" in txt:
                return {"state": "login", "pid": get_pid(hwnd), "hwnd": hwnd, "title": txt, "tabs": []}
        return {"state": "closed", "pid": None, "hwnd": None, "title": "", "tabs": []}

    def find_main_window(self) -> tuple[int, int]:
        st = self.get_sahl_state()
        if st["state"] == "running":
            self._last_main_hwnd = st["hwnd"]
            return st["pid"], st["hwnd"]
        if st["state"] == "login":
            raise SahlLoginRequiredError("سهل متوقف على شاشة الدخول (TLoginForm).")
        if st["state"] == "trial":
            raise SahlLoginRequiredError("سهل متوقف على شاشة النسخة التجريبية (TLicenseTrialForm).")
        raise SahlNotRunningError("برنامج سهل غير مفتوح حالياً.")

    def launch_sahl_if_needed(self, exe_path: Optional[str] = None, wait_seconds: float = 20.0) -> dict:
        st = self.get_sahl_state()
        if st["state"] != "closed":
            return st

        target = Path(exe_path or self.sahl_exe_path)
        if not target.exists():
            raise SahlError(f"ملف سهل غير موجود في المسار: {target}")

        logger.info("Launching Sahl: %s", target)
        creation_flags = getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
        subprocess.Popen([str(target)], cwd=str(target.parent), creationflags=creation_flags)

        ok = wait_until(lambda: self.get_sahl_state()["state"] != "closed", timeout=wait_seconds, interval=0.5)
        if not ok:
            raise SahlError(f"تم تشغيل {target} لكن لم تظهر نافذة سهل خلال {wait_seconds} ثانية.")
        time.sleep(1.0)
        return self.get_sahl_state()

    def click_trial_button(self, timeout: float = 10.0) -> dict:
        st = self.get_sahl_state()
        if st["state"] != "trial":
            return st

        hwnd = st["hwnd"]
        btn = next(
            (c for c in enum_children(hwnd) if get_class(c) == "TsBitBtn" and "تجربة سهل" in get_text(c)),
            None,
        )
        if not btn:
            raise SahlError("لم يتم العثور على زر 'تجربة سهل'.")

        logger.info("Clicking 'تجربة سهل' button...")
        user32.SetForegroundWindow(hwnd)
        time.sleep(0.25)
        real_click(btn)

        ok = wait_until(lambda: self.get_sahl_state()["state"] in ("running", "login"), timeout=timeout, interval=0.4)
        if not ok:
            post_click(btn)
            wait_until(lambda: self.get_sahl_state()["state"] in ("running", "login"), timeout=timeout, interval=0.4)
        time.sleep(0.8)
        return self.get_sahl_state()

    def login_sahl(self, username: Optional[str] = None, password: Optional[str] = None, timeout: float = 12.0) -> dict:
        st = self.get_sahl_state()
        if st["state"] == "running":
            return st
        if st["state"] == "trial":
            st = self.click_trial_button()
            if st["state"] == "running":
                return st
        if st["state"] != "login":
            raise SahlError(f"لا يمكن تسجيل الدخول لأن حالة سهل هي: {st['state']}")

        hwnd = st["hwnd"]
        user32.SetForegroundWindow(hwnd)
        time.sleep(0.2)

        pwd = self.sahl_password if password is None else password
        kids = enum_children(hwnd)

        # If a password was explicitly provided in local config/UI, type it into TEdit
        if pwd:
            pwd_edit = next((c for c in kids if is_visible(c) and get_class(c) == "TEdit"), None)
            if pwd_edit:
                real_click(pwd_edit)
                time.sleep(0.1)
                set_text(pwd_edit, pwd)
                time.sleep(0.1)

        login_btn = next(
            (c for c in kids if is_visible(c) and get_class(c) == "TsBitBtn" and "دخول النظام" in get_text(c)),
            None,
        )
        if not login_btn:
            raise SahlError("لم يتم العثور على زر 'دخول النظام' في شاشة الدخول.")

        _ = username  # User list defaults to مدير النظام on Sahl trial; clicking enters cleanly
        logger.info("Submitting login via 'دخول النظام' (password_set=%s)...", bool(pwd))
        real_click(login_btn)

        ok = wait_until(lambda: self.get_sahl_state()["state"] == "running", timeout=timeout, interval=0.4)
        if not ok:
            msgs = self.dismiss_dialogs(st["pid"], accept=True, timeout=0.6)
            detail = f" ({'; '.join(msgs)})" if msgs else ""
            raise SahlLoginRequiredError(
                f"فشل الدخول التلقائي من TLoginForm{detail} — تأكد من كلمة مرور المستخدم في الإعدادات أو سجّل الدخول يدوياً."
            )
        time.sleep(0.8)
        return self.get_sahl_state()

    def focus_main_window(self, hwnd: int, make_topmost: bool = True) -> bool:
        return force_focus_window(hwnd, make_topmost=make_topmost, retries=4)

    def release_main_topmost(self, hwnd: int) -> None:
        release_topmost(hwnd)

    def assert_foreground(self, hwnd: int) -> None:
        if user32.GetForegroundWindow() != hwnd:
            force_focus_window(hwnd, make_topmost=True, retries=3)

    def read_grid_rows(self, form_hwnd: int, min_width: int = 400, timeout: float = 1.5, pick: str = "largest") -> List[dict[str, str]]:
        """
        Copies a visible TDBGridEh inside form_hwnd via Ctrl+A -> Ctrl+C, restoring clipboard.
        pick='top' reads the master invoices grid; pick='bottom' reads the line-items detail grid.
        """
        grids = []
        for ch in enum_children(form_hwnd):
            if is_visible(ch) and get_class(ch) == "TDBGridEh":
                r = get_rect(ch)
                w = r.right - r.left
                if w >= min_width:
                    grids.append((w, r.top, ch))
        if not grids:
            raise SahlError("لم يتم العثور على جدول بيانات (TDBGridEh) ظاهر في هذه الشاشة.")
        if pick == "bottom":
            if len(grids) < 2:
                return []
            grids.sort(key=lambda t: (-t[1], -t[0]))
        elif pick == "top":
            grids.sort(key=lambda t: (t[1], -t[0]))
        else:
            grids.sort(key=lambda t: (-t[0], t[1]))
        grid_hwnd = grids[0][2]

        prev_clip = get_clipboard_text()
        try:
            set_clipboard_text("")
            real_click(grid_hwnd)
            time.sleep(0.18)
            send_ctrl_key(VK_A)
            time.sleep(0.22)
            send_ctrl_key(VK_C)
            wait_until(lambda: bool(get_clipboard_text().strip()), timeout=timeout, interval=0.1)
            raw = get_clipboard_text()
        finally:
            try:
                set_clipboard_text(prev_clip)
            except Exception:
                pass

        lines = [ln for ln in raw.splitlines() if ln.strip()]
        if len(lines) < 2:
            return []
        headers = [h.strip() for h in lines[0].split("\t")]
        rows: List[dict[str, str]] = []
        for ln in lines[1:]:
            cols = ln.split("\t")
            row = {headers[i]: (cols[i].strip() if i < len(cols) else "") for i in range(len(headers)) if headers[i]}
            if any(v for v in row.values()):
                rows.append(row)
        return rows

    def set_invoices_period(self, inv_list_form: int, period_label: str = "الكل") -> bool:
        """Selects the period filter (e.g. 'الكل' or 'اليوم') on TInvoicesForm's top-right TComboBox."""
        fr = get_rect(inv_list_form)
        combos = []
        for c in enum_children(inv_list_form):
            if is_visible(c) and get_class(c) == "TComboBox":
                r = get_rect(c)
                if r.top < fr.top + 185:
                    combos.append((r.top, -r.left, c))
        if not combos:
            return False
        combos.sort()
        combo = combos[0][2]
        if get_text(combo).strip() == period_label:
            return True
        cnt = user32.SendMessageW(combo, CB_GETCOUNT, 0, 0)
        target_idx = -1
        for i in range(cnt):
            ln = user32.SendMessageW(combo, CB_GETLBTEXTLEN, i, 0)
            if ln > 0:
                buf = ctypes.create_unicode_buffer(ln + 2)
                user32.SendMessageW(combo, CB_GETLBTEXT, i, ctypes.addressof(buf))
                if buf.value.strip() == period_label:
                    target_idx = i
                    break
        if target_idx < 0:
            return False
        user32.SendMessageW(combo, CB_SETCURSEL, target_idx, 0)
        parent = user32.GetParent(combo)
        ctrl_id = user32.GetDlgCtrlID(combo)
        if parent:
            user32.PostMessageW(parent, WM_COMMAND, (CBN_SELCHANGE << 16) | (ctrl_id & 0xFFFF), combo)
        time.sleep(0.25)
        return True

    def read_items_grid(self) -> List[dict[str, str]]:
        _pid, mh = self.find_main_window()
        self.focus_main_window(mh, make_topmost=True)
        form = self.open_tab(mh, "items")
        refresh = next((c for c in enum_children(form) if is_visible(c) and get_class(c) == "TsBitBtn" and "تحديث" in get_text(c)), None)
        if refresh:
            real_click(refresh)
            time.sleep(0.75)
        return self.read_grid_rows(form, pick="largest")

    def read_invoices_grid(self, period: Optional[str] = None) -> List[dict[str, str]]:
        _pid, mh = self.find_main_window()
        self.focus_main_window(mh, make_topmost=True)
        form = self.open_tab(mh, "invoices")
        if period:
            self.set_invoices_period(form, period)
        show_btn = next((c for c in enum_children(form) if is_visible(c) and get_class(c) == "TsBitBtn" and "عرض الفواتير" in get_text(c)), None)
        if show_btn:
            real_click(show_btn)
            time.sleep(0.8)
        # pick='top' reads the master invoices grid (NOT the bottom items sub-grid!)
        return self.read_grid_rows(form, pick="top")

    def read_invoice_detail_lines(
        self,
        invoice_number: str,
        row_idx: Optional[int] = None,
    ) -> List[dict[str, str]]:
        """
        Selects a specific invoice row in TInvoicesForm's top master grid and copies the
        bottom detail TDBGridEh (line items: barcode, code, name, qty, price, total).
        Used only for internal inter-branch transfer invoices (e.g. 'حساب الشيخ').
        """
        target_no = str(invoice_number or "").strip()
        if not target_no:
            return []
        _pid, mh = self.find_main_window()
        self.focus_main_window(mh, make_topmost=True)
        ivf = self.open_tab(mh, "invoices")

        grids = sorted(
            [(get_rect(c).top, c) for c in enum_children(ivf) if is_visible(c) and get_class(c) == "TDBGridEh"],
            key=lambda t: t[0],
        )
        if len(grids) < 2:
            return []
        top_grid = grids[0][1]

        if row_idx is None:
            rows = self.read_grid_rows(ivf, pick="top")
            data_rows = [r for r in rows if any(ch.isdigit() for ch in str(r.get("رقم الفاتورة") or ""))]
            row_idx = next(
                (i for i, r in enumerate(data_rows) if str(r.get("رقم الفاتورة") or "").strip() == target_no),
                -1,
            )
        if row_idx < 0:
            return []

        gr = get_rect(top_grid)
        real_click_point((gr.left + gr.right) // 2, gr.top + 48)
        time.sleep(0.12)
        send_ctrl_key(VK_HOME)
        time.sleep(0.15)
        for _ in range(row_idx):
            press_key(top_grid, VK_DOWN, delay=0.03)
            time.sleep(0.05)
        time.sleep(0.35)
        return self.read_grid_rows(ivf, pick="bottom", timeout=1.2)

    def read_accounts_grid(self) -> List[dict[str, str]]:
        _pid, mh = self.find_main_window()
        self.focus_main_window(mh, make_topmost=True)
        form = self.open_tab(mh, "accounts")
        refresh = next((c for c in enum_children(form) if is_visible(c) and get_class(c) == "TsBitBtn" and "تحديث" in get_text(c)), None)
        if refresh:
            real_click(refresh)
            time.sleep(0.65)
        return self.read_grid_rows(form)

    def read_treasury_grid(self) -> List[dict[str, str]]:
        _pid, mh = self.find_main_window()
        self.focus_main_window(mh, make_topmost=True)
        form = self.open_tab(mh, "treasury")
        show_btn = next((c for c in enum_children(form) if is_visible(c) and get_class(c) == "TsBitBtn" and "عرض التقرير" in get_text(c)), None)
        if show_btn:
            real_click(show_btn)
            time.sleep(0.7)
        return self.read_grid_rows(form)

    def _wait_for_wait_form_gone(self, pid: int, timeout: float = 4.0) -> None:
        deadline = time.time() + timeout
        while time.time() < deadline:
            waiting = any(
                get_class(h) == "TPopupWaitForm" and is_visible(h)
                for h in enum_top_windows(pid=pid, visible_only=True)
            )
            if not waiting:
                return
            time.sleep(0.15)

    def _find_visible_dialogs(self, pid: int, main_hwnd: Optional[int] = None) -> List[int]:
        mh = main_hwnd if main_hwnd is not None else self._last_main_hwnd
        main_disabled = bool(mh and is_window(mh) and not is_enabled(mh))
        dialogs: List[int] = []
        for hwnd in enum_top_windows(pid=pid, visible_only=True):
            cls = get_class(hwnd)
            if cls in NON_DIALOG_CLASSES:
                continue
            title = get_text(hwnd).strip()
            kids = enum_children(hwnd)
            has_btns = any(is_visible(k) and get_class(k) in DIALOG_BUTTON_CLASSES for k in kids)
            is_known_popup = (
                cls in ("TPopupConfirmForm", "TMessageForm", "#32770")
                or cls.startswith("TPopup")
                or any(tok in cls for tok in ("Confirm", "Message", "Dialog", "Warning", "Alert", "Error"))
                or any(hint in title for hint in DIALOG_TITLE_HINTS)
                or (main_disabled and has_btns)
            )
            if is_known_popup and (has_btns or cls in ("TPopupConfirmForm", "TMessageForm", "#32770")):
                dialogs.append(hwnd)
        return dialogs

    def _pick_dialog_button(
        self,
        kids: List[int],
        accept: bool = True,
        prefer_buttons: Optional[tuple[str, ...]] = None,
    ) -> Optional[int]:
        btns: List[tuple[str, int]] = []
        for k in kids:
            if is_visible(k) and is_enabled(k) and get_class(k) in DIALOG_BUTTON_CLASSES:
                btns.append((normalize_label(get_text(k)), k))
        if not btns:
            return None
        priorities = prefer_buttons or (
            ("نعم", "موافق", "OK", "Yes", "حفظ", "استمرار")
            if accept
            else ("لا", "تراجع", "إلغاء", "الغاء", "No", "Cancel", "إغلاق")
        )
        for want in priorities:
            want_norm = normalize_label(want)
            for label, hwnd in btns:
                if label == want_norm:
                    return hwnd
        for want in priorities:
            want_norm = normalize_label(want)
            for label, hwnd in btns:
                if want_norm and want_norm in label:
                    return hwnd
        if len(btns) == 1:
            return btns[0][1]
        return None

    def dismiss_dialogs(
        self,
        pid: int,
        accept: bool = True,
        timeout: float = 0.8,
        prefer_buttons: Optional[tuple[str, ...]] = None,
        main_hwnd: Optional[int] = None,
    ) -> List[str]:
        messages: List[str] = []
        deadline = time.time() + timeout
        while time.time() < deadline:
            check_abort()
            dialogs = self._find_visible_dialogs(pid, main_hwnd=main_hwnd)
            if not dialogs:
                break
            for hwnd in dialogs:
                cls = get_class(hwnd)
                kids = enum_children(hwnd)
                msg_parts = []
                for k in kids:
                    kc = get_class(k)
                    kt = get_text(k).strip()
                    if kc in ("TLabel", "Static") and kt:
                        msg_parts.append(kt)
                btn_labels = [normalize_label(get_text(k)) for k in kids if is_visible(k) and get_class(k) in DIALOG_BUTTON_CLASSES]
                joined = " | ".join(msg_parts) or get_text(hwnd).strip()
                btn_target = self._pick_dialog_button(kids, accept=accept, prefer_buttons=prefer_buttons)
                btn_text = normalize_label(get_text(btn_target)) if btn_target else ""
                messages.append(f"{joined} [{', '.join(b for b in btn_labels if b)}]" + (f" -> {btn_text}" if btn_text else ""))
                logger.info("Sahl dialog [%s]: %s (buttons=%s -> click=%s)", cls, joined, btn_labels, btn_text or "key")
                try:
                    user32.SetForegroundWindow(hwnd)
                except Exception:
                    pass
                time.sleep(0.08)
                if btn_target:
                    real_click(btn_target)
                    closed = wait_until(lambda h=hwnd: not is_window(h) or not is_visible(h), timeout=1.0, interval=0.08)
                    if not closed and is_window(btn_target):
                        post_click(btn_target)
                        closed = wait_until(lambda h=hwnd: not is_window(h) or not is_visible(h), timeout=0.6, interval=0.08)
                    if not closed and is_window(hwnd):
                        press_key(hwnd, VK_RETURN if accept else VK_ESCAPE)
                        wait_until(lambda h=hwnd: not is_window(h) or not is_visible(h), timeout=0.5, interval=0.08)
                else:
                    press_key(hwnd, VK_RETURN if accept else VK_ESCAPE)
                    wait_until(lambda h=hwnd: not is_window(h) or not is_visible(h), timeout=0.6, interval=0.08)
                time.sleep(0.2)
        return messages

    def dismiss_blocking_popups(self, pid: int, main_hwnd: Optional[int] = None, timeout: float = 1.5) -> List[str]:
        """Safely clears any stuck modal popup (like TPopupConfirmForm) without confirming destructive actions."""
        self._wait_for_wait_form_gone(pid, timeout=3.0)
        return self.dismiss_dialogs(
            pid,
            accept=False,
            timeout=timeout,
            prefer_buttons=("لا", "تراجع", "إلغاء", "الغاء", "موافق", "OK", "إغلاق"),
            main_hwnd=main_hwnd,
        )

    def _find_form(self, main_hwnd: int, cls_name: str) -> Optional[int]:
        for ch in enum_children(main_hwnd):
            if get_class(ch) == cls_name:
                return ch
        return None

    def _get_main_tabs_bar(self, main_hwnd: int) -> Optional[int]:
        """
        Returns TMainForm's own top-level TChromeTabs bar.
        Crucial: enum_children() is recursive, so when TInvoicesForm or TItemsForm is active,
        it returns their INNER sub-tab bars (e.g. 'بحث عام | بحث متقدم') before the main bar!
        """
        direct: List[tuple[int, int]] = []
        fallback: List[tuple[int, int]] = []
        for c in enum_children(main_hwnd):
            if not is_visible(c) or get_class(c) != "TChromeTabs":
                continue
            r = get_rect(c)
            if (r.right - r.left) < 200 or (r.bottom - r.top) < 20 or r.left < -10000:
                continue
            if user32.GetParent(c) == main_hwnd:
                direct.append((r.top, c))
            else:
                fallback.append((r.top, c))
        pool = direct or fallback
        if not pool:
            return None
        pool.sort(key=lambda t: t[0])
        return pool[0][1]

    def _click_tab_bar_point(self, tabs: int, main_hwnd: int, x: int, y: int) -> None:
        """Clicks a tab on TChromeTabs safely without drifting/dragging or hitting Chrome."""
        post_click_screen(tabs, x, y)
        time.sleep(0.08)
        hit = user32.WindowFromPoint(POINT(int(x), int(y)))
        if is_same_window_tree(hit, main_hwnd) and get_class(hit) == "TChromeTabs":
            return
        # Re-assert foreground only if occluded
        force_focus_window(main_hwnd, make_topmost=True, retries=2)
        post_click_screen(tabs, x, y)

    def _ensure_ready_for_navigation(self, main_hwnd: int) -> int:
        self._last_main_hwnd = main_hwnd
        pid = get_pid(main_hwnd)
        self.dismiss_blocking_popups(pid, main_hwnd=main_hwnd, timeout=1.2)
        force_focus_window(main_hwnd, make_topmost=True, retries=3)
        return pid

    def _switch_to_home_tab(self, main_hwnd: int) -> int:
        pid = self._ensure_ready_for_navigation(main_hwnd)
        start_form = self._find_form(main_hwnd, "TStartForm")
        if start_form and is_visible(start_form):
            return start_form
        tabs = self._get_main_tabs_bar(main_hwnd)
        if not tabs:
            raise SahlError("لم يتم العثور على شريط التبويبات الرئيسي TChromeTabs.")
        tr = get_rect(tabs)
        # Click along the bottom strip of TChromeTabs so we never hit a tab's 'x' close button
        safe_ys = [tr.bottom - 8, tr.bottom - 14]

        # 1. Fast path: common pinned right-side positions for 'ابدأ مع سهل'
        for x in (tr.right - 120, tr.right - 65, tr.right - 190):
            for y in safe_ys[:1]:
                self._click_tab_bar_point(tabs, main_hwnd, x, y)
                ok = wait_until(
                    lambda: (f := self._find_form(main_hwnd, "TStartForm")) is not None and is_visible(f),
                    timeout=0.7,
                    interval=0.08,
                )
                if ok:
                    sf = self._find_form(main_hwnd, "TStartForm")
                    assert sf is not None
                    return sf

        # 2. Full RTL scan across the entire TChromeTabs bar (handles reordered/scrolled tabs!)
        for y in safe_ys:
            self.dismiss_blocking_popups(pid, main_hwnd=main_hwnd, timeout=0.4)
            for x in range(tr.right - 40, tr.left + 20, -65):
                post_click_screen(tabs, x, y)
                time.sleep(0.11)
                sf = self._find_form(main_hwnd, "TStartForm")
                if sf and is_visible(sf):
                    return sf

        # 3. Last resort: physical clicks along bottom strip after re-focusing main window
        force_focus_window(main_hwnd, make_topmost=True, retries=3)
        self.dismiss_blocking_popups(pid, main_hwnd=main_hwnd, timeout=0.8)
        tr = get_rect(tabs)
        for x in range(tr.right - 45, tr.left + 30, -85):
            hit = user32.WindowFromPoint(POINT(int(x), int(tr.bottom - 8)))
            if not is_same_window_tree(hit, main_hwnd):
                continue
            real_click_point(x, tr.bottom - 8)
            time.sleep(0.14)
            sf = self._find_form(main_hwnd, "TStartForm")
            if sf and is_visible(sf):
                return sf

        raise SahlError("تعذر فتح تبويب 'ابدأ مع سهل'.")

    def open_tab(self, main_hwnd: int, tab_key: str) -> int:
        key = tab_key.lower().strip()
        if key not in TAB_MAP:
            raise SahlError(f"تبويب غير معروف: {tab_key}. المتاح: {list(TAB_MAP.keys())}")
        target_cls, tile_color, tile_rank = TAB_MAP[key]
        self._ensure_ready_for_navigation(main_hwnd)

        if key == "home":
            return self._switch_to_home_tab(main_hwnd)

        existing = self._find_form(main_hwnd, target_cls)
        if existing and is_visible(existing):
            return existing

        # First try reusing an existing open tab on TMainForm's top TChromeTabs bar (full RTL scan along safe bottom strip)
        if existing:
            tabs = self._get_main_tabs_bar(main_hwnd)
            if tabs:
                tr = get_rect(tabs)
                click_y = tr.bottom - 8
                for x in range(tr.right - 40, tr.left + 20, -65):
                    post_click_screen(tabs, x, click_y)
                    time.sleep(0.11)
                    if is_visible(existing):
                        return existing

        start_form = self._switch_to_home_tab(main_hwnd)
        time.sleep(0.25)
        tiles = []
        for ch in enum_children(start_form):
            if is_visible(ch) and get_class(ch) == "TPanel" and get_text(ch) == tile_color:
                r = get_rect(ch)
                tiles.append((r.left, ch))
        tiles.sort(key=lambda t: t[0], reverse=True)
        if len(tiles) <= tile_rank:
            raise SahlError(f"أيقونة التبويب {tab_key} غير موجودة في الشاشة الرئيسية.")

        real_click(tiles[tile_rank][1])
        ok = wait_until(
            lambda: (f := self._find_form(main_hwnd, target_cls)) is not None and is_visible(f),
            timeout=5.0,
        )
        if not ok:
            raise SahlError(f"انتهت المهلة أثناء فتح التبويب {tab_key} ({target_cls}).")
        form = self._find_form(main_hwnd, target_cls)
        assert form is not None
        return form

    def _is_fresh_invoice_title(self, title: str, title_prefix: str) -> bool:
        t = str(title or "").strip()
        if "جديد" not in t:
            return False
        if title_prefix == "بيع":
            return t.startswith("بيع")
        return t.startswith(title_prefix)

    def _click_start_tile_and_wait(
        self,
        main_hwnd: int,
        pid: int,
        title_prefix: str,
        tile_color: str,
    ) -> int:
        def _found_fresh() -> Optional[int]:
            for ch in enum_children(main_hwnd):
                if is_visible(ch) and get_class(ch) == "TInvoiceForm":
                    if self._is_fresh_invoice_title(get_text(ch), title_prefix):
                        return ch
            return None

        last_tile_info = ""
        for attempt in range(1, 4):
            check_abort()
            self._wait_for_wait_form_gone(pid, timeout=4.0)
            self.dismiss_blocking_popups(pid, main_hwnd=main_hwnd, timeout=0.6)
            start_form = self._switch_to_home_tab(main_hwnd)
            time.sleep(0.35 if attempt == 1 else 0.5)
            force_focus_window(main_hwnd, make_topmost=True, retries=3)

            tiles = [
                (get_rect(ch).left, ch)
                for ch in enum_children(start_form)
                if is_visible(ch) and get_class(ch) == "TPanel" and get_text(ch).strip() == tile_color
            ]
            tiles.sort(key=lambda t: t[0], reverse=True)
            if not tiles:
                last_tile_info = f"tile {tile_color} not found on TStartForm"
                time.sleep(0.35)
                continue

            tile = tiles[0][1]
            tr = get_rect(tile)
            cx = (tr.left + tr.right) // 2
            cy = (tr.top + tr.bottom) // 2 + (0 if attempt == 1 else 4)
            hit = user32.WindowFromPoint(POINT(int(cx), int(cy)))
            if not is_same_window_tree(hit, main_hwnd):
                logger.warning(
                    "Start tile '%s' occluded by hwnd=%s cls='%s' on attempt %d/3 — refocusing Sahl.",
                    title_prefix, hit, get_class(hit), attempt,
                )
                self.dismiss_blocking_popups(pid, main_hwnd=main_hwnd, timeout=0.8)
                force_focus_window(main_hwnd, make_topmost=True, retries=3)
                time.sleep(0.25)

            if attempt == 1:
                real_click_point(cx, cy)
            elif attempt == 2:
                logger.warning("Retrying start-tile click for '%s' (attempt 2/3, real_click + post_click)...", title_prefix)
                real_click_point(cx, cy)
                time.sleep(0.25)
                if not _found_fresh():
                    post_click(tile)
            else:
                logger.warning("Retrying start-tile click for '%s' (attempt 3/3, double focus + post_click)...", title_prefix)
                post_click(tile)
                time.sleep(0.25)
                if not _found_fresh():
                    real_click(tile)

            wait_s = 4.0 if attempt < 3 else 6.0
            if wait_until(lambda: _found_fresh() is not None, timeout=wait_s, interval=0.12):
                form = _found_fresh()
                assert form is not None
                return form
            last_tile_info = f"attempt {attempt} timed out after {wait_s:.0f}s (fg_cls={get_class(user32.GetForegroundWindow())}, hit_cls={get_class(hit)})"

        active_tabs = [
            f"{get_class(c)}:{get_text(c).strip()}"
            for c in enum_children(main_hwnd)
            if is_visible(c) and get_class(c) in ("TInvoiceForm", "TStartForm", "TInvoicesForm", "TItemsForm", "TAccountsForm")
        ]
        dialogs = [f"{get_class(d)}:{get_text(d).strip()}" for d in self._find_visible_dialogs(pid, main_hwnd=main_hwnd)]
        raise SahlError(
            f"انتهت المهلة أثناء فتح فاتورة '{title_prefix} | جديد' بعد 3 محاولات. "
            f"[{last_tile_info} | visible={active_tabs[:3]} | dialogs={dialogs[:2]}]"
        )

    def ensure_fresh_sales_tab(self, main_hwnd: int) -> int:
        """
        Guarantees a brand-new UNSAVED 'بيع | جديد' TInvoiceForm tab is active.
        NEVER reuses an already-saved invoice tab like 'بيع | 2 | ...' or a different type
        like 'مرتجع بيع | جديد' / 'جرد مخزن | جديد'.
        """
        pid = self._ensure_ready_for_navigation(main_hwnd)

        # 1. If a visible TInvoiceForm is already open AND is a fresh 'بيع | جديد' invoice, use it
        for ch in enum_children(main_hwnd):
            if is_visible(ch) and get_class(ch) == "TInvoiceForm":
                title = get_text(ch).strip()
                if self._is_fresh_invoice_title(title, "بيع"):
                    self.leave_payment_card_if_open(ch)
                    return ch
                # Saved sale invoice is visible -> try clicking F10 New first, then verify title matches 'بيع | جديد'
                if title.startswith("بيع"):
                    try:
                        c = self.get_invoice_controls(ch)
                        if c.get("new_f10"):
                            real_click(c["new_f10"])
                            time.sleep(0.25)
                            self.dismiss_dialogs(pid, accept=True, timeout=0.6, main_hwnd=main_hwnd)
                            if wait_until(lambda: self._is_fresh_invoice_title(get_text(ch), "بيع"), timeout=2.0):
                                return ch
                    except Exception:
                        pass
                    close_btn = next(
                        (b for b in enum_children(ch) if is_visible(b) and get_class(b) == "TsBitBtn" and get_text(b).strip() == "إغلاق"),
                        None,
                    )
                    if close_btn:
                        real_click(close_btn)
                        time.sleep(0.3)
                        self.dismiss_dialogs(pid, accept=True, timeout=0.6, main_hwnd=main_hwnd)

        # 2. Check if there is a hidden 'بيع | جديد' tab we can switch to (avoid duplicate tab bloat!)
        fresh_forms = [
            ch for ch in enum_children(main_hwnd)
            if get_class(ch) == "TInvoiceForm" and self._is_fresh_invoice_title(get_text(ch), "بيع")
        ]
        if fresh_forms:
            tabs = self._get_main_tabs_bar(main_hwnd)
            if tabs:
                tr = get_rect(tabs)
                for click_y in (tr.bottom - 8, tr.bottom - 14):
                    for x in range(tr.right - 40, tr.left + 20, -65):
                        post_click_screen(tabs, x, click_y)
                        time.sleep(0.11)
                        for ff in fresh_forms:
                            if is_visible(ff) and self._is_fresh_invoice_title(get_text(ff), "بيع"):
                                self.leave_payment_card_if_open(ff)
                                return ff

        # 3. Otherwise open a brand-new Sales tab via 'ابدأ مع سهل' -> green 'بيع' tile (with retries!)
        return self._click_start_tile_and_wait(main_hwnd, pid, "بيع", "$0067C100")

    def ensure_sales_tab(self, main_hwnd: int) -> int:
        return self.ensure_fresh_sales_tab(main_hwnd)

    def open_typed_invoice_tab(self, main_hwnd: int, inv_type: str = "sale") -> int:
        """
        Opens a brand-new UNSAVED TInvoiceForm tab of the requested type:
        sale | sales_return | purchase | purchase_return | stock_adjust | stocktake.
        """
        key = str(inv_type or "sale").strip().lower()
        if key == "sale":
            return self.ensure_fresh_sales_tab(main_hwnd)
        if key not in INVOICE_TYPE_TITLES:
            raise SahlError(f"نوع الفاتورة غير معروف: {inv_type}")
        title_prefix, tile_color = INVOICE_TYPE_TITLES[key]
        pid = self._ensure_ready_for_navigation(main_hwnd)

        # 1. Reuse already-open blank '<prefix> | جديد' tab if visible
        for ch in enum_children(main_hwnd):
            if is_visible(ch) and get_class(ch) == "TInvoiceForm":
                if self._is_fresh_invoice_title(get_text(ch), title_prefix):
                    self.leave_payment_card_if_open(ch)
                    return ch

        # 2. Switch to hidden blank tab if present
        candidates = [
            ch for ch in enum_children(main_hwnd)
            if get_class(ch) == "TInvoiceForm" and self._is_fresh_invoice_title(get_text(ch), title_prefix)
        ]
        if candidates:
            tabs = self._get_main_tabs_bar(main_hwnd)
            if tabs:
                tr = get_rect(tabs)
                for click_y in (tr.bottom - 8, tr.bottom - 14):
                    for x in range(tr.right - 40, tr.left + 20, -65):
                        post_click_screen(tabs, x, click_y)
                        time.sleep(0.11)
                        for cf in candidates:
                            if is_visible(cf) and self._is_fresh_invoice_title(get_text(cf), title_prefix):
                                self.leave_payment_card_if_open(cf)
                                return cf

        # 3. Open fresh tab from 'ابدأ مع سهل' tile color (with retries!)
        return self._click_start_tile_and_wait(main_hwnd, pid, title_prefix, tile_color)

    def find_and_delete_sale_invoice(
        self,
        pid: int,
        main_hwnd: int,
        invoice_number: str,
        order_number: str = "",
        before_delete=None,
    ) -> dict:
        """
        Safely locates a saved sale invoice by exact invoice_number in TInvoicesForm (period='الكل'),
        opens it with 'تعديل', STRICTLY verifies the opened tab title matches 'بيع | <invoice_number>'
        (and notes matches order_number when present), clicks 'حذف الفاتورة', confirms 'نعم', and
        verifies removal so Sahl restores the item quantities automatically.
        """
        import re as _re

        target_no = str(invoice_number or "").strip()
        if not target_no or not any(ch.isdigit() for ch in target_no):
            raise SahlError("رقم فاتورة سهل غير متوفر للإلغاء التلقائي — ألغِ الفاتورة يدوياً في سهل.")

        self._ensure_ready_for_navigation(main_hwnd)
        ivf = self.open_tab(main_hwnd, "invoices")
        self.set_invoices_period(ivf, "الكل")
        show_btn = next(
            (c for c in enum_children(ivf) if is_visible(c) and get_class(c) == "TsBitBtn" and "عرض الفواتير" in get_text(c)),
            None,
        )
        if show_btn:
            real_click(show_btn)
            time.sleep(0.8)

        rows = self.read_grid_rows(ivf, pick="top")
        data_rows = [r for r in rows if any(ch.isdigit() for ch in str(r.get("رقم الفاتورة") or ""))]
        row_idx = next(
            (idx for idx, r in enumerate(data_rows) if str(r.get("رقم الفاتورة") or "").strip() == target_no),
            -1,
        )
        if row_idx < 0:
            return {
                "deleted": False,
                "status": "skipped",
                "invoice_number": target_no,
                "reason": f"الفاتورة #{target_no} غير موجودة في سهل (ربما تم حذفها مسبقاً)",
            }

        # Select the exact master-grid row (top TDBGridEh)
        grids = sorted(
            [(get_rect(c).top, c) for c in enum_children(ivf) if is_visible(c) and get_class(c) == "TDBGridEh"],
            key=lambda t: t[0],
        )
        if not grids:
            raise SahlError("جدول الفواتير الرئيسي غير ظاهر.")
        top_grid = grids[0][1]
        gr = get_rect(top_grid)
        # Click inside first data row near the middle (avoids header & scrollbar), then Ctrl+Home + Down*row_idx
        real_click_point((gr.left + gr.right) // 2, gr.top + 48)
        time.sleep(0.12)
        send_ctrl_key(VK_HOME)
        time.sleep(0.15)
        for _ in range(row_idx):
            press_key(top_grid, VK_DOWN, delay=0.03)
            time.sleep(0.05)

        edit_btn = next(
            (c for c in enum_children(ivf) if is_visible(c) and get_class(c) == "TsBitBtn" and get_text(c).strip() == "تعديل"),
            None,
        )
        if not edit_btn:
            raise SahlError("زر 'تعديل' غير موجود في شاشة الفواتير.")
        real_click(edit_btn)
        time.sleep(0.6)
        self.dismiss_blocking_popups(pid, main_hwnd=main_hwnd, timeout=0.6)

        inv_form = next(
            (c for c in enum_children(main_hwnd) if is_visible(c) and get_class(c) == "TInvoiceForm"),
            None,
        )
        if not inv_form:
            raise SahlError(f"لم تُفتح فاتورة البيع #{target_no} للتحقق قبل الحذف.")

        opened_title = get_text(inv_form).strip()
        m = _re.match(r"^\s*بيع\s*\|\s*(\d+)", opened_title)
        opened_no = m.group(1) if m else ""
        if opened_no != target_no:
            self.close_invoice_tab(inv_form)
            raise SahlError(f"أمان: الفاتورة التي فُتحت هي #{opened_no or '?'} وليست #{target_no} — تم الإلغاء لحماية بياناتك.")

        # Extra safety check: if invoice notes mention JoeStore #, verify order_number matches
        if order_number:
            try:
                ctrl = self.get_invoice_controls(inv_form)
                notes_txt = get_text(ctrl.get("notes", 0)).strip() if ctrl.get("notes") else ""
                if "JoeStore #" in notes_txt and order_number not in notes_txt:
                    self.close_invoice_tab(inv_form)
                    raise SahlError(f"أمان: ملاحظات فاتورة #{target_no} لا تطابق الطلب {order_number}.")
            except SahlError:
                raise
            except Exception:
                pass

        del_btn = next(
            (c for c in enum_children(inv_form) if is_visible(c) and get_class(c) == "TsBitBtn" and "حذف الفاتورة" in get_text(c)),
            None,
        )
        if not del_btn:
            self.close_invoice_tab(inv_form)
            raise SahlError(f"زر 'حذف الفاتورة' غير ظاهر داخل فاتورة #{target_no}.")

        if before_delete is not None:
            before_delete()

        real_click(del_btn)
        time.sleep(0.55)
        msgs = self.dismiss_dialogs(
            pid,
            accept=True,
            timeout=2.5,
            prefer_buttons=("نعم", "موافق", "OK", "Yes"),
            main_hwnd=main_hwnd,
        )
        logger.info("Deleted Sahl invoice #%s (dialogs=%s)", target_no, msgs)

        # Wait briefly and close the tab if still open
        still_same_pat = _re.compile(rf"^\s*بيع\s*\|\s*{_re.escape(target_no)}(?:\D|$)")
        time.sleep(0.5)
        if is_window(inv_form) and is_visible(inv_form) and still_same_pat.match(get_text(inv_form).strip()):
            # Might still be visible if a second popup stayed open
            self.dismiss_dialogs(
                pid,
                accept=True,
                timeout=1.2,
                prefer_buttons=("نعم", "موافق", "OK", "Yes"),
                main_hwnd=main_hwnd,
            )
            time.sleep(0.4)
        if is_window(inv_form) and is_visible(inv_form) and still_same_pat.match(get_text(inv_form).strip()):
            raise SahlError(f"بقيت الفاتورة #{target_no} مفتوحة بعد ضغط 'حذف الفاتورة' — تحقق من سهل يدوياً.")

        # Re-open invoices grid and confirm invoice_number is gone!
        ivf2 = self.open_tab(main_hwnd, "invoices")
        self.set_invoices_period(ivf2, "الكل")
        show_btn2 = next(
            (c for c in enum_children(ivf2) if is_visible(c) and get_class(c) == "TsBitBtn" and "عرض الفواتير" in get_text(c)),
            None,
        )
        if show_btn2:
            real_click(show_btn2)
            time.sleep(0.7)
        after_rows = self.read_grid_rows(ivf2, pick="top")
        still_there = any(str(r.get("رقم الفاتورة") or "").strip() == target_no for r in after_rows)
        if still_there:
            raise SahlError(f"الفاتورة #{target_no} ما زالت موجودة في جدول الفواتير بعد محاولة الحذف.")

        return {
            "deleted": True,
            "status": "synced",
            "invoice_number": target_no,
            "dialogs": msgs,
        }

    def ensure_item_exists(
        self,
        pid: int,
        main_hwnd: int,
        name: str,
        barcode: str = "",
        code: str = "",
        sale_price: float = 0,
        min_price: float = 0,
    ) -> dict:
        """
        Safely checks TItemsForm first so duplicates are NEVER created; if missing, opens the
        verified inline 'جديد' TCard inside TItemsForm (coordinates verified live on Sahl v17.03):
          - اسم الصنف   : topmost wide TDBEdit (width >= 400)
          - سعر البيع   : rightmost TDBEdit in row top ~ 185
          - أقل سعر بيع : left of سعر البيع in row top ~ 185
          - باركود      : 1st TDBEdit in middle column (750 < rel_left < 1080, rel_top > 300)
          - كود الصنف 1 : 2nd TDBEdit in middle column
          - حفظ / تراجع : TsBitBtn exact text
        """
        target_name = str(name or "").strip()
        target_bc = str(barcode or "").strip()
        target_code = str(code or "").strip()
        if not target_name:
            raise SahlError("اسم الصنف مطلوب لإنشائه في سهل.")

        self._ensure_ready_for_navigation(main_hwnd)
        items_form = self.open_tab(main_hwnd, "items")
        time.sleep(0.35)

        # Clear any leftover search filter before duplicate check so all items are visible
        search_edits = [c for c in enum_children(items_form) if is_visible(c) and is_enabled(c) and get_class(c) == "TEdit"]
        if search_edits and get_text(search_edits[0]).strip():
            ctypes.windll.user32.SendMessageW(search_edits[0], 0x000C, 0, "")
            press_key(search_edits[0], VK_RETURN)
            time.sleep(0.45)

        # 1. Duplicate check against existing grid rows
        rows = self.read_grid_rows(items_form, pick="largest")
        for r in rows:
            rbc = str(r.get("باركود") or "").strip()
            rc = str(r.get("كود الصنف 1") or "").strip()
            rn = str(r.get("اسم الصنف") or "").strip()
            if (target_bc and rbc == target_bc) or (target_code and rc == target_code) or (rn == target_name):
                return {"created": False, "status": "exists", "name": rn or target_name, "barcode": rbc or target_bc}

        def _find_card_btn(txt: str) -> Optional[int]:
            return next(
                (c for c in enum_children(items_form) if is_visible(c) and get_class(c) == "TsBitBtn" and get_text(c).strip() == txt),
                None,
            )

        # 2. Open new-item card via 'جديد'
        if not _find_card_btn("حفظ"):
            new_btn = _find_card_btn("جديد")
            if not new_btn:
                raise SahlError("زر 'جديد' غير موجود في شاشة البضاعة.")
            real_click(new_btn)
            if not wait_until(lambda: _find_card_btn("حفظ") is not None, timeout=3.5):
                raise SahlError("لم تفتح بطاقة إنشاء الصنف الجديد داخل شاشة البضاعة.")
            time.sleep(0.3)

        fr = get_rect(items_form)
        card_edits = [c for c in enum_children(items_form) if is_visible(c) and is_enabled(c) and get_class(c) == "TDBEdit"]

        # اسم الصنف: wide TDBEdit at top
        name_edits = sorted(
            [(get_rect(c).right - get_rect(c).left, c) for c in card_edits if (get_rect(c).right - get_rect(c).left) >= 400 and (get_rect(c).top - fr.top) < 170],
            reverse=True,
        )
        if not name_edits:
            cancel_b = _find_card_btn("تراجع")
            if cancel_b:
                real_click(cancel_b)
            raise SahlError("خانة اسم الصنف (TDBEdit) غير ظاهرة.")
        self._set_dbedit(name_edits[0][1], target_name[:120])

        # سعر البيع / أقل سعر بيع (row rel_top 170..210)
        price_row = sorted(
            [(get_rect(c).left, c) for c in card_edits if 165 <= (get_rect(c).top - fr.top) <= 215 and (get_rect(c).right - get_rect(c).left) >= 120],
            key=lambda t: t[0],
            reverse=True,
        )
        if sale_price and float(sale_price) > 0 and len(price_row) >= 1:
            self._set_dbedit(price_row[0][1], format_num(float(sale_price)))
        if min_price and float(min_price) > 0 and len(price_row) >= 2:
            self._set_dbedit(price_row[1][1], format_num(float(min_price)))

        # أكواد الصنف: باركود (row 1), كود الصنف 1 (row 2) in middle column
        code_col = sorted(
            [
                (get_rect(c).top, c)
                for c in card_edits
                if 760 <= (get_rect(c).left - fr.left) <= 1080 and 330 <= (get_rect(c).top - fr.top) <= 520
            ],
            key=lambda t: t[0],
        )
        if target_bc and len(code_col) >= 1:
            self._set_dbedit(code_col[0][1], target_bc[:64])
        if target_code and len(code_col) >= 2:
            self._set_dbedit(code_col[1][1], target_code[:64])

        save_btn = _find_card_btn("حفظ")
        if not save_btn:
            raise SahlError("زر 'حفظ' غير موجود في بطاقة الصنف الجديد.")
        real_click(save_btn)
        time.sleep(0.6)

        # NEVER allow silent duplicate item creation on warning popup
        msgs = self.dismiss_dialogs(
            pid,
            accept=False,
            timeout=1.4,
            prefer_buttons=("لا", "تراجع", "إلغاء", "الغاء", "موافق", "OK"),
            main_hwnd=main_hwnd,
        )
        if _find_card_btn("تراجع"):
            cancel_b = _find_card_btn("تراجع")
            if cancel_b:
                real_click(cancel_b)
                time.sleep(0.35)
                self.dismiss_dialogs(
                    pid,
                    accept=True,
                    timeout=0.8,
                    prefer_buttons=("نعم", "موافق", "OK", "Yes"),
                    main_hwnd=main_hwnd,
                )

        if msgs:
            logger.info("New-item save popup handled safely: %s", msgs)
        return {"created": True, "status": "synced", "name": target_name, "barcode": target_bc, "dialogs": msgs}

    def _find_items_search_edit(self, items_form: int) -> Optional[int]:
        edits = [c for c in enum_children(items_form) if is_visible(c) and is_enabled(c) and get_class(c) == "TEdit"]
        if not edits:
            return None
        edits.sort(key=lambda c: get_rect(c).left, reverse=True)
        return edits[0]

    def _clear_items_filter(self, items_form: int) -> None:
        search_edit = self._find_items_search_edit(items_form)
        if search_edit and get_text(search_edit).strip():
            ctypes.windll.user32.SendMessageW(search_edit, 0x000C, 0, "")
            press_key(search_edit, VK_RETURN)
            time.sleep(0.4)

    def _filter_items_grid(self, items_form: int, query: str) -> List[dict[str, str]]:
        q = str(query or "").strip()
        search_edit = self._find_items_search_edit(items_form)
        if search_edit and q:
            real_click(search_edit)
            time.sleep(0.1)
            ctypes.windll.user32.SendMessageW(search_edit, 0x000C, 0, "")
            time.sleep(0.08)
            type_unicode(search_edit, q)
            time.sleep(0.2)
            press_key(search_edit, VK_RETURN)
            time.sleep(0.6)
        rows = self.read_grid_rows(items_form, pick="largest")
        return [r for r in rows if (r.get("رقم الصنف") or r.get("اسم الصنف"))]

    def _find_unique_item_match(
        self,
        items_form: int,
        *,
        barcode: str = "",
        code: str = "",
        name: str = "",
        barcodes: Optional[List[str]] = None,
    ) -> tuple[Optional[dict[str, str]], str]:
        """
        Matches strictly one unique item row by exact barcode, internal code, or exact name.
        Never returns ambiguous multi-row matches.
        """
        seen: set[str] = set()
        candidates: List[tuple[str, str]] = []
        for bc in [barcode, *(barcodes or [])]:
            val = str(bc or "").strip()
            if val and val not in seen:
                seen.add(val)
                candidates.append(("bc", val))
        if code:
            cval = str(code).strip()
            if cval and cval not in seen:
                seen.add(cval)
                candidates.append(("code", cval))
        if name:
            nval = str(name).strip()
            if nval and nval not in seen:
                seen.add(nval)
                candidates.append(("name", nval))

        for kind, cand in candidates:
            check_abort()
            rows = self._filter_items_grid(items_form, cand)
            exact = []
            for r in rows:
                rbc = str(r.get("باركود") or "").strip()
                rc = str(r.get("كود الصنف 1") or "").strip()
                rn = str(r.get("اسم الصنف") or "").strip()
                if (kind == "bc" and rbc == cand) or (kind == "code" and rc == cand) or (kind == "name" and rn == cand):
                    exact.append(r)
            if len(exact) == 1:
                return exact[0], cand
            if len(exact) > 1:
                self._clear_items_filter(items_form)
                raise SahlError(f"توجد {len(exact)} أصناف مطابقة لنفس المفتاح '{cand}' — تم الإيقاف لحماية البيانات.")
        return None, ""

    def _set_inactive_view(self, items_form: int, show_inactive_only: bool) -> bool:
        """Toggles 'بحث متقدم' -> 'عرض الأصناف الغير نشطة فقط' so hidden/inactive items can be found/reactivated/deleted."""
        def _find_cb() -> Optional[int]:
            return next(
                (c for c in enum_children(items_form) if is_visible(c) and get_class(c) == "TCheckBox" and "الغير نشطة فقط" in get_text(c)),
                None,
            )

        cb = _find_cb()
        if show_inactive_only and not cb:
            adv = next(
                (c for c in enum_children(items_form) if is_visible(c) and get_class(c) == "TsBitBtn" and get_text(c).strip() == "بحث متقدم"),
                None,
            )
            if not adv:
                return False
            real_click(adv)
            wait_until(lambda: _find_cb() is not None, timeout=2.0)
            cb = _find_cb()
        if cb:
            want = 1 if show_inactive_only else 0
            cur = 1 if ctypes.windll.user32.SendMessageW(cb, 0x00F0, 0, 0) == 1 else 0
            if cur != want:
                r = get_rect(cb)
                real_click_point(r.right - 14, (r.top + r.bottom) // 2)
                time.sleep(0.45)
        if not show_inactive_only and _find_cb():
            adv = next(
                (c for c in enum_children(items_form) if is_visible(c) and get_class(c) == "TsBitBtn" and get_text(c).strip() == "بحث متقدم"),
                None,
            )
            if adv:
                real_click(adv)
                time.sleep(0.25)
        return True

    def _focus_first_item_row(self, items_form: int) -> None:
        grids = sorted(
            [(get_rect(c).right - get_rect(c).left, c) for c in enum_children(items_form) if is_visible(c) and get_class(c) == "TDBGridEh"],
            reverse=True,
        )
        if not grids:
            raise SahlError("جدول الأصناف (TDBGridEh) غير ظاهر.")
        gr = get_rect(grids[0][1])
        real_click_point(gr.left + (gr.right - gr.left) // 2, gr.top + 48)
        time.sleep(0.25)

    def update_item_in_sahl(
        self,
        pid: int,
        main_hwnd: int,
        *,
        name: str = "",
        barcode: str = "",
        code: str = "",
        barcodes: Optional[List[str]] = None,
        new_name: str = "",
        sale_price: Optional[float] = None,
        is_active: Optional[bool] = None,
    ) -> dict:
        """
        Safely updates sale price, item name, and/or 'صنف غير نشط' checkbox inside TItemsForm -> تعديل.
        Only acts when EXACTLY ONE unique row matches by exact barcode/code/name.
        """
        self._ensure_ready_for_navigation(main_hwnd)
        items_form = self.open_tab(main_hwnd, "items")
        time.sleep(0.35)

        def _find_card_btn(txt: str) -> Optional[int]:
            return next(
                (c for c in enum_children(items_form) if is_visible(c) and get_class(c) == "TsBitBtn" and get_text(c).strip() == txt),
                None,
            )

        if _find_card_btn("تراجع"):
            cancel_b = _find_card_btn("تراجع")
            if cancel_b:
                real_click(cancel_b)
                time.sleep(0.3)

        matched, used_key = self._find_unique_item_match(
            items_form, barcode=barcode, code=code, name=name, barcodes=barcodes
        )
        used_inactive_view = False
        if not matched:
            self._clear_items_filter(items_form)
            if self._set_inactive_view(items_form, True):
                used_inactive_view = True
                matched, used_key = self._find_unique_item_match(
                    items_form, barcode=barcode, code=code, name=name, barcodes=barcodes
                )
        if not matched:
            self._clear_items_filter(items_form)
            if used_inactive_view:
                self._set_inactive_view(items_form, False)
            raise SahlError(f"لم يتم العثور على الصنف في سهل للتعديل: {name or barcode or code}")

        try:
            self._focus_first_item_row(items_form)
            edit_btn = _find_card_btn("تعديل")
            if not edit_btn:
                raise SahlError("زر 'تعديل' غير موجود في شاشة البضاعة.")
            real_click(edit_btn)
            if not wait_until(lambda: _find_card_btn("حفظ") is not None, timeout=3.5):
                raise SahlError("لم تفتح بطاقة تعديل الصنف داخل شاشة البضاعة.")
            time.sleep(0.3)

            def _type_dbedit(ctrl_hwnd: int, val: str) -> None:
                # Real keystrokes (EM_SETSEL + Backspace + type_unicode) trigger Delphi TFieldDataLink
                # cleanly inside TItemsForm 'تعديل', avoiding 'Dataset not in edit or insert mode.'
                real_click(ctrl_hwnd)
                time.sleep(0.1)
                ctypes.windll.user32.SendMessageW(ctrl_hwnd, 0x00B1, 0, -1)  # EM_SETSEL
                time.sleep(0.05)
                press_key(ctrl_hwnd, 0x08)  # VK_BACK
                time.sleep(0.05)
                if val:
                    type_unicode(ctrl_hwnd, val)
                    time.sleep(0.1)

            fr = get_rect(items_form)
            card_edits = [c for c in enum_children(items_form) if is_visible(c) and is_enabled(c) and get_class(c) == "TDBEdit"]

            if new_name and str(new_name).strip():
                name_edits = sorted(
                    [(get_rect(c).right - get_rect(c).left, c) for c in card_edits if (get_rect(c).right - get_rect(c).left) >= 400 and (get_rect(c).top - fr.top) < 170],
                    reverse=True,
                )
                if name_edits:
                    _type_dbedit(name_edits[0][1], str(new_name).strip()[:120])

            if sale_price is not None and float(sale_price) >= 0:
                price_row = sorted(
                    [(get_rect(c).left, c) for c in card_edits if 165 <= (get_rect(c).top - fr.top) <= 215 and (get_rect(c).right - get_rect(c).left) >= 120],
                    key=lambda t: t[0],
                    reverse=True,
                )
                if not price_row:
                    raise SahlError("خانة سعر البيع غير ظاهرة في بطاقة تعديل الصنف.")
                _type_dbedit(price_row[0][1], format_num(float(sale_price)))

            if is_active is not None:
                inactive_cb = next(
                    (
                        c
                        for c in enum_children(items_form)
                        if is_visible(c) and get_class(c) == "TDBCheckBox" and "غير نشط" in get_text(c)
                    ),
                    None,
                )
                if inactive_cb:
                    want_inactive = not bool(is_active)
                    cur_state = bool(ctypes.windll.user32.SendMessageW(inactive_cb, 0x00F0, 0, 0) == 1)  # BM_GETCHECK
                    if cur_state != want_inactive:
                        cr = get_rect(inactive_cb)
                        # RTL TDBCheckBox: checkbox square sits near the right edge
                        real_click_point(cr.right - 14, (cr.top + cr.bottom) // 2)
                        time.sleep(0.15)

            save_btn = _find_card_btn("حفظ")
            if not save_btn:
                raise SahlError("زر 'حفظ' غير موجود في بطاقة تعديل الصنف.")
            real_click(save_btn)
            time.sleep(0.55)
            msgs = self.dismiss_dialogs(
                pid,
                accept=True,
                timeout=1.2,
                prefer_buttons=("موافق", "نعم", "OK", "Yes"),
                main_hwnd=main_hwnd,
            )
            if _find_card_btn("تراجع"):
                press_key(items_form, VK_ESCAPE)
                time.sleep(0.35)
                self.dismiss_dialogs(pid, accept=True, timeout=0.8, prefer_buttons=("نعم", "موافق", "OK", "Yes"), main_hwnd=main_hwnd)
            if msgs and any("not in edit or insert mode" in m.lower() for m in msgs):
                raise SahlError(f"فشل حفظ تعديل الصنف في سهل: {msgs}")
            return {
                "updated": True,
                "status": "synced",
                "matchedKey": used_key,
                "name": str(new_name or matched.get("اسم الصنف") or name).strip(),
                "barcode": str(matched.get("باركود") or barcode).strip(),
                "salePrice": float(sale_price) if sale_price is not None else None,
                "inactive": (not bool(is_active)) if is_active is not None else None,
                "dialogs": msgs,
            }
        finally:
            self._clear_items_filter(items_form)
            if used_inactive_view:
                self._set_inactive_view(items_form, False)

    def delete_item_in_sahl(
        self,
        pid: int,
        main_hwnd: int,
        *,
        name: str = "",
        barcode: str = "",
        code: str = "",
        barcodes: Optional[List[str]] = None,
        fallback_deactivate: bool = True,
    ) -> dict:
        """
        Safely deletes a unique matching item from TItemsForm via 'حذف' -> TPopupConfirmForm 'نعم'.
        If Sahl refuses deletion (e.g. item linked to historical invoices), automatically falls back
        to marking 'صنف غير نشط' so historical accounting stays intact.
        """
        self._ensure_ready_for_navigation(main_hwnd)
        items_form = self.open_tab(main_hwnd, "items")
        time.sleep(0.35)

        def _find_card_btn(txt: str) -> Optional[int]:
            return next(
                (c for c in enum_children(items_form) if is_visible(c) and get_class(c) == "TsBitBtn" and get_text(c).strip() == txt),
                None,
            )

        if _find_card_btn("تراجع"):
            cancel_b = _find_card_btn("تراجع")
            if cancel_b:
                real_click(cancel_b)
                time.sleep(0.3)

        matched, used_key = self._find_unique_item_match(
            items_form, barcode=barcode, code=code, name=name, barcodes=barcodes
        )
        used_inactive_view = False
        if not matched:
            self._clear_items_filter(items_form)
            if self._set_inactive_view(items_form, True):
                used_inactive_view = True
                matched, used_key = self._find_unique_item_match(
                    items_form, barcode=barcode, code=code, name=name, barcodes=barcodes
                )
        if not matched:
            self._clear_items_filter(items_form)
            if used_inactive_view:
                self._set_inactive_view(items_form, False)
            return {
                "deleted": False,
                "deactivated": False,
                "status": "not_found",
                "name": name or barcode or code,
                "note": "الصنف غير موجود بالفعل في سهل.",
            }

        try:
            self._focus_first_item_row(items_form)
            del_btn = _find_card_btn("حذف")
            if not del_btn:
                raise SahlError("زر 'حذف' غير موجود في شاشة البضاعة.")
            real_click(del_btn)

            def _find_confirm() -> Optional[int]:
                for w in enum_top_windows(pid=pid, visible_only=True):
                    if w != main_hwnd and get_class(w) == "TPopupConfirmForm":
                        return w
                return None

            if not wait_until(lambda: _find_confirm() is not None, timeout=3.0):
                msgs = self.dismiss_dialogs(pid, accept=True, timeout=1.0, prefer_buttons=("موافق", "OK", "نعم"), main_hwnd=main_hwnd)
                if fallback_deactivate:
                    self._clear_items_filter(items_form)
                    self.update_item_in_sahl(pid, main_hwnd, name=name, barcode=barcode, code=code, barcodes=barcodes, is_active=False)
                    return {
                        "deleted": False,
                        "deactivated": True,
                        "status": "synced",
                        "matchedKey": used_key,
                        "note": "سهل لم يفتح نافذة تأكيد الحذف؛ تم تعطيل الصنف (صنف غير نشط).",
                        "dialogs": msgs,
                    }
                raise SahlError("لم تظهر نافذة تأكيد الحذف من سهل.")

            popup = _find_confirm()
            yes_btn = next(
                (c for c in enum_children(popup) if is_visible(c) and get_class(c) == "TsBitBtn" and get_text(c).strip() == "نعم"),
                None,
            )
            if not yes_btn:
                raise SahlError("زر 'نعم' غير موجود داخل نافذة تأكيد الحذف.")
            real_click(yes_btn)
            time.sleep(0.8)

            msgs = self.dismiss_dialogs(
                pid,
                accept=True,
                timeout=1.4,
                prefer_buttons=("موافق", "OK", "تراجع", "لا", "إغلاق"),
                main_hwnd=main_hwnd,
            )

            # Verify item actually disappeared
            remaining = self._filter_items_grid(items_form, used_key)
            still_exact = [
                r for r in remaining
                if (barcode and str(r.get("باركود") or "").strip() == str(barcode).strip())
                or (code and str(r.get("كود الصنف 1") or "").strip() == str(code).strip())
                or (str(r.get("اسم الصنف") or "").strip() == str(matched.get("اسم الصنف") or "").strip())
            ]
            if not still_exact:
                return {
                    "deleted": True,
                    "deactivated": False,
                    "status": "synced",
                    "matchedKey": used_key,
                    "name": str(matched.get("اسم الصنف") or name).strip(),
                    "barcode": str(matched.get("باركود") or barcode).strip(),
                    "dialogs": msgs,
                }

            if fallback_deactivate:
                self._clear_items_filter(items_form)
                self.update_item_in_sahl(
                    pid, main_hwnd, name=str(matched.get("اسم الصنف") or name), barcode=str(matched.get("باركود") or barcode), code=code, barcodes=barcodes, is_active=False
                )
                return {
                    "deleted": False,
                    "deactivated": True,
                    "status": "synced",
                    "matchedKey": used_key,
                    "name": str(matched.get("اسم الصنف") or name).strip(),
                    "note": f"تعذر الحذف النهائي (غالباً مرتبط بفواتير)؛ تم تحويله إلى «صنف غير نشط».",
                    "dialogs": msgs,
                }
            raise SahlError(f"تعذر حذف الصنف من سهل: {msgs}")
        finally:
            self._clear_items_filter(items_form)
            if used_inactive_view:
                self._set_inactive_view(items_form, False)

    def close_invoice_tab(self, inv_form: int) -> None:
        close_btn = next(
            (b for b in enum_children(inv_form) if is_visible(b) and get_class(b) == "TsBitBtn" and get_text(b).strip() == "إغلاق"),
            None,
        )
        if close_btn:
            real_click(close_btn)
            time.sleep(0.35)

    def ensure_accounts_tab(self, main_hwnd: int) -> int:
        return self.open_tab(main_hwnd, "accounts")

    def click_button_by_text(self, pid: int, main_hwnd: int, text: str) -> bool:
        target = text.strip()
        if not target:
            raise SahlError("نص الزر مطلوب.")
        # Search popups first, then main window children
        roots = [w for w in enum_top_windows(pid=pid, visible_only=True) if w != main_hwnd] + [main_hwnd]
        for root in roots:
            for c in enum_children(root):
                if is_visible(c) and get_class(c) in ("TsBitBtn", "TButton", "Button", "TRadioButton"):
                    if target in get_text(c).strip():
                        real_click(c)
                        time.sleep(0.25)
                        return True
        raise SahlError(f"لم يتم العثور على زر يحتوي على: {target}")

    def get_invoice_controls(self, inv_form: int) -> dict[str, int]:
        kids = [c for c in enum_children(inv_form) if is_visible(c)]
        fr = get_rect(inv_form)
        top_cutoff = fr.top + 140

        top_edits = []
        for c in kids:
            if get_class(c) == "TEdit":
                r = get_rect(c)
                if r.top < top_cutoff and (r.bottom - r.top) >= 38:
                    top_edits.append((r.right - r.left, r.left, c))

        if len(top_edits) < 3:
            raise SahlError("خانات إدخال الفاتورة غير ظاهرة — قد تكون شاشة السداد F11 مفتوحة.")

        top_edits.sort(key=lambda t: t[0], reverse=True)
        search_hwnd = top_edits[0][2]
        search_left = top_edits[0][1]
        others = sorted([t for t in top_edits[1:] if t[1] < search_left], key=lambda t: t[1], reverse=True)
        qty_hwnd = others[0][2]
        price_hwnd = others[1][2]

        small_edits = []
        for c in kids:
            if get_class(c) == "TEdit" and is_enabled(c):
                r = get_rect(c)
                h = r.bottom - r.top
                if fr.top + 90 < r.top < fr.top + 200 and 18 <= h <= 36 and r.left > fr.left + 1150:
                    small_edits.append((r.top, r.left, c))
        small_edits.sort(key=lambda t: t[0])
        form_title = get_text(inv_form).strip()
        is_inventory_doc = form_title.startswith("جرد مخزن") or form_title.startswith("تسوية مخزن")
        if is_inventory_doc and small_edits:
            # Verified live: stocktake/stock_adjust forms have NO account field — only notes at rel=(1233, 141)!
            account_hwnd = 0
            notes_hwnd = small_edits[0][2]
        else:
            account_hwnd = small_edits[0][2] if len(small_edits) >= 1 else 0
            notes_hwnd = small_edits[1][2] if len(small_edits) >= 2 else 0

        inv_no_hwnd = 0
        for c in kids:
            if get_class(c) == "TEdit" and not is_enabled(c) and get_rect(c).top < fr.top + 60:
                inv_no_hwnd = c
                break

        btns: dict[str, int] = {}
        for c in kids:
            if get_class(c) == "TsBitBtn":
                txt = get_text(c).strip()
                if "F11" in txt:
                    btns["pay_f11"] = c
                elif "F9" in txt:
                    btns["save_f9"] = c
                elif "F10" in txt:
                    btns["new_f10"] = c
                elif "F12" in txt:
                    btns["save_new_f12"] = c
                elif "حذف الفاتورة" in txt:
                    btns["delete_inv"] = c
                elif "رجوع" in txt:
                    btns["back"] = c

        return {
            "search": search_hwnd,
            "qty": qty_hwnd,
            "price": price_hwnd,
            "account": account_hwnd,
            "notes": notes_hwnd,
            "invoice_no": inv_no_hwnd,
            **btns,
        }

    def _set_dbedit(self, hwnd: int, value: str) -> None:
        real_click(hwnd)
        time.sleep(0.08)
        set_text(hwnd, value)
        time.sleep(0.06)
        if get_text(hwnd).strip() != value.strip():
            type_unicode(hwnd, value)
            time.sleep(0.06)
        press_key(hwnd, VK_TAB)
        time.sleep(0.06)

    def _close_account_card_if_open(self, pid: int, acc_form: int, main_hwnd: int) -> None:
        self.dismiss_blocking_popups(pid, main_hwnd=main_hwnd, timeout=1.2)
        for _ in range(2):
            cancel_btn = next(
                (
                    c
                    for c in enum_children(acc_form)
                    if is_visible(c) and get_class(c) == "TsBitBtn" and get_text(c).strip() == "تراجع"
                ),
                None,
            )
            if not cancel_btn:
                return
            real_click(cancel_btn)
            time.sleep(0.3)
            # If closing a dirty card pops up a confirm-discard dialog, confirm 'نعم'
            self.dismiss_dialogs(
                pid,
                accept=True,
                timeout=0.8,
                prefer_buttons=("نعم", "موافق", "OK", "Yes"),
                main_hwnd=main_hwnd,
            )
            closed = wait_until(
                lambda: not any(
                    is_visible(c) and get_class(c) == "TsBitBtn" and get_text(c).strip() == "تراجع"
                    for c in enum_children(acc_form)
                ),
                timeout=1.5,
                interval=0.1,
            )
            if closed:
                return

    def read_existing_account_names(self, acc_form: int) -> List[str]:
        """Reads all account names currently visible in TAccountsForm's grid to prevent duplicates."""
        try:
            fr = get_rect(acc_form)
            # Clear search box if non-empty so we inspect the full accounts list
            search_edit = next(
                (
                    c
                    for c in enum_children(acc_form)
                    if is_visible(c)
                    and get_class(c) == "TEdit"
                    and get_rect(c).top < fr.top + 130
                    and get_rect(c).left > fr.left + 1400
                ),
                None,
            )
            if search_edit and get_text(search_edit).strip():
                real_click(search_edit)
                time.sleep(0.06)
                set_text(search_edit, "")
                press_key(search_edit, VK_RETURN)
                time.sleep(0.35)
            rows = self.read_grid_rows(acc_form, min_width=400, timeout=1.2)
        except Exception as exc:
            logger.debug("Could not read accounts grid before create: %s", exc)
            return []

        names: List[str] = []
        seen: set[str] = set()
        for r in rows:
            val = normalize_label(r.get("اسم الحساب") or "")
            if not val:
                for rk, rv in r.items():
                    if "اسم الحساب" in rk and rv.strip():
                        val = normalize_label(rv)
                        break
            if val and val not in seen:
                seen.add(val)
                names.append(val)
        return names

    def ensure_customer_exists(
        self, pid: int, main_hwnd: int, name: str, phone: str = "", address: str = "", notes: str = ""
    ) -> str:
        target_name = normalize_label(name)
        self.last_discovered_accounts = []
        self._last_main_hwnd = main_hwnd

        # Clear any stuck popup BEFORE opening/reading accounts
        self.dismiss_blocking_popups(pid, main_hwnd=main_hwnd, timeout=1.5)
        acc_form = self.ensure_accounts_tab(main_hwnd)
        time.sleep(0.25)

        # Ensure any leftover new-account card is closed first
        self._close_account_card_if_open(pid, acc_form, main_hwnd)

        # Read existing accounts straight from Sahl so we NEVER re-create an account that already exists
        existing_names = self.read_existing_account_names(acc_form)
        self.last_discovered_accounts = list(existing_names)
        existing_norm = {n.casefold() for n in existing_names}
        if target_name.casefold() in existing_norm:
            logger.info("Account already exists in Sahl grid (skipping create): %s", target_name)
            return target_name

        fr = get_rect(acc_form)
        def _find_new_btn() -> Optional[int]:
            return next(
                (c for c in enum_children(acc_form) if is_visible(c) and get_class(c) == "TsBitBtn" and get_text(c).strip() == "جديد"),
                None,
            )

        def _find_save_btn() -> Optional[int]:
            return next(
                (c for c in enum_children(acc_form) if is_visible(c) and get_class(c) == "TsBitBtn" and get_text(c).strip() == "حفظ"),
                None,
            )

        new_btn = _find_new_btn()
        if not new_btn:
            self._close_account_card_if_open(pid, acc_form, main_hwnd)
            new_btn = _find_new_btn()
        if not new_btn:
            raise SahlError("لم يتم العثور على زر 'جديد' في تبويب الحسابات.")

        opened = False
        for attempt in range(2):
            self.dismiss_blocking_popups(pid, main_hwnd=main_hwnd, timeout=0.8)
            force_focus_window(main_hwnd, make_topmost=True, retries=2)
            nb = _find_new_btn() or new_btn
            real_click(nb)
            if wait_until(lambda: _find_save_btn() is not None, timeout=3.5, interval=0.12):
                opened = True
                break
            logger.warning("Account card did not open on attempt %d; recovering...", attempt + 1)
            self._close_account_card_if_open(pid, acc_form, main_hwnd)

        if not opened:
            raise SahlError("لم تفتح بطاقة إنشاء الحساب الجديد.")

        card_kids = [c for c in enum_children(acc_form) if is_visible(c)]
        name_edits = sorted(
            [
                (get_rect(c).right - get_rect(c).left, c)
                for c in card_kids
                if get_class(c) == "TDBEdit" and get_rect(c).top < fr.top + 220
            ],
            reverse=True,
        )
        if not name_edits:
            self._close_account_card_if_open(pid, acc_form, main_hwnd)
            raise SahlError("حقل اسم الحساب (TDBEdit) غير موجود.")
        self._set_dbedit(name_edits[0][1], target_name)

        client_radio = next(
            (c for c in card_kids if get_class(c) == "TRadioButton" and get_text(c).strip() == "عميل"),
            None,
        )
        if client_radio:
            real_click(client_radio)
            time.sleep(0.08)

        contact_edits = sorted(
            [
                (get_rect(c).top, c)
                for c in card_kids
                if get_class(c) == "TDBEdit"
                and get_rect(c).left > fr.left + 1100
                and get_rect(c).top > fr.top + 400
            ],
            key=lambda t: t[0],
        )
        if phone and len(contact_edits) >= 1:
            self._set_dbedit(contact_edits[0][1], phone)
        if address and len(contact_edits) >= 3:
            self._set_dbedit(contact_edits[2][1], address[:180])

        if phone:
            code_edits = sorted(
                [
                    (get_rect(c).top, c)
                    for c in card_kids
                    if get_class(c) == "TDBEdit"
                    and fr.left + 750 < get_rect(c).left < fr.left + 1080
                    and fr.top + 220 < get_rect(c).top < fr.top + 380
                ],
                key=lambda t: t[0],
            )
            if code_edits:
                self._set_dbedit(code_edits[0][1], phone)

        if notes:
            memo = next((c for c in card_kids if get_class(c) == "TDBMemo"), None)
            if memo:
                real_click(memo)
                time.sleep(0.06)
                set_text(memo, notes)

        save_btn = _find_save_btn()
        if not save_btn:
            raise SahlError("زر 'حفظ' غير موجود في بطاقة الحساب.")
        real_click(save_btn)
        time.sleep(0.55)

        # IMPORTANT: If Sahl shows TPopupConfirmForm (e.g. duplicate account warning),
        # ALWAYS click 'لا' / 'تراجع' so we NEVER create a duplicate account!
        msgs = self.dismiss_dialogs(
            pid,
            accept=False,
            timeout=1.4,
            prefer_buttons=("لا", "تراجع", "إلغاء", "الغاء", "موافق", "OK"),
            main_hwnd=main_hwnd,
        )
        if msgs:
            logger.info("Account save popup handled safely (no duplicate created): %s", msgs)

        # Close the account card cleanly if still open and verify no modal popup remains
        self._close_account_card_if_open(pid, acc_form, main_hwnd)

        remaining_popups = self._find_visible_dialogs(pid, main_hwnd=main_hwnd)
        if remaining_popups:
            raise SahlError("بقيت رسالة تأكيد مفتوحة في شاشة الحسابات بعد محاولة الإغلاق.")

        if target_name not in self.last_discovered_accounts:
            self.last_discovered_accounts.append(target_name)
        return target_name

    def leave_payment_card_if_open(self, inv_form: int) -> None:
        back = next(
            (
                c
                for c in enum_children(inv_form)
                if is_visible(c) and get_class(c) == "TsBitBtn" and get_text(c).strip() == "رجوع"
            ),
            None,
        )
        if back:
            real_click(back)
            time.sleep(0.35)

    def select_account_on_invoice(self, pid: int, account_hwnd: int, lookup_text: str) -> None:
        if not account_hwnd or not lookup_text:
            return
        real_click(account_hwnd)
        time.sleep(0.1)
        set_text(account_hwnd, lookup_text)
        time.sleep(0.3)
        press_key(account_hwnd, VK_RETURN)
        time.sleep(0.4)
        for hwnd in enum_top_windows(pid=pid, visible_only=True):
            if get_class(hwnd) in ("TPopupDataList", "TDBLookupListBox", "TPopupListbox"):
                press_key(hwnd, VK_RETURN)
                time.sleep(0.25)
        self.dismiss_dialogs(pid, accept=True, timeout=0.4, main_hwnd=self._last_main_hwnd)

    def add_invoice_line(
        self,
        pid: int,
        ctrl: dict[str, int],
        barcode: str = "",
        qty: float = 1,
        price: float = -1,
        code: str = "",
        barcodes: Optional[List[str]] = None,
    ) -> str:
        raw_list = [barcode] + list(barcodes or []) + [code]
        candidates = []
        for v in raw_list:
            s = str(v or "").strip()
            if s and s not in candidates:
                candidates.append(s)
        if not candidates:
            raise SahlError("الصنف بدون باركود أو كود.")

        matched_term = ""
        for term in candidates:
            check_abort()
            real_click(ctrl["search"])
            time.sleep(0.08)
            set_text(ctrl["search"], term)
            time.sleep(0.25)
            press_key(ctrl["search"], VK_RETURN)
            time.sleep(0.55)
            self.dismiss_dialogs(pid, accept=True, timeout=0.35, main_hwnd=self._last_main_hwnd)

            loaded_text = get_text(ctrl["search"]).strip()
            loaded_price = parse_num(get_text(ctrl["price"]))
            if loaded_text and (loaded_text != term or loaded_price > 0):
                matched_term = term
                break

        if not matched_term:
            raise SahlError(f"لم يتم العثور على الصنف في سهل بالباركود/الكود: {candidates}")

        set_text(ctrl["qty"], format_num(qty))
        time.sleep(0.1)
        press_key(ctrl["qty"], VK_RETURN)
        time.sleep(0.2)

        if price >= 0:
            set_text(ctrl["price"], format_num(price))
            time.sleep(0.1)
        press_key(ctrl["price"], VK_RETURN)

        cleared = wait_until(lambda: get_text(ctrl["search"]).strip() == "", timeout=3.0)
        if not cleared:
            press_key(ctrl["price"], VK_RETURN)
            cleared = wait_until(lambda: get_text(ctrl["search"]).strip() == "", timeout=2.0)
        if not cleared:
            raise SahlError(f"تعذر إضافة السطر '{matched_term}' إلى جدول الفاتورة.")
        logger.info("Added line: %s | qty=%s | price=%s", matched_term, qty, price)
        return matched_term

    def get_payment_card_controls(self, inv_form: int) -> tuple[int, dict[str, int]]:
        amount_hwnd = 0
        buttons: dict[str, int] = {}
        for c in enum_children(inv_form):
            if not is_visible(c):
                continue
            cls = get_class(c)
            if cls == "TEdit":
                r = get_rect(c)
                if 200 <= r.top <= 310 and (r.right - r.left) >= 180:
                    amount_hwnd = c
            elif cls == "TsBitBtn":
                txt = get_text(c).strip()
                if txt:
                    buttons[txt] = c
        return amount_hwnd, buttons

    def resolve_treasury_button(self, payment_method: str, buttons: dict[str, int]) -> tuple[str, int]:
        preferred = self.treasury_map.get(payment_method.lower(), "")
        candidates = [preferred] + [f for f in self.treasury_fallbacks if f != preferred]
        for name in candidates:
            if name and name in buttons:
                if name != preferred and preferred:
                    logger.warning("Treasury '%s' not found; falling back to '%s'.", preferred, name)
                return name, buttons[name]
        if preferred:
            for txt, hwnd in buttons.items():
                if preferred in txt or txt in preferred:
                    return txt, hwnd
        raise SahlError(f"لم يتم العثور على زر خزينة مطابق لـ '{payment_method}'. المتاح: {list(buttons.keys())}")

    def apply_payment_split(
        self,
        inv_form: int,
        payment_method: str,
        paid_amount: float,
        remaining_amount: float,
    ) -> str:
        amount_hwnd, pay_btns = self.get_payment_card_controls(inv_form)
        if not amount_hwnd:
            raise SahlError("شاشة السداد F11 غير مفتوحة.")

        is_credit = remaining_amount > 0.01
        if paid_amount > 0.01 and not is_credit:
            t_name, t_hwnd = self.resolve_treasury_button(payment_method, pay_btns)
            set_text(amount_hwnd, format_num(paid_amount))
            time.sleep(0.12)
            real_click(t_hwnd)
            time.sleep(0.45)
            return t_name

        if paid_amount <= 0.01 and is_credit:
            credit_btn = pay_btns.get("آجل")
            if not credit_btn:
                raise SahlError("زر 'آجل' غير موجود في شاشة السداد F11.")
            set_text(amount_hwnd, format_num(remaining_amount))
            time.sleep(0.12)
            real_click(credit_btn)
            time.sleep(0.45)
            return "آجل"

        # Partial split
        t_name, t_hwnd = self.resolve_treasury_button(payment_method, pay_btns)
        credit_btn = pay_btns.get("آجل")
        if not credit_btn:
            raise SahlError("زر 'آجل' غير موجود في شاشة السداد F11.")

        set_text(amount_hwnd, format_num(paid_amount))
        time.sleep(0.12)
        real_click(t_hwnd)
        time.sleep(0.45)

        now_due = parse_num(get_text(amount_hwnd))
        if now_due > 0.01:
            set_text(amount_hwnd, format_num(now_due))
            time.sleep(0.1)
            real_click(credit_btn)
            time.sleep(0.45)
        return f"{t_name} ({format_num(paid_amount)}) + آجل ({format_num(remaining_amount)})"
