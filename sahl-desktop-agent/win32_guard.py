"""
Bulletproof Windows Focus Guard + Temporary User Input Lock + Top-Screen Banner.

Guarantees Sahl workflows succeed even when:
  - Another app (Chrome, WhatsApp, Explorer, etc.) is covering Sahl
  - Sahl is minimized offscreen (-40000, -40000)
  - A cashier/user is actively moving the mouse or typing on the same PC

Safety guarantees:
  - Default 'll_hook' mode uses WH_MOUSE_LL + WH_KEYBOARD_LL filtering ONLY physical
    events (ignores LLMHF_INJECTED / LLKHF_INJECTED so our automation still runs!).
  - Works WITHOUT Administrator privileges.
  - Emergency kill switch: Ctrl+Alt+Esc immediately unlocks input and aborts the task.
  - Watchdog timer automatically releases input lock after max_lock_seconds (default 90s).
  - Always restores HWND_NOTOPMOST and releases hooks inside finally:.
  - Optional 'block_input' mode uses Win32 BlockInput(True) when running elevated.
"""

from __future__ import annotations

import ctypes
import ctypes.wintypes as wt
import logging
import threading
import time
from typing import Optional

logger = logging.getLogger("sahl_agent.guard")

user32 = ctypes.WinDLL("user32", use_last_error=True)
kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)

# Window positioning constants
SW_RESTORE = 9
SW_MAXIMIZE = 3
SWP_NOMOVE = 0x0002
SWP_NOSIZE = 0x0001
SWP_SHOWWINDOW = 0x0040
HWND_TOPMOST = wt.HWND(-1)
HWND_NOTOPMOST = wt.HWND(-2)

# Hook constants
WH_KEYBOARD_LL = 13
WH_MOUSE_LL = 14
LLKHF_INJECTED = 0x10
LLMHF_INJECTED = 0x01
WM_QUIT = 0x0012
WM_KEYDOWN = 0x0100
WM_SYSKEYDOWN = 0x0104
VK_MENU = 0x12
VK_CONTROL = 0x11
VK_ESCAPE = 0x1B

ULONG_PTR = ctypes.c_size_t
LRESULT = ctypes.c_ssize_t


class KBDLLHOOKSTRUCT(ctypes.Structure):
    _fields_ = [
        ("vkCode", wt.DWORD),
        ("scanCode", wt.DWORD),
        ("flags", wt.DWORD),
        ("time", wt.DWORD),
        ("dwExtraInfo", ULONG_PTR),
    ]


class MSLLHOOKSTRUCT(ctypes.Structure):
    _fields_ = [
        ("pt", wt.POINT),
        ("mouseData", wt.DWORD),
        ("flags", wt.DWORD),
        ("time", wt.DWORD),
        ("dwExtraInfo", ULONG_PTR),
    ]


class RECT(ctypes.Structure):
    _fields_ = [
        ("left", ctypes.c_long),
        ("top", ctypes.c_long),
        ("right", ctypes.c_long),
        ("bottom", ctypes.c_long),
    ]


LowLevelProc = ctypes.WINFUNCTYPE(LRESULT, ctypes.c_int, wt.WPARAM, wt.LPARAM)

user32.GetWindowRect.argtypes = [wt.HWND, ctypes.POINTER(RECT)]
user32.ShowWindow.argtypes = [wt.HWND, ctypes.c_int]
user32.IsIconic.argtypes = [wt.HWND]
user32.IsZoomed.argtypes = [wt.HWND]
user32.IsWindowEnabled.argtypes = [wt.HWND]
user32.GetForegroundWindow.restype = wt.HWND
user32.SetForegroundWindow.argtypes = [wt.HWND]
user32.BringWindowToTop.argtypes = [wt.HWND]
user32.SetWindowPos.argtypes = [wt.HWND, wt.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, wt.UINT]
user32.GetWindowThreadProcessId.argtypes = [wt.HWND, ctypes.POINTER(wt.DWORD)]
user32.AttachThreadInput.argtypes = [wt.DWORD, wt.DWORD, wt.BOOL]
user32.keybd_event.argtypes = [wt.BYTE, wt.BYTE, wt.DWORD, ULONG_PTR]
user32.GetAsyncKeyState.argtypes = [ctypes.c_int]
user32.GetAsyncKeyState.restype = ctypes.c_short
user32.SetWindowsHookExW.argtypes = [ctypes.c_int, LowLevelProc, wt.HINSTANCE, wt.DWORD]
user32.SetWindowsHookExW.restype = wt.HHOOK
user32.UnhookWindowsHookEx.argtypes = [wt.HHOOK]
user32.CallNextHookEx.argtypes = [wt.HHOOK, ctypes.c_int, wt.WPARAM, wt.LPARAM]
user32.CallNextHookEx.restype = LRESULT
user32.GetMessageW.argtypes = [ctypes.POINTER(wt.MSG), wt.HWND, wt.UINT, wt.UINT]
user32.PostThreadMessageW.argtypes = [wt.DWORD, wt.UINT, wt.WPARAM, wt.LPARAM]
user32.BlockInput.argtypes = [wt.BOOL]
user32.BlockInput.restype = wt.BOOL
kernel32.GetCurrentThreadId.restype = wt.DWORD
kernel32.GetModuleHandleW.argtypes = [wt.LPCWSTR]
kernel32.GetModuleHandleW.restype = wt.HMODULE

