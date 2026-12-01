"""SQLite-хранилище сейфа.

Пароли и заметки шифруются на уровне приложения (AES-256-GCM) до записи в БД.
В таблицах лежат только шифротексты; ключ данных (DEK) существует лишь в
памяти после разблокировки.
"""

from __future__ import annotations

import base64
import datetime
import json
import re
import os
import shutil
import sqlite3
import time
import uuid
from contextlib import contextmanager
from typing import Any, Iterable

import vault_crypto as crypto

APP_DIR = os.path.join(os.environ.get("LOCALAPPDATA", os.path.expanduser("~")), "PasswordVault")
DB_FILE = os.path.join(APP_DIR, "vault.db")
LEGACY_FILE = os.path.join(APP_DIR, "data.json")
CONFIG_FILE = os.path.join(APP_DIR, "config.json")

MAX_HISTORY = 10
MAX_PIN_ATTEMPTS = 5

CATEGORY_COLORS = [
    "#007AFF", "#34C759", "#FF9500", "#FF3B30", "#AF52DE",
    "#5856D6", "#00C7BE", "#FF2D55", "#8E8E93", "#A2845E",
]

DEFAULT_CONFIG = {
    "theme": "system",
    "clipboard_clear_seconds": 0,
    "lock_on_minimize": True,
    "pin_hint": "",
    "accent_color": "#007AFF",
    "compact_mode": False,
    "card_radius": "rounded",
    "font_size": "normal",
}

ACCENT_COLORS = {
    "#007AFF", "#34C759", "#FF9500", "#AF52DE",
    "#FF2D55", "#FF3B30", "#00C7BE", "#5856D6",
}

SCHEMA = """
CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS categories (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '#007AFF',
    icon TEXT NOT NULL DEFAULT 'folder',
    position INTEGER NOT NULL DEFAULT 0,
    created INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS entries (
    id TEXT PRIMARY KEY,
    category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
    service TEXT NOT NULL DEFAULT '',
    login TEXT NOT NULL DEFAULT '',
    password_enc TEXT NOT NULL DEFAULT '',
    note_enc TEXT NOT NULL DEFAULT '',
    url TEXT NOT NULL DEFAULT '',
    position INTEGER NOT NULL DEFAULT 0,
    created INTEGER NOT NULL,
    updated INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS tags (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '#8E8E93',
    created INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS entry_tags (
    entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
    tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (entry_id, tag_id)
);

CREATE TABLE IF NOT EXISTS password_history (
    id TEXT PRIMARY KEY,
    entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
    encrypted_password TEXT NOT NULL,
    changed_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_entries_category ON entries(category_id, position, created);
CREATE INDEX IF NOT EXISTS idx_history_entry ON password_history(entry_id, changed_at DESC);
CREATE INDEX IF NOT EXISTS idx_entry_tags_tag ON entry_tags(tag_id);
"""


class VaultError(Exception):
    """Понятная пользователю ошибка операций с сейфом."""


def _now() -> int:
    return int(time.time() * 1000)


def _new_id() -> str:
    return uuid.uuid4().hex


def _b64e(value: bytes) -> str:
    return base64.b64encode(value).decode("ascii")


def _b64d(value: str) -> bytes:
    return base64.b64decode(value.encode("ascii"), validate=True)


def _clean(value: Any, max_len: int = 4000) -> str:
    if value is None:
        return ""
    return str(value).strip()[:max_len]


def _valid_color(value: Any, fallback: str = "#8E8E93") -> str:
    text = str(value or "").strip()
    if len(text) == 7 and text.startswith("#"):
        try:
            int(text[1:], 16)
            return text.upper()
        except ValueError:
            pass
    return fallback


def _clean_icon(value: Any) -> str:
    text = str(value or "").strip().lower()
    if re.fullmatch(r"[a-z0-9\-]{1,32}", text):
        return text
    return "folder"


