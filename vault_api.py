"""API между JavaScript (pywebview) и Python-бэкендом."""

from __future__ import annotations

import ctypes
import json
import os
import threading
from ctypes import wintypes
from typing import Any, Callable, Iterable

import vault_crypto as crypto
import vault_db
import vault_security
from vault_db import VaultDB, VaultError

APP_VERSION = "2.0"


# ---------------------------------------------------------------------------
# Буфер обмена Windows (ctypes, без внешних зависимостей)
# ---------------------------------------------------------------------------

CF_UNICODETEXT = 13
GMEM_MOVEABLE = 0x0002


def _clipboard_handles():
    user32 = ctypes.WinDLL("user32", use_last_error=True)
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)

    user32.OpenClipboard.argtypes = [wintypes.HWND]
    user32.OpenClipboard.restype = wintypes.BOOL
    user32.EmptyClipboard.restype = wintypes.BOOL
    user32.CloseClipboard.restype = wintypes.BOOL
    user32.SetClipboardData.argtypes = [wintypes.UINT, wintypes.HANDLE]
    user32.SetClipboardData.restype = wintypes.HANDLE
    user32.GetClipboardData.argtypes = [wintypes.UINT]
    user32.GetClipboardData.restype = wintypes.HANDLE
    user32.IsClipboardFormatAvailable.argtypes = [wintypes.UINT]
    user32.IsClipboardFormatAvailable.restype = wintypes.BOOL

    kernel32.GlobalAlloc.argtypes = [wintypes.UINT, ctypes.c_size_t]
    kernel32.GlobalAlloc.restype = wintypes.HGLOBAL
    kernel32.GlobalLock.argtypes = [wintypes.HGLOBAL]
    kernel32.GlobalLock.restype = wintypes.LPVOID
    kernel32.GlobalUnlock.argtypes = [wintypes.HGLOBAL]
    kernel32.GlobalUnlock.restype = wintypes.BOOL
    kernel32.GlobalFree.argtypes = [wintypes.HGLOBAL]
    return user32, kernel32


def copy_to_clipboard(text: str) -> bool:
    try:
        user32, kernel32 = _clipboard_handles()
        payload = ("" if text is None else str(text) + "\x00").encode("utf-16-le")
        if not user32.OpenClipboard(None):
            return False
        try:
            if not user32.EmptyClipboard():
                return False
            handle = kernel32.GlobalAlloc(GMEM_MOVEABLE, len(payload))
            if not handle:
                return False
            pointer = kernel32.GlobalLock(handle)
            if not pointer:
                kernel32.GlobalFree(handle)
                return False
            try:
                ctypes.memmove(pointer, payload, len(payload))
            finally:
                kernel32.GlobalUnlock(handle)
            if not user32.SetClipboardData(CF_UNICODETEXT, handle):
                kernel32.GlobalFree(handle)
                return False
            return True
        finally:
            user32.CloseClipboard()
    except Exception:
        return False


def read_clipboard() -> str:
    try:
        user32, kernel32 = _clipboard_handles()
        if not user32.IsClipboardFormatAvailable(CF_UNICODETEXT):
            return ""
        if not user32.OpenClipboard(None):
            return ""
        try:
            handle = user32.GetClipboardData(CF_UNICODETEXT)
            if not handle:
                return ""
            pointer = kernel32.GlobalLock(handle)
            if not pointer:
                return ""
            try:
                return ctypes.wstring_at(pointer)
            finally:
                kernel32.GlobalUnlock(handle)
        finally:
            user32.CloseClipboard()
    except Exception:
        return ""


# ---------------------------------------------------------------------------
# API
# ---------------------------------------------------------------------------