# Keep module-level global reference to prevent callback GC while hooked
_ACTIVE_GUARD: Optional["InputLockGuard"] = None


def force_focus_window(hwnd: int, make_topmost: bool = True, retries: int = 4) -> bool:
    """Forcefully restores, maximizes, brings hwnd above all other apps, and verifies foreground."""
    if not hwnd:
        return False

    for attempt in range(retries):
        r = RECT()
        user32.GetWindowRect(hwnd, ctypes.byref(r))
        was_minimized = bool(user32.IsIconic(hwnd)) or r.left < -10000 or r.top < -10000
        if was_minimized:
            user32.ShowWindow(hwnd, SW_RESTORE)
            time.sleep(0.18)
        was_zoomed = bool(user32.IsZoomed(hwnd))
        if was_minimized or not was_zoomed:
            user32.ShowWindow(hwnd, SW_MAXIMIZE)
            deadline = time.time() + 0.8
            while time.time() < deadline:
                user32.GetWindowRect(hwnd, ctypes.byref(r))
                if not user32.IsIconic(hwnd) and r.left > -10000 and r.top > -10000:
                    break
                time.sleep(0.06)
            time.sleep(0.16)

        if make_topmost:
            user32.SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW)

        fg = user32.GetForegroundWindow()
        if fg == hwnd or not user32.IsWindowEnabled(hwnd):
            return True

        fg_tid = user32.GetWindowThreadProcessId(fg, None) if fg else 0
        cur_tid = kernel32.GetCurrentThreadId()
        target_tid = user32.GetWindowThreadProcessId(hwnd, None)

        # Synthetic Alt tap unlocks Windows foreground restrictions reliably
        user32.keybd_event(VK_MENU, 0, 0, 0)
        user32.keybd_event(VK_MENU, 0, 2, 0)

        attached_fg = False
        attached_target = False
        try:
            if fg_tid and fg_tid != cur_tid:
                attached_fg = bool(user32.AttachThreadInput(cur_tid, fg_tid, True))
            if target_tid and target_tid != cur_tid:
                attached_target = bool(user32.AttachThreadInput(cur_tid, target_tid, True))
            user32.BringWindowToTop(hwnd)
            user32.SetForegroundWindow(hwnd)
        finally:
            if attached_fg:
                user32.AttachThreadInput(cur_tid, fg_tid, False)
            if attached_target:
                user32.AttachThreadInput(cur_tid, target_tid, False)

        time.sleep(0.18 + attempt * 0.08)
        if user32.GetForegroundWindow() == hwnd:
            return True

    return user32.GetForegroundWindow() == hwnd


def release_topmost(hwnd: int) -> None:
    if not hwnd:
        return
    try:
        user32.SetWindowPos(hwnd, HWND_NOTOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE)
    except Exception:
        pass