def read_config() -> dict:
    config = dict(DEFAULT_CONFIG)
    try:
        with open(CONFIG_FILE, "r", encoding="utf-8") as f:
            raw = json.load(f)
        if isinstance(raw, dict):
            config.update({k: v for k, v in raw.items() if k in DEFAULT_CONFIG})
    except (OSError, ValueError):
        pass
    if config.get("theme") not in ("light", "dark", "system"):
        config["theme"] = "system"
    try:
        config["clipboard_clear_seconds"] = int(config.get("clipboard_clear_seconds", 0))
    except (TypeError, ValueError):
        config["clipboard_clear_seconds"] = 0
    if config["clipboard_clear_seconds"] not in (0, 15, 30, 60, 120):
        config["clipboard_clear_seconds"] = 0
    config["lock_on_minimize"] = bool(config.get("lock_on_minimize", True))
    config["pin_hint"] = _clean(config.get("pin_hint", ""), 120)
    accent = str(config.get("accent_color", "#007AFF")).upper()
    config["accent_color"] = accent if accent in ACCENT_COLORS else "#007AFF"
    config["compact_mode"] = bool(config.get("compact_mode", False))
    config["card_radius"] = config.get("card_radius") if config.get("card_radius") in ("rounded", "sharp") else "rounded"
    config["font_size"] = config.get("font_size") if config.get("font_size") in ("normal", "large") else "normal"
    return config


def write_config(config: dict) -> dict:
    accent = str(config.get("accent_color", "#007AFF")).upper()
    clean = {
        "theme": config.get("theme", "system"),
        "clipboard_clear_seconds": int(config.get("clipboard_clear_seconds", 0)),
        "lock_on_minimize": bool(config.get("lock_on_minimize", True)),
        "pin_hint": _clean(config.get("pin_hint", ""), 120),
        "accent_color": accent if accent in ACCENT_COLORS else "#007AFF",
        "compact_mode": bool(config.get("compact_mode", False)),
        "card_radius": config.get("card_radius") if config.get("card_radius") in ("rounded", "sharp") else "rounded",
        "font_size": config.get("font_size") if config.get("font_size") in ("normal", "large") else "normal",
    }
    os.makedirs(APP_DIR, exist_ok=True)
    tmp = CONFIG_FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(clean, f, ensure_ascii=False, indent=2)
    os.replace(tmp, CONFIG_FILE)
    return clean


def connect() -> sqlite3.Connection:
    os.makedirs(APP_DIR, exist_ok=True)
    conn = sqlite3.connect(DB_FILE, timeout=15)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")
    init_schema(conn)
    return conn


@contextmanager
def db_connection():
    conn = connect()
    try:
        yield conn
    finally:
        conn.close()


def init_schema(conn: sqlite3.Connection) -> None:
    conn.executescript(SCHEMA)
    try:
        conn.execute("ALTER TABLE categories ADD COLUMN icon TEXT DEFAULT 'folder'")
    except sqlite3.OperationalError:
        pass
    conn.execute("UPDATE categories SET icon = 'folder' WHERE icon IS NULL OR trim(icon) = ''")
    conn.commit()


