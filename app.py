"""Сейф — локальный менеджер паролей для Windows."""

from __future__ import annotations

import ctypes
import os
import sys
import time

import webview

import vault_db
from vault_api import Api

APP_TITLE = "Сейф паролей"
APP_DIR = vault_db.APP_DIR


def resource_path(name: str) -> str:
    base = getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(__file__)))
    return os.path.join(base, name)


# ---------------------------------------------------------------------------
# Системная тема и заголовок окна
# ---------------------------------------------------------------------------

def system_theme() -> str:
    try:
        import winreg

        key = winreg.OpenKey(
            winreg.HKEY_CURRENT_USER,
            r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize",
        )
        try:
            value, _ = winreg.QueryValueEx(key, "AppsUseLightTheme")
        finally:
            winreg.CloseKey(key)
        return "light" if int(value) else "dark"
    except Exception:
        return "dark"


def resolve_theme(theme: str) -> str:
    if theme == "system":
        return system_theme()
    return "dark" if theme == "dark" else "light"


def apply_titlebar(theme_setting: str, wait: bool = False) -> None:
    """Строгая системная рамка: светлая или тёмная, без градиентов."""
    try:
        user32 = ctypes.windll.user32
        dwmapi = ctypes.windll.dwmapi

        hwnd = 0
        attempts = 100 if wait else 1
        for _ in range(attempts):
            hwnd = user32.FindWindowW(None, APP_TITLE)
            if hwnd:
                break
            time.sleep(0.05)
        if not hwnd:
            return

        palette = {
            "dark": (0x00121212, 0x003A3A3C, 0x00F5F5F7),
            "light": (0x00FFFFFF, 0x00E5E5EA, 0x001D1D1F),
        }
        caption, border, text = palette[resolve_theme(theme_setting)]

        DWMWA_USE_IMMERSIVE_DARK_MODE = 20
        DWMWA_BORDER_COLOR = 34
        DWMWA_CAPTION_COLOR = 35
        DWMWA_TEXT_COLOR = 36

        dark = ctypes.c_int(1 if resolve_theme(theme_setting) == "dark" else 0)
        dwmapi.DwmSetWindowAttribute(hwnd, DWMWA_USE_IMMERSIVE_DARK_MODE, ctypes.byref(dark), ctypes.sizeof(dark))
        for attribute, color in (
            (DWMWA_CAPTION_COLOR, caption),
            (DWMWA_BORDER_COLOR, border),
            (DWMWA_TEXT_COLOR, text),
        ):
            value = ctypes.c_int(color)
            dwmapi.DwmSetWindowAttribute(hwnd, attribute, ctypes.byref(value), ctypes.sizeof(value))
    except Exception:
        pass


# ---------------------------------------------------------------------------
# Запуск
# ---------------------------------------------------------------------------

def main() -> None:
    try:
        ctypes.windll.shcore.SetProcessDpiAwareness(1)
    except Exception:
        try:
            ctypes.windll.user32.SetProcessDPIAware()
        except Exception:
            pass

    try:
        ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID("PasswordVault.Safe.2")
    except Exception:
        pass

    config = vault_db.read_config()
    background = "#121212" if resolve_theme(config["theme"]) == "dark" else "#FFFFFF"

    api = Api()
    api.titlebar_callback = lambda theme: apply_titlebar(theme, wait=False)

    window = webview.create_window(
        APP_TITLE,
        url=resource_path("index.html"),
        js_api=api,
        width=1180,
        height=780,
        min_size=(960, 620),
        background_color=background,
        text_select=True,
    )
    api.attach_window(window)

    def on_minimized() -> None:
        if not api.handle_minimize():
            return
        try:
            window.evaluate_js("window.__vaultOnMinimized && window.__vaultOnMinimized();")
        except Exception:
            pass

    def on_restored() -> None:
        try:
            window.evaluate_js("window.__vaultOnRestored && window.__vaultOnRestored();")
        except Exception:
            pass

    def on_closing() -> None:
        try:
            api._clear_clipboard(force=False)
        except Exception:
            pass
        try:
            api.db.lock()
        except Exception:
            pass

    try:
        window.events.minimized += on_minimized
        window.events.restored += on_restored
        window.events.closing += on_closing
    except Exception:
        pass

    webview.start(lambda: apply_titlebar(vault_db.read_config()["theme"], wait=True),
                  debug=bool(os.environ.get("VAULT_DEBUG")))


if __name__ == "__main__":
    main()
