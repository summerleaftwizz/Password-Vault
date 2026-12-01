"""Криптография сейфа: Argon2id для ключей, AES-256-GCM для данных.

Формат зашифрованного поля: v1:<base64 nonce>:<base64 ciphertext+tag>.
Соль KDF и обёрнутый ключ данных хранятся в таблице meta SQLite.
"""

from __future__ import annotations

import base64
import hmac
import os
from typing import Optional

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerifyMismatchError
from argon2.low_level import Type, hash_secret_raw
from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

KEY_LEN = 32
SALT_LEN = 16
NONCE_LEN = 12

# Разумный баланс: ~0,2 с на слабом ноутбуке, 64 МиБ памяти.
KDF_TIME_COST = 3
KDF_MEMORY_COST = 65536
KDF_PARALLELISM = 4

_hasher = PasswordHasher(
    time_cost=KDF_TIME_COST,
    memory_cost=KDF_MEMORY_COST,
    parallelism=KDF_PARALLELISM,
    hash_len=KEY_LEN,
    salt_len=SALT_LEN,
)


class CryptoError(Exception):
    """Ошибка расшифровки или неверный ключ."""


def new_salt() -> bytes:
    return os.urandom(SALT_LEN)


def new_key() -> bytes:
    return os.urandom(KEY_LEN)


def derive_key(password: str, salt: bytes) -> bytes:
    """Argon2id: мастер-пароль или PIN -> 32-байтовый ключ."""
    if not isinstance(password, str) or not password:
        raise CryptoError("Пустой пароль")
    return hash_secret_raw(
        secret=password.encode("utf-8"),
        salt=salt,
        time_cost=KDF_TIME_COST,
        memory_cost=KDF_MEMORY_COST,
        parallelism=KDF_PARALLELISM,
        hash_len=KEY_LEN,
        type=Type.ID,
    )


def _b64e(value: bytes) -> str:
    return base64.b64encode(value).decode("ascii")


def _b64d(value: str) -> bytes:
    return base64.b64decode(value.encode("ascii"), validate=True)


def encrypt_text(key: bytes, text: str) -> str:
    """AES-256-GCM. Nonce хранится вместе с шифротекстом."""
    plaintext = ("" if text is None else str(text)).encode("utf-8")
    nonce = os.urandom(NONCE_LEN)
    ciphertext = AESGCM(key).encrypt(nonce, plaintext, None)
    return "v1:" + _b64e(nonce) + ":" + _b64e(ciphertext)


def decrypt_text(key: bytes, token: str) -> str:
    if not token:
        return ""
    try:
        version, nonce_b64, ciphertext_b64 = token.split(":", 2)
        if version != "v1":
            raise CryptoError("Неизвестный формат шифротекста")
        nonce = _b64d(nonce_b64)
        ciphertext = _b64d(ciphertext_b64)
        if len(nonce) != NONCE_LEN:
            raise CryptoError("Повреждён nonce")
        return AESGCM(key).decrypt(nonce, ciphertext, None).decode("utf-8")
    except (InvalidTag, ValueError, UnicodeDecodeError) as exc:
        raise CryptoError("Не удалось расшифровать данные") from exc


def wrap_key(kek: bytes, dek: bytes) -> str:
    """Заворачивает ключ данных (DEK) ключом из мастер-пароля/PIN."""
    return encrypt_text(kek, _b64e(dek))


def unwrap_key(kek: bytes, token: str) -> bytes:
    raw = decrypt_text(kek, token)
    try:
        dek = _b64d(raw)
    except ValueError as exc:
        raise CryptoError("Повреждён ключ данных") from exc
    if len(dek) != KEY_LEN:
        raise CryptoError("Неверная длина ключа данных")
    return dek


def hash_pin(pin: str) -> str:
    """PIN хранится только как Argon2id-хеш (соль внутри PHC-строки)."""
    return _hasher.hash(pin)


def verify_pin_hash(stored_hash: str, pin: str) -> bool:
    if not stored_hash or not pin:
        return False
    try:
        return _hasher.verify(stored_hash, pin)
    except (VerifyMismatchError, InvalidHashError, ValueError):
        return False


def constant_time_equal(left: str, right: str) -> bool:
    return hmac.compare_digest(left.encode("utf-8"), right.encode("utf-8"))


def validate_new_password(password: str) -> Optional[str]:
    if not isinstance(password, str) or len(password) < 8:
        return "Мастер-пароль должен содержать минимум 8 символов"
    if len(password) > 512:
        return "Слишком длинный мастер-пароль"
    return None


def validate_pin(pin: str) -> Optional[str]:
    if not isinstance(pin, str) or not (4 <= len(pin) <= 8) or not pin.isdigit():
        return "PIN должен состоять из 4–8 цифр"
    if pin in {"0000", "1111", "1234", "4321", "2222", "3333", "5555", "6666", "7777", "8888", "9999"}:
        return "Такой PIN слишком простой"
    return None