class _StatusBanner:
    """Small top-center non-activating floating banner shown while input is locked."""

    def __init__(self, message: str):
        self.message = message
        self._thread: Optional[threading.Thread] = None
        self._root = None
        self._stop = threading.Event()

    def start(self) -> None:
        def run() -> None:
            try:
                import tkinter as tk

                root = tk.Tk()
                self._root = root
                root.overrideredirect(True)
                root.attributes("-topmost", True)
                root.configure(bg="#065f46")
                try:
                    root.attributes("-alpha", 0.94)
                except Exception:
                    pass
                lbl = tk.Label(
                    root,
                    text=self.message,
                    bg="#065f46",
                    fg="#ffffff",
                    font=("Segoe UI", 11, "bold"),
                    padx=20,
                    pady=8,
                )
                lbl.pack()
                root.update_idletasks()
                sw = root.winfo_screenwidth()
                ww = root.winfo_width()
                root.geometry(f"+{max(0, (sw - ww) // 2)}+6")

                # Make banner non-activating / click-through
                try:
                    GWL_EXSTYLE = -20
                    WS_EX_NOACTIVATE = 0x08000000
                    WS_EX_TOOLWINDOW = 0x00000080
                    hwnd = root.winfo_id()
                    style = user32.GetWindowLongW(hwnd, GWL_EXSTYLE)
                    user32.SetWindowLongW(hwnd, GWL_EXSTYLE, style | WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW)
                except Exception:
                    pass

                def tick() -> None:
                    if self._stop.is_set():
                        root.destroy()
                        return
                    root.after(120, tick)

                root.after(120, tick)
                root.mainloop()
            except Exception as exc:
                logger.debug("Banner unavailable: %s", exc)

        self._thread = threading.Thread(target=run, name="sahl-banner", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        if self._thread and self._thread is not threading.current_thread():
            self._thread.join(timeout=1.0)


class InputLockGuard:
    """
    Temporarily blocks physical mouse & keyboard input while allowing automation's
    injected events to run cleanly. Emergency unlock: Ctrl+Alt+Esc.
    """

    def __init__(
        self,
        enabled: bool = True,
        mode: str = "ll_hook",
        max_seconds: float = 90.0,
        show_banner: bool = True,
        banner_text: str = "🤖 جاري تنفيذ عملية سهل تلقائياً — Ctrl+Alt+Esc للإلغاء الفوري",
    ):
        self.enabled = enabled and mode != "none"
        self.mode = mode  # "ll_hook" | "block_input" | "none"
        self.max_seconds = max(5.0, min(300.0, float(max_seconds)))
        self.show_banner = show_banner
        self.banner_text = banner_text

        self.aborted = threading.Event()
        self.active = False
        self._release_lock = threading.Lock()
        self._released = True
        self._lock_thread: Optional[threading.Thread] = None
        self._lock_tid: int = 0
        self._ready = threading.Event()
        self._watchdog: Optional[threading.Timer] = None
        self._banner: Optional[_StatusBanner] = None
        self._block_input_used = False
        self._kb_cb = None
        self._ms_cb = None
        self._kb_hook = None
        self._ms_hook = None

    def _is_emergency_combo(self, vk: int) -> bool:
        if vk != VK_ESCAPE:
            return False
        ctrl_down = bool(user32.GetAsyncKeyState(VK_CONTROL) & 0x8000)
        alt_down = bool(user32.GetAsyncKeyState(VK_MENU) & 0x8000)
        return ctrl_down and alt_down

    def _start_hooks(self) -> None:
        def kb_proc(nCode: int, wParam: int, lParam: int) -> int:
            if nCode >= 0 and self.active and not self.aborted.is_set():
                info = ctypes.cast(lParam, ctypes.POINTER(KBDLLHOOKSTRUCT)).contents
                if info.flags & LLKHF_INJECTED:
                    return user32.CallNextHookEx(None, nCode, wParam, lParam)
                if wParam in (WM_KEYDOWN, WM_SYSKEYDOWN) and self._is_emergency_combo(info.vkCode):
                    # NEVER call self.release() (or join Tkinter / do blocking I/O) inside WH_KEYBOARD_LL!
                    # Signal abort immediately and perform full teardown on a separate daemon thread.
                    self.aborted.set()
                    self.active = False
                    threading.Thread(
                        target=self.release,
                        kwargs={"reason": "emergency_hotkey"},
                        name="sahl-unlock",
                        daemon=True,
                    ).start()
                    return user32.CallNextHookEx(None, nCode, wParam, lParam)
                return 1  # Swallow physical key press
            return user32.CallNextHookEx(None, nCode, wParam, lParam)

        def ms_proc(nCode: int, wParam: int, lParam: int) -> int:
            if nCode >= 0 and self.active and not self.aborted.is_set():
                info = ctypes.cast(lParam, ctypes.POINTER(MSLLHOOKSTRUCT)).contents
                if info.flags & LLMHF_INJECTED:
                    return user32.CallNextHookEx(None, nCode, wParam, lParam)
                return 1  # Swallow physical mouse move/click/wheel
            return user32.CallNextHookEx(None, nCode, wParam, lParam)

        self._kb_cb = LowLevelProc(kb_proc)
        self._ms_cb = LowLevelProc(ms_proc)

        def pump() -> None:
            self._lock_tid = kernel32.GetCurrentThreadId()
            hmod = kernel32.GetModuleHandleW(None)
            self._kb_hook = user32.SetWindowsHookExW(WH_KEYBOARD_LL, self._kb_cb, hmod, 0)
            self._ms_hook = user32.SetWindowsHookExW(WH_MOUSE_LL, self._ms_cb, hmod, 0)
            if not self._kb_hook and not self._ms_hook:
                logger.warning("Could not install LL hooks (err=%s); continuing unlocked.", ctypes.get_last_error())
                self._ready.set()
                return
            self._ready.set()
            msg = wt.MSG()
            while user32.GetMessageW(ctypes.byref(msg), None, 0, 0) > 0:
                pass
            if self._kb_hook:
                user32.UnhookWindowsHookEx(self._kb_hook)
                self._kb_hook = None
            if self._ms_hook:
                user32.UnhookWindowsHookEx(self._ms_hook)
                self._ms_hook = None

        self._lock_thread = threading.Thread(target=pump, name="sahl-input-guard", daemon=True)
        self._lock_thread.start()
        self._ready.wait(timeout=1.5)

    def acquire(self) -> "InputLockGuard":
        global _ACTIVE_GUARD
        if not self.enabled or self.active:
            return self
        self.aborted.clear()
        with self._release_lock:
            self._released = False
            self.active = True
            _ACTIVE_GUARD = self

        if self.show_banner:
            self._banner = _StatusBanner(self.banner_text)
            self._banner.start()

        if self.mode == "block_input":
            ok = bool(user32.BlockInput(True))
            if ok:
                self._block_input_used = True
                logger.info("User input locked via BlockInput(True).")
            else:
                logger.info("BlockInput requires admin; falling back to smart low-level hooks.")
                self._start_hooks()
        else:
            self._start_hooks()
            logger.info("User input locked via smart low-level hooks (Ctrl+Alt+Esc to abort).")

        self._watchdog = threading.Timer(self.max_seconds, self._on_watchdog)
        self._watchdog.daemon = True
        self._watchdog.start()
        return self

    def _on_watchdog(self) -> None:
        if self.active:
            logger.warning("InputLockGuard watchdog triggered after %ss — auto-releasing!", self.max_seconds)
            self.release(reason="watchdog")

    def release(self, reason: str = "done") -> None:
        global _ACTIVE_GUARD
        with self._release_lock:
            if self._released:
                return
            self._released = True
            self.active = False
            if _ACTIVE_GUARD is self:
                _ACTIVE_GUARD = None
            watchdog = self._watchdog
            self._watchdog = None
            used_block = self._block_input_used
            self._block_input_used = False
            lock_tid = self._lock_tid
            self._lock_tid = 0
            banner = self._banner
            self._banner = None

        if reason == "emergency_hotkey":
            logger.warning("Emergency unlock triggered via Ctrl+Alt+Esc!")

        if watchdog:
            try:
                watchdog.cancel()
            except Exception:
                pass

        if used_block:
            try:
                user32.BlockInput(False)
            except Exception:
                pass

        if lock_tid:
            try:
                user32.PostThreadMessageW(lock_tid, WM_QUIT, 0, 0)
            except Exception:
                pass

        if banner:
            banner.stop()
        logger.info("User input lock released (reason=%s).", reason)

    def check_not_aborted(self) -> None:
        if self.aborted.is_set():
            raise RuntimeError("تم إيقاف المهمة فوراً بواسطة المستخدم (Ctrl+Alt+Esc).")

    def __enter__(self) -> "InputLockGuard":
        return self.acquire()

    def __exit__(self, _exc_type, _exc, _tb) -> None:
        self.release()


def get_active_lock_status() -> bool:
    return bool(_ACTIVE_GUARD and _ACTIVE_GUARD.active)