class Api:
    def __init__(self) -> None:
        self.db = VaultDB()
        self._lock = threading.RLock()
        self._clipboard_lock = threading.Lock()
        self._clipboard_timer: threading.Timer | None = None
        self._clipboard_secret: str | None = None
        self._window: Any = None
        self.titlebar_callback: Callable[[str], None] | None = None

    def attach_window(self, window: Any) -> None:
        self._window = window

    # ------------------------------------------------------------------
    # Служебные
    # ------------------------------------------------------------------

    @staticmethod
    def _ok(**payload: Any) -> dict:
        return {"ok": True, **payload}

    @staticmethod
    def _err(message: str, **payload: Any) -> dict:
        return {"ok": False, "error": str(message), **payload}

    def _status(self) -> dict:
        config = vault_db.read_config()
        initialized = self.db.is_initialized()
        pin_enabled = self.db.pin_enabled()
        return {
            "initialized": initialized,
            "locked": not self.db.unlocked,
            "pinEnabled": pin_enabled,
            "pinHint": config["pin_hint"] if pin_enabled else "",
            "pinAttemptsLeft": max(0, vault_db.MAX_PIN_ATTEMPTS - self.db.pin_attempts),
            "pinLockedOut": self.db.pin_attempts >= vault_db.MAX_PIN_ATTEMPTS,
            "theme": config["theme"],
            "clipboardClearSeconds": config["clipboard_clear_seconds"],
            "lockOnMinimize": config["lock_on_minimize"],
            "accentColor": config["accent_color"],
            "compactMode": config["compact_mode"],
            "cardRadius": config["card_radius"],
            "fontSize": config["font_size"],
            "legacyAvailable": os.path.exists(vault_db.LEGACY_FILE),
            "version": APP_VERSION,
            "dataPath": vault_db.DB_FILE,
        }

    def _settings(self) -> dict:
        config = vault_db.read_config()
        return {
            **config,
            "pinEnabled": self.db.pin_enabled(),
            "pinAttemptsLeft": max(0, vault_db.MAX_PIN_ATTEMPTS - self.db.pin_attempts),
            "version": APP_VERSION,
            "dataPath": vault_db.DB_FILE,
        }

    def _apply_theme(self, theme: str) -> None:
        if self.titlebar_callback:
            try:
                self.titlebar_callback(theme)
            except Exception:
                pass

    # ------------------------------------------------------------------
    # Статус, вход, блокировка
    # ------------------------------------------------------------------

    def get_status(self) -> dict:
        with self._lock:
            return self._ok(**self._status())

    def setup(self, master_password: str) -> dict:
        with self._lock:
            try:
                imported = self.db.create_vault(master_password)
            except VaultError as exc:
                return self._err(str(exc))
            except Exception:
                return self._err("Не удалось создать сейф")
            self._apply_theme(vault_db.read_config()["theme"])
            return self._ok(imported=imported, **self._status())

    def unlock(self, master_password: str) -> dict:
        with self._lock:
            if not self.db.is_initialized():
                return self._err("Сейф не создан")
            if not isinstance(master_password, str) or not master_password:
                return self._err("Введите мастер-пароль")
            try:
                valid = self.db.unlock_master(master_password)
            except Exception:
                valid = False
            if not valid:
                return self._err("Неверный мастер-пароль")
            return self._ok(**self._status())

    def unlock_pin(self, pin: str) -> dict:
        with self._lock:
            if not self.db.is_initialized():
                return self._err("Сейф не создан")
            if not isinstance(pin, str) or not pin:
                return self._err("Введите PIN")
            result = self.db.unlock_pin(pin)
            if result == "ok":
                return self._ok(**self._status())
            if result == "locked_out":
                return self._err(
                    "Слишком много попыток. Введите мастер-пароль.",
                    lockedOut=True,
                    attemptsLeft=0,
                )
            if result == "not_set":
                return self._err("PIN не включён")
            return self._err(
                "Неверный PIN",
                attemptsLeft=max(0, vault_db.MAX_PIN_ATTEMPTS - self.db.pin_attempts),
            )

    def lock(self) -> dict:
        with self._lock:
            self.db.lock()
            self._clear_clipboard(force=True)
            return self._ok(**self._status())

    def should_lock_on_minimize(self) -> bool:
        with self._lock:
            config = vault_db.read_config()
            return bool(config["lock_on_minimize"] and self.db.unlocked)

    def handle_minimize(self) -> bool:
        """Вызывается из обработчика события minimized."""
        with self._lock:
            if not self.should_lock_on_minimize():
                return False
            self.db.lock()
            self._clear_clipboard(force=True)
            return True

    # ------------------------------------------------------------------
    # Настройки
    # ------------------------------------------------------------------

    def get_settings(self) -> dict:
        with self._lock:
            return self._ok(**self._settings())

    def update_settings(self, values: dict) -> dict:
        with self._lock:
            if not isinstance(values, dict):
                return self._err("Некорректные настройки")
            config = vault_db.read_config()
            if "theme" in values:
                theme = values.get("theme")
                if theme not in ("light", "dark", "system"):
                    return self._err("Неизвестная тема")
                config["theme"] = theme
            if "clipboardClearSeconds" in values:
                try:
                    seconds = int(values.get("clipboardClearSeconds"))
                except (TypeError, ValueError):
                    return self._err("Некорректный таймер буфера")
                if seconds not in (0, 15, 30, 60, 120):
                    return self._err("Некорректный таймер буфера")
                config["clipboard_clear_seconds"] = seconds
            if "lockOnMinimize" in values:
                config["lock_on_minimize"] = bool(values.get("lockOnMinimize"))
            if "accentColor" in values:
                accent = str(values.get("accentColor", "")).upper()
                if accent not in vault_db.ACCENT_COLORS:
                    return self._err("Некорректный цвет акцента")
                config["accent_color"] = accent
            if "compactMode" in values:
                config["compact_mode"] = bool(values.get("compactMode"))
            if "cardRadius" in values:
                radius = values.get("cardRadius")
                if radius not in ("rounded", "sharp"):
                    return self._err("Некорректная форма карточек")
                config["card_radius"] = radius
            if "fontSize" in values:
                size = values.get("fontSize")
                if size not in ("normal", "large"):
                    return self._err("Некорректный размер шрифта")
                config["font_size"] = size
            vault_db.write_config(config)
            self._apply_theme(config["theme"])
            return self._ok(**self._settings())

    def set_theme(self, theme: str) -> dict:
        return self.update_settings({"theme": theme})

    def set_pin(self, pin: str, hint: str = "") -> dict:
        with self._lock:
            try:
                self.db.set_pin(pin, hint)
            except VaultError as exc:
                return self._err(str(exc))
            except Exception:
                return self._err("Не удалось включить PIN")
            self._apply_theme(vault_db.read_config()["theme"])
            return self._ok(**self._settings())

    def change_pin(self, current_pin: str, new_pin: str, hint: str = "", master_password: str = "") -> dict:
        with self._lock:
            try:
                self.db.change_pin(current_pin, new_pin, hint, master_password)
            except VaultError as exc:
                return self._err(str(exc))
            except Exception:
                return self._err("Не удалось изменить PIN")
            return self._ok(**self._settings())

    def disable_pin(self, current_pin: str = "", master_password: str = "") -> dict:
        with self._lock:
            try:
                self.db.disable_pin(current_pin, master_password)
            except VaultError as exc:
                return self._err(str(exc))
            except Exception:
                return self._err("Не удалось отключить PIN")
            return self._ok(**self._settings())

    # ------------------------------------------------------------------
    # Данные
    # ------------------------------------------------------------------

    def get_data(self) -> dict:
        with self._lock:
            if not self.db.unlocked:
                return self._err("Сейф заблокирован", locked=True)
            try:
                data = self.db.get_data()
            except VaultError as exc:
                return self._err(str(exc))
            except Exception:
                return self._err("Не удалось загрузить данные")
            return self._ok(**data)

    def create_category(self, name: str, color: str = "", icon: str = "folder") -> dict:
        return self._mutate(lambda: self.db.create_category(name, color, icon))

    def update_category(self, category_id: str, name: str, color: str, icon: str = "folder") -> dict:
        return self._mutate(lambda: self.db.update_category(category_id, name, color, icon))

    def delete_category(self, category_id: str) -> dict:
        return self._mutate(lambda: self.db.delete_category(category_id), result=None)

    def reorder_categories(self, ids: Iterable[str]) -> dict:
        return self._mutate(lambda: self.db.reorder_categories(ids), result=None)

    def create_tag(self, name: str, color: str = "") -> dict:
        return self._mutate(lambda: self.db.create_tag(name, color))

    def update_tag(self, tag_id: str, name: str, color: str) -> dict:
        return self._mutate(lambda: self.db.update_tag(tag_id, name, color))

    def delete_tag(self, tag_id: str) -> dict:
        return self._mutate(lambda: self.db.delete_tag(tag_id), result=None)

    def create_entry(self, payload: dict) -> dict:
        return self._mutate(lambda: self.db.create_entry(payload), key="id")

    def update_entry(self, entry_id: str, payload: dict) -> dict:
        return self._mutate(lambda: self.db.update_entry(entry_id, payload), result=None)

    def delete_entry(self, entry_id: str) -> dict:
        return self._mutate(lambda: self.db.delete_entry(entry_id), result=None)

    def reorder_entries(self, ids: Iterable[str]) -> dict:
        return self._mutate(lambda: self.db.reorder_entries(ids), result=None)

    def get_entry(self, entry_id: str) -> dict:
        with self._lock:
            try:
                return self._ok(entry=self.db.get_entry(entry_id))
            except VaultError as exc:
                return self._err(str(exc))
            except Exception:
                return self._err("Не удалось открыть запись")

    def reveal_password(self, entry_id: str) -> dict:
        with self._lock:
            try:
                return self._ok(password=self.db.reveal_password(entry_id))
            except VaultError as exc:
                return self._err(str(exc))
            except Exception:
                return self._err("Не удалось расшифровать пароль")

    def get_history(self, entry_id: str) -> dict:
        with self._lock:
            try:
                return self._ok(history=self.db.get_history(entry_id))
            except VaultError as exc:
                return self._err(str(exc))
            except Exception:
                return self._err("Не удалось загрузить историю")

    def reveal_history(self, history_id: str) -> dict:
        with self._lock:
            try:
                return self._ok(password=self.db.reveal_history(history_id))
            except VaultError as exc:
                return self._err(str(exc))
            except Exception:
                return self._err("Не удалось расшифровать версию")

    def _mutate(self, action: Callable[[], Any], result: Any = "auto", key: str = "item") -> dict:
        with self._lock:
            if not self.db.unlocked:
                return self._err("Сейф заблокирован", locked=True)
            try:
                value = action()
            except VaultError as exc:
                return self._err(str(exc))
            except Exception:
                return self._err("Операция не выполнена")
            if result is None:
                return self._ok()
            if result == "auto":
                return self._ok(**{key: value})
            return self._ok(**{key: value})

    # ------------------------------------------------------------------
    # Буфер обмена
    # ------------------------------------------------------------------

    def _schedule_clipboard_clear(self, secret: str) -> int:
        seconds = vault_db.read_config().get("clipboard_clear_seconds", 0)
        with self._clipboard_lock:
            if self._clipboard_timer:
                self._clipboard_timer.cancel()
                self._clipboard_timer = None
            self._clipboard_secret = secret if seconds else None
            if not seconds:
                return 0
            timer = threading.Timer(seconds, self._clear_clipboard_after_delay)
            timer.daemon = True
            self._clipboard_timer = timer
            timer.start()
            return seconds

    def _clear_clipboard_after_delay(self) -> None:
        with self._clipboard_lock:
            secret = self._clipboard_secret
            self._clipboard_secret = None
            self._clipboard_timer = None
        if secret is not None and read_clipboard() == secret:
            copy_to_clipboard("")

    def _clear_clipboard(self, force: bool = False) -> None:
        with self._clipboard_lock:
            secret = self._clipboard_secret
            self._clipboard_secret = None
            if self._clipboard_timer:
                self._clipboard_timer.cancel()
                self._clipboard_timer = None
        if force and read_clipboard():
            copy_to_clipboard("")
        elif secret is not None and read_clipboard() == secret:
            copy_to_clipboard("")

    def copy_text(self, text: str) -> dict:
        if text is None or text == "":
            return self._err("Нечего копировать")
        ok = copy_to_clipboard(str(text)[:4096])
        if not ok:
            return self._err("Не удалось скопировать")
        return self._ok()

    def copy(self, text: str) -> bool:
        """Совместимость со старым вызовом."""
        return bool(self.copy_text(text).get("ok"))

    def copy_password(self, entry_id: str) -> dict:
        with self._lock:
            try:
                password = self.db.reveal_password(entry_id)
            except VaultError as exc:
                return self._err(str(exc))
            except Exception:
                return self._err("Не удалось расшифровать пароль")
        if not password:
            return self._err("Пароль не указан")
        if not copy_to_clipboard(password):
            return self._err("Не удалось скопировать")
        seconds = self._schedule_clipboard_clear(password)
        return self._ok(clearAfter=seconds)

    def copy_history(self, history_id: str) -> dict:
        with self._lock:
            try:
                password = self.db.reveal_history(history_id)
            except VaultError as exc:
                return self._err(str(exc))
            except Exception:
                return self._err("Не удалось расшифровать версию")
        if not password:
            return self._err("Пароль не указан")
        if not copy_to_clipboard(password):
            return self._err("Не удалось скопировать")
        seconds = self._schedule_clipboard_clear(password)
        return self._ok(clearAfter=seconds)

    # ------------------------------------------------------------------
    # Генератор и оценка надёжности
    # ------------------------------------------------------------------

    def check_password(self, password: str, user_inputs: Iterable[str] | None = None) -> dict:
        try:
            password = "" if password is None else str(password)[:1024]
            return self._ok(strength=vault_security.check_password(password, user_inputs))
        except Exception:
            return self._err("Не удалось оценить пароль")

    def generate_password(self, options: dict | None = None) -> dict:
        options = options if isinstance(options, dict) else {}
        try:
            result = vault_security.generate_password(
                length=options.get("length", 20),
                use_lower=bool(options.get("lower", True)),
                use_upper=bool(options.get("upper", True)),
                use_digits=bool(options.get("digits", True)),
                use_symbols=bool(options.get("symbols", True)),
                exclude_similar=bool(options.get("excludeSimilar", True)),
                user_inputs=options.get("userInputs") or [],
            )
        except ValueError as exc:
            return self._err(str(exc))
        except Exception:
            return self._err("Не удалось сгенерировать пароль")
        return self._ok(**result)

    # ------------------------------------------------------------------
    # Резервные копии
    # ------------------------------------------------------------------

    def export_backup(self) -> dict:
        with self._lock:
            try:
                path = self.db.export_backup()
            except VaultError as exc:
                return self._err(str(exc))
            except Exception:
                return self._err("Не удалось создать резервную копию")
            return self._ok(path=path)

    def import_legacy(self, raw_json: str) -> dict:
        with self._lock:
            if not self.db.unlocked:
                return self._err("Сейф заблокирован")
            try:
                data = json.loads(raw_json) if isinstance(raw_json, str) else raw_json
            except (TypeError, ValueError):
                return self._err("Файл повреждён или это не JSON")
            try:
                result = self.db.import_legacy_data(data)
            except VaultError as exc:
                return self._err(str(exc))
            except Exception:
                return self._err("Не удалось импортировать данные")
            return self._ok(**result)


# Для обратной совместимости со старым app.py
VaultApi = Api