class VaultDB:
    def __init__(self) -> None:
        self._dek: bytes | None = None
        self._pin_attempts = 0
        os.makedirs(APP_DIR, exist_ok=True)

    # ------------------------------------------------------------------
    # Состояние и разблокировка
    # ------------------------------------------------------------------

    @property
    def unlocked(self) -> bool:
        return self._dek is not None

    @property
    def pin_attempts(self) -> int:
        return self._pin_attempts

    def _require_session(self) -> bytes:
        if self._dek is None:
            raise VaultError("Сейф заблокирован")
        return self._dek

    def read_meta(self) -> dict:
        try:
            with db_connection() as conn:
                rows = conn.execute("SELECT key, value FROM meta").fetchall()
            return {row["key"]: row["value"] for row in rows}
        except sqlite3.Error:
            return {}

    def is_initialized(self) -> bool:
        meta = self.read_meta()
        return bool(meta.get("kdf_salt") and meta.get("dek_wrapped"))

    def pin_enabled(self) -> bool:
        meta = self.read_meta()
        return bool(meta.get("pin_hash") and meta.get("pin_wrapped_dek") and meta.get("pin_kek_salt"))

    def create_vault(self, master_password: str) -> dict:
        error = crypto.validate_new_password(master_password)
        if error:
            raise VaultError(error)
        if self.is_initialized():
            raise VaultError("Сейф уже создан")

        salt = crypto.new_salt()
        kek = crypto.derive_key(master_password, salt)
        dek = crypto.new_key()
        wrapped = crypto.wrap_key(kek, dek)

        with db_connection() as conn:
            init_schema(conn)
            now = _now()
            rows = [
                ("schema_version", "1"),
                ("kdf_salt", _b64e(salt)),
                ("dek_wrapped", wrapped),
                ("created_at", str(now)),
            ]
            conn.executemany("INSERT OR REPLACE INTO meta(key, value) VALUES (?, ?)", rows)
            conn.commit()

        self._dek = dek
        imported = self.migrate_legacy()
        self._pin_attempts = 0
        return imported

    def unlock_master(self, master_password: str) -> bool:
        meta = self.read_meta()
        if not (meta.get("kdf_salt") and meta.get("dek_wrapped")):
            raise VaultError("Сейф не создан")
        try:
            salt = _b64d(meta["kdf_salt"])
            kek = crypto.derive_key(master_password, salt)
            dek = crypto.unwrap_key(kek, meta["dek_wrapped"])
        except Exception:
            return False
        self._dek = dek
        self._pin_attempts = 0
        return True

    def verify_master(self, master_password: str) -> bool:
        meta = self.read_meta()
        if not (meta.get("kdf_salt") and meta.get("dek_wrapped")):
            return False
        try:
            salt = _b64d(meta["kdf_salt"])
            kek = crypto.derive_key(master_password, salt)
            crypto.unwrap_key(kek, meta["dek_wrapped"])
            return True
        except Exception:
            return False

    def unlock_pin(self, pin: str) -> str:
        """Возвращает ok / invalid / locked_out / not_set."""
        if self._pin_attempts >= MAX_PIN_ATTEMPTS:
            return "locked_out"
        meta = self.read_meta()
        if not self.pin_enabled():
            return "not_set"
        if not crypto.verify_pin_hash(meta.get("pin_hash", ""), pin):
            self._pin_attempts += 1
            return "locked_out" if self._pin_attempts >= MAX_PIN_ATTEMPTS else "invalid"
        try:
            salt = _b64d(meta["pin_kek_salt"])
            kek = crypto.derive_key(pin, salt)
            dek = crypto.unwrap_key(kek, meta["pin_wrapped_dek"])
        except Exception:
            self._pin_attempts += 1
            return "locked_out" if self._pin_attempts >= MAX_PIN_ATTEMPTS else "invalid"
        self._dek = dek
        self._pin_attempts = 0
        return "ok"

    def lock(self) -> None:
        self._dek = None

    def reset_pin_attempts(self) -> None:
        self._pin_attempts = 0

    def set_pin(self, pin: str, hint: str = "") -> None:
        dek = self._require_session()
        error = crypto.validate_pin(pin)
        if error:
            raise VaultError(error)
        hint = _clean(hint, 120)
        if hint and pin in hint:
            raise VaultError("Подсказка не должна содержать сам PIN")

        pin_hash = crypto.hash_pin(pin)
        salt = crypto.new_salt()
        kek = crypto.derive_key(pin, salt)
        wrapped = crypto.wrap_key(kek, dek)

        with db_connection() as conn:
            init_schema(conn)
            rows = [
                ("pin_hash", pin_hash),
                ("pin_kek_salt", _b64e(salt)),
                ("pin_wrapped_dek", wrapped),
            ]
            conn.executemany("INSERT OR REPLACE INTO meta(key, value) VALUES (?, ?)", rows)
            conn.commit()

        config = read_config()
        config["pin_hint"] = hint
        write_config(config)
        self._pin_attempts = 0

    def _verify_pin(self, pin: str) -> bool:
        if not pin:
            return False
        meta = self.read_meta()
        if not (meta.get("pin_hash") and meta.get("pin_kek_salt") and meta.get("pin_wrapped_dek")):
            return False
        if not crypto.verify_pin_hash(meta.get("pin_hash", ""), pin):
            return False
        try:
            salt = _b64d(meta["pin_kek_salt"])
            kek = crypto.derive_key(pin, salt)
            dek = crypto.unwrap_key(kek, meta["pin_wrapped_dek"])
            return dek == self._require_session()
        except Exception:
            return False

    def change_pin(self, current_pin: str, new_pin: str, hint: str = "", master_password: str = "") -> None:
        self._require_session()
        if not (self._verify_pin(current_pin) or (master_password and self.verify_master(master_password))):
            raise VaultError("Неверный PIN или мастер-пароль")
        error = crypto.validate_pin(new_pin)
        if error:
            raise VaultError(error)
        hint = _clean(hint, 120)
        if hint and new_pin in hint:
            raise VaultError("Подсказка не должна содержать сам PIN")

        pin_hash = crypto.hash_pin(new_pin)
        salt = crypto.new_salt()
        kek = crypto.derive_key(new_pin, salt)
        wrapped = crypto.wrap_key(kek, self._require_session())

        with db_connection() as conn:
            rows = [
                ("pin_hash", pin_hash),
                ("pin_kek_salt", _b64e(salt)),
                ("pin_wrapped_dek", wrapped),
            ]
            conn.executemany("INSERT OR REPLACE INTO meta(key, value) VALUES (?, ?)", rows)
            conn.commit()

        config = read_config()
        config["pin_hint"] = hint
        write_config(config)
        self._pin_attempts = 0

    def disable_pin(self, current_pin: str = "", master_password: str = "") -> None:
        self._require_session()
        if not self.pin_enabled():
            return
        if not (self._verify_pin(current_pin) or (master_password and self.verify_master(master_password))):
            raise VaultError("Неверный PIN или мастер-пароль")
        with db_connection() as conn:
            conn.execute("DELETE FROM meta WHERE key IN ('pin_hash', 'pin_kek_salt', 'pin_wrapped_dek')")
            conn.commit()
        config = read_config()
        config["pin_hint"] = ""
        write_config(config)
        self._pin_attempts = 0

    # ------------------------------------------------------------------
    # Категории и теги
    # ------------------------------------------------------------------

    def list_categories(self) -> list[dict]:
        with db_connection() as conn:
            rows = conn.execute("SELECT * FROM categories ORDER BY position, created, name").fetchall()
        return [
            {
                "id": row["id"],
                "name": row["name"],
                "color": row["color"],
                "icon": (row["icon"] or "folder") if "icon" in row.keys() else "folder",
                "position": row["position"],
                "created": row["created"],
            }
            for row in rows
        ]

    def create_category(self, name: str, color: str = "", icon: str = "folder") -> dict:
        name = _clean(name, 60)
        if not name:
            raise VaultError("Введите название категории")
        color = _valid_color(color, CATEGORY_COLORS[0])
        icon = _clean_icon(icon)
        with db_connection() as conn:
            exists = conn.execute(
                "SELECT 1 FROM categories WHERE lower(name) = lower(?)", (name,)
            ).fetchone()
            if exists:
                raise VaultError("Такая категория уже есть")
            position = conn.execute(
                "SELECT COALESCE(MAX(position), -1) + 1 AS p FROM categories"
            ).fetchone()["p"]
            category = {
                "id": _new_id(),
                "name": name,
                "color": color,
                "icon": icon,
                "position": position,
                "created": _now(),
            }
            conn.execute(
                "INSERT INTO categories(id, name, color, icon, position, created) VALUES (?, ?, ?, ?, ?, ?)",
                (category["id"], name, color, icon, position, category["created"]),
            )
            conn.commit()
        return category

    def update_category(self, category_id: str, name: str, color: str, icon: str = "folder") -> dict:
        name = _clean(name, 60)
        if not name:
            raise VaultError("Введите название категории")
        color = _valid_color(color)
        icon = _clean_icon(icon)
        with db_connection() as conn:
            row = conn.execute("SELECT * FROM categories WHERE id = ?", (category_id,)).fetchone()
            if not row:
                raise VaultError("Категория не найдена")
            duplicate = conn.execute(
                "SELECT 1 FROM categories WHERE lower(name) = lower(?) AND id <> ?",
                (name, category_id),
            ).fetchone()
            if duplicate:
                raise VaultError("Такая категория уже есть")
            conn.execute("UPDATE categories SET name = ?, color = ?, icon = ? WHERE id = ?", (name, color, icon, category_id))
            conn.commit()
        return {"id": category_id, "name": name, "color": color, "icon": icon}

    def delete_category(self, category_id: str) -> None:
        with db_connection() as conn:
            conn.execute("DELETE FROM categories WHERE id = ?", (category_id,))
            conn.commit()

    def reorder_categories(self, ids: Iterable[str]) -> None:
        with db_connection() as conn:
            for index, category_id in enumerate(ids):
                conn.execute("UPDATE categories SET position = ? WHERE id = ?", (index, str(category_id)))
            conn.commit()

    def list_tags(self) -> list[dict]:
        with db_connection() as conn:
            rows = conn.execute("SELECT * FROM tags ORDER BY name COLLATE NOCASE").fetchall()
        return [
            {"id": row["id"], "name": row["name"], "color": row["color"], "created": row["created"]}
            for row in rows
        ]

    def create_tag(self, name: str, color: str = "") -> dict:
        name = _clean(name, 40)
        if not name:
            raise VaultError("Введите название тега")
        color = _valid_color(color)
        with db_connection() as conn:
            exists = conn.execute("SELECT 1 FROM tags WHERE lower(name) = lower(?)", (name,)).fetchone()
            if exists:
                raise VaultError("Такой тег уже есть")
            tag = {"id": _new_id(), "name": name, "color": color, "created": _now()}
            conn.execute(
                "INSERT INTO tags(id, name, color, created) VALUES (?, ?, ?, ?)",
                (tag["id"], name, color, tag["created"]),
            )
            conn.commit()
        return tag

    def update_tag(self, tag_id: str, name: str, color: str) -> dict:
        name = _clean(name, 40)
        if not name:
            raise VaultError("Введите название тега")
        color = _valid_color(color)
        with db_connection() as conn:
            duplicate = conn.execute(
                "SELECT 1 FROM tags WHERE lower(name) = lower(?) AND id <> ?", (name, tag_id)
            ).fetchone()
            if duplicate:
                raise VaultError("Такой тег уже есть")
            conn.execute("UPDATE tags SET name = ?, color = ? WHERE id = ?", (name, color, tag_id))
            conn.commit()
        return {"id": tag_id, "name": name, "color": color}

    def delete_tag(self, tag_id: str) -> None:
        with db_connection() as conn:
            conn.execute("DELETE FROM tags WHERE id = ?", (tag_id,))
            conn.commit()

    # ------------------------------------------------------------------
    # Записи
    # ------------------------------------------------------------------

    def _entry_tags_map(self, conn: sqlite3.Connection) -> dict[str, list[str]]:
        result: dict[str, list[str]] = {}
        for row in conn.execute("SELECT entry_id, tag_id FROM entry_tags"):
            result.setdefault(row["entry_id"], []).append(row["tag_id"])
        return result

    def _entry_dict(self, row: sqlite3.Row, tag_map: dict[str, list[str]], dek: bytes) -> dict:
        try:
            note = crypto.decrypt_text(dek, row["note_enc"])
        except crypto.CryptoError:
            note = ""
        return {
            "id": row["id"],
            "categoryId": row["category_id"],
            "service": row["service"],
            "login": row["login"],
            "note": note,
            "url": row["url"],
            "tags": tag_map.get(row["id"], []),
            "hasPassword": bool(row["password_enc"]),
            "historyCount": row["history_count"] if "history_count" in row.keys() else 0,
            "position": row["position"],
            "created": row["created"],
            "updated": row["updated"],
        }

    def get_data(self) -> dict:
        dek = self._require_session()
        with db_connection() as conn:
            rows = conn.execute(
                """
                SELECT e.*, (SELECT COUNT(*) FROM password_history h WHERE h.entry_id = e.id) AS history_count
                FROM entries e
                ORDER BY e.category_id, e.position, e.created
                """
            ).fetchall()
            tag_map = self._entry_tags_map(conn)
        return {
            "categories": self.list_categories(),
            "tags": self.list_tags(),
            "entries": [self._entry_dict(row, tag_map, dek) for row in rows],
        }

    def _validate_category(self, conn: sqlite3.Connection, category_id: str) -> sqlite3.Row:
        row = conn.execute("SELECT * FROM categories WHERE id = ?", (category_id,)).fetchone()
        if not row:
            raise VaultError("Категория не найдена")
        return row

    def _clean_tag_ids(self, conn: sqlite3.Connection, tag_ids: Iterable[str] | None) -> list[str]:
        if not tag_ids:
            return []
        result: list[str] = []
        for tag_id in tag_ids:
            tag_id = str(tag_id)
            if tag_id in result:
                continue
            row = conn.execute("SELECT 1 FROM tags WHERE id = ?", (tag_id,)).fetchone()
            if row:
                result.append(tag_id)
        return result

    def _set_tags(self, conn: sqlite3.Connection, entry_id: str, tag_ids: list[str]) -> None:
        conn.execute("DELETE FROM entry_tags WHERE entry_id = ?", (entry_id,))
        conn.executemany(
            "INSERT INTO entry_tags(entry_id, tag_id) VALUES (?, ?)",
            [(entry_id, tag_id) for tag_id in tag_ids],
        )

    def create_entry(self, payload: dict) -> str:
        dek = self._require_session()
        if not isinstance(payload, dict):
            raise VaultError("Некорректные данные")
        category_id = str(payload.get("categoryId", ""))
        service = _clean(payload.get("service"), 160)
        login = _clean(payload.get("login"), 320)
        password = payload.get("password", "")
        password = "" if password is None else str(password)[:1024]
        note = _clean(payload.get("note"), 4000)
        url = _clean(payload.get("url"), 500)
        if not login and not password:
            raise VaultError("Укажите логин или пароль")

        with db_connection() as conn:
            self._validate_category(conn, category_id)
            tag_ids = self._clean_tag_ids(conn, payload.get("tags"))
            now = _now()
            position = conn.execute(
                "SELECT COALESCE(MAX(position), -1) + 1 AS p FROM entries WHERE category_id = ?",
                (category_id,),
            ).fetchone()["p"]
            entry_id = _new_id()
            conn.execute(
                """
                INSERT INTO entries(id, category_id, service, login, password_enc, note_enc, url,
                                    position, created, updated)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    entry_id, category_id, service, login,
                    crypto.encrypt_text(dek, password) if password else "",
                    crypto.encrypt_text(dek, note) if note else "",
                    url, position, now, now,
                ),
            )
            self._set_tags(conn, entry_id, tag_ids)
            conn.commit()
        return entry_id

    def _add_history(self, conn: sqlite3.Connection, entry_id: str, encrypted_password: str, changed_at: int) -> None:
        if not encrypted_password:
            return
        conn.execute(
            "INSERT INTO password_history(id, entry_id, encrypted_password, changed_at) VALUES (?, ?, ?, ?)",
            (_new_id(), entry_id, encrypted_password, changed_at),
        )
        conn.execute(
            """
            DELETE FROM password_history
            WHERE entry_id = ? AND id NOT IN (
                SELECT id FROM password_history WHERE entry_id = ?
                ORDER BY changed_at DESC, rowid DESC LIMIT ?
            )
            """,
            (entry_id, entry_id, MAX_HISTORY),
        )

    def update_entry(self, entry_id: str, payload: dict) -> None:
        dek = self._require_session()
        if not isinstance(payload, dict):
            raise VaultError("Некорректные данные")
        with db_connection() as conn:
            old = conn.execute("SELECT * FROM entries WHERE id = ?", (entry_id,)).fetchone()
            if not old:
                raise VaultError("Запись не найдена")
            category_id = str(payload.get("categoryId", old["category_id"]))
            self._validate_category(conn, category_id)

            service = _clean(payload.get("service"), 160)
            login = _clean(payload.get("login"), 320)
            password = payload.get("password", "")
            password = "" if password is None else str(password)[:1024]
            note = _clean(payload.get("note"), 4000)
            url = _clean(payload.get("url"), 500)

            try:
                old_password = crypto.decrypt_text(dek, old["password_enc"])
            except crypto.CryptoError:
                old_password = ""

            now = _now()
            if password != old_password:
                self._add_history(conn, entry_id, old["password_enc"], now)

            position = old["position"]
            if category_id != old["category_id"]:
                position = conn.execute(
                    "SELECT COALESCE(MAX(position), -1) + 1 AS p FROM entries WHERE category_id = ?",
                    (category_id,),
                ).fetchone()["p"]

            conn.execute(
                """
                UPDATE entries
                SET category_id = ?, service = ?, login = ?, password_enc = ?, note_enc = ?,
                    url = ?, position = ?, updated = ?
                WHERE id = ?
                """,
                (
                    category_id, service, login,
                    crypto.encrypt_text(dek, password) if password else "",
                    crypto.encrypt_text(dek, note) if note else "",
                    url, position, now, entry_id,
                ),
            )
            self._set_tags(conn, entry_id, self._clean_tag_ids(conn, payload.get("tags")))
            conn.commit()

    def delete_entry(self, entry_id: str) -> None:
        with db_connection() as conn:
            conn.execute("DELETE FROM entries WHERE id = ?", (entry_id,))
            conn.commit()

    def get_entry(self, entry_id: str) -> dict:
        dek = self._require_session()
        with db_connection() as conn:
            row = conn.execute("SELECT * FROM entries WHERE id = ?", (entry_id,)).fetchone()
            if not row:
                raise VaultError("Запись не найдена")
            tag_map = self._entry_tags_map(conn)
        data = self._entry_dict(row, tag_map, dek)
        try:
            password = crypto.decrypt_text(dek, row["password_enc"])
        except crypto.CryptoError:
            password = ""
        data["password"] = password
        return data

    def reveal_password(self, entry_id: str) -> str:
        dek = self._require_session()
        with db_connection() as conn:
            row = conn.execute("SELECT password_enc FROM entries WHERE id = ?", (entry_id,)).fetchone()
        if not row:
            raise VaultError("Запись не найдена")
        return crypto.decrypt_text(dek, row["password_enc"])

    def reorder_entries(self, ids: Iterable[str]) -> None:
        with db_connection() as conn:
            for index, entry_id in enumerate(ids):
                conn.execute("UPDATE entries SET position = ? WHERE id = ?", (index, str(entry_id)))
            conn.commit()

    # ------------------------------------------------------------------
    # История паролей
    # ------------------------------------------------------------------

    def get_history(self, entry_id: str) -> list[dict]:
        self._require_session()
        with db_connection() as conn:
            rows = conn.execute(
                "SELECT id, changed_at FROM password_history WHERE entry_id = ? ORDER BY changed_at DESC, rowid DESC",
                (entry_id,),
            ).fetchall()
        return [{"id": row["id"], "changedAt": row["changed_at"]} for row in rows]

    def reveal_history(self, history_id: str) -> str:
        dek = self._require_session()
        with db_connection() as conn:
            row = conn.execute(
                "SELECT encrypted_password FROM password_history WHERE id = ?", (history_id,)
            ).fetchone()
        if not row:
            raise VaultError("Версия не найдена")
        return crypto.decrypt_text(dek, row["encrypted_password"])

    # ------------------------------------------------------------------
    # Резервная копия и миграция
    # ------------------------------------------------------------------

    def export_backup(self) -> str:
        self._require_session()
        desktop = os.path.join(os.path.expanduser("~"), "Desktop")
        if not os.path.isdir(desktop):
            desktop = os.path.expanduser("~")
        stamp = datetime.datetime.now().strftime("%Y-%m-%d %H-%M")
        path = os.path.join(desktop, f"Сейф-бэкап {stamp}.db")
        with db_connection() as conn:
            conn.execute("PRAGMA wal_checkpoint(FULL)")
        shutil.copy2(DB_FILE, path)
        return path

    def import_legacy_data(self, raw: dict) -> dict:
        """Импорт старого JSON-экспорта в текущую (уже разблокированную) базу."""
        if not self.unlocked:
            raise VaultError("Сейф заблокирован")
        if not isinstance(raw, dict):
            raise VaultError("Некорректный файл")
        sites = raw.get("sites") if isinstance(raw.get("sites"), list) else []
        entries = raw.get("entries") if isinstance(raw.get("entries"), list) else []
        if not sites:
            raise VaultError("В файле нет вкладок")

        dek = self._require_session()
        imported_categories = 0
        imported_entries = 0
        with db_connection() as conn:
            site_map: dict[str, str] = {}
            position = conn.execute(
                "SELECT COALESCE(MAX(position), -1) + 1 AS p FROM categories"
            ).fetchone()["p"]
            now = _now()
            for site in sites:
                if not isinstance(site, dict):
                    continue
                name = _clean(site.get("name"), 60)
                if not name:
                    continue
                site_id = str(site.get("id") or _new_id())
                existing = conn.execute(
                    "SELECT id FROM categories WHERE lower(name) = lower(?)", (name,)
                ).fetchone()
                if existing:
                    site_map[site_id] = existing["id"]
                    continue
                category_id = _new_id()
                site_map[site_id] = category_id
                color = CATEGORY_COLORS[int(position) % len(CATEGORY_COLORS)]
                conn.execute(
                    "INSERT INTO categories(id, name, color, position, created) VALUES (?, ?, ?, ?, ?)",
                    (category_id, name, color, position, now),
                )
                position += 1
                imported_categories += 1

            positions: dict[str, int] = {}
            for entry in entries:
                if not isinstance(entry, dict):
                    continue
                category_id = site_map.get(str(entry.get("siteId") or ""))
                if not category_id:
                    continue
                login = _clean(entry.get("login"), 320)
                password = "" if entry.get("password") is None else str(entry.get("password"))[:1024]
                note = _clean(entry.get("note"), 4000)
                if not login and not password:
                    continue
                item_position = positions.get(category_id, 0)
                positions[category_id] = item_position + 1
                conn.execute(
                    """
                    INSERT INTO entries(id, category_id, service, login, password_enc, note_enc, url,
                                        position, created, updated)
                    VALUES (?, ?, '', ?, ?, ?, '', ?, ?, ?)
                    """,
                    (
                        _new_id(), category_id, login,
                        crypto.encrypt_text(dek, password) if password else "",
                        crypto.encrypt_text(dek, note) if note else "",
                        item_position, now, now,
                    ),
                )
                imported_entries += 1
            conn.commit()

        return {"categories": imported_categories, "entries": imported_entries}

    def migrate_legacy(self) -> dict:
        """Переносит старый data.json (плоский JSON) в зашифрованную БД."""
        if not self.unlocked:
            return {"imported": False, "categories": 0, "entries": 0}
        if not os.path.exists(LEGACY_FILE):
            return {"imported": False, "categories": 0, "entries": 0}

        try:
            with open(LEGACY_FILE, "r", encoding="utf-8") as f:
                raw = json.load(f)
        except (OSError, ValueError):
            return {"imported": False, "categories": 0, "entries": 0}
        if not isinstance(raw, dict):
            return {"imported": False, "categories": 0, "entries": 0}

        sites = raw.get("sites") if isinstance(raw.get("sites"), list) else []
        entries = raw.get("entries") if isinstance(raw.get("entries"), list) else []
        if not sites:
            return {"imported": False, "categories": 0, "entries": 0}

        dek = self._require_session()
        imported_categories = 0
        imported_entries = 0
        with db_connection() as conn:
            existing = conn.execute("SELECT COUNT(*) AS c FROM categories").fetchone()["c"]
            if existing:
                return {"imported": False, "categories": 0, "entries": 0}

            site_map: dict[str, str] = {}
            now = _now()
            for index, site in enumerate(sites):
                if not isinstance(site, dict):
                    continue
                name = _clean(site.get("name"), 60)
                if not name:
                    continue
                site_id = str(site.get("id") or _new_id())
                if site_id in site_map:
                    continue
                category_id = _new_id()
                site_map[site_id] = category_id
                color = CATEGORY_COLORS[index % len(CATEGORY_COLORS)]
                conn.execute(
                    "INSERT INTO categories(id, name, color, position, created) VALUES (?, ?, ?, ?, ?)",
                    (category_id, name, color, index, int(site.get("created") or now)),
                )
                imported_categories += 1

            position_by_category: dict[str, int] = {}
            for entry in entries:
                if not isinstance(entry, dict):
                    continue
                category_id = site_map.get(str(entry.get("siteId") or ""))
                if not category_id:
                    continue
                login = _clean(entry.get("login"), 320)
                password = "" if entry.get("password") is None else str(entry.get("password"))[:1024]
                note = _clean(entry.get("note"), 4000)
                if not login and not password:
                    continue
                position = position_by_category.get(category_id, 0)
                position_by_category[category_id] = position + 1
                conn.execute(
                    """
                    INSERT INTO entries(id, category_id, service, login, password_enc, note_enc, url,
                                        position, created, updated)
                    VALUES (?, ?, ?, ?, ?, ?, '', ?, ?, ?)
                    """,
                    (
                        _new_id(), category_id, "", login,
                        crypto.encrypt_text(dek, password) if password else "",
                        crypto.encrypt_text(dek, note) if note else "",
                        position, int(entry.get("created") or now), now,
                    ),
                )
                imported_entries += 1
            conn.commit()

        backup = LEGACY_FILE + ".bak"
        try:
            if os.path.exists(backup):
                backup = LEGACY_FILE + f".bak-{int(time.time())}"
            os.replace(LEGACY_FILE, backup)
        except OSError:
            pass

        return {
            "imported": True,
            "categories": imported_categories,
            "entries": imported_entries,
        }
