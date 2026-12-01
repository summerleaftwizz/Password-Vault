"""Оценка надёжности паролей (zxcvbn) и криптографически стойкий генератор.

Пароли никогда не логируются. zxcvbn работает локально, без сетевых запросов.
"""

from __future__ import annotations

import re
import secrets
import string
from typing import Any, Iterable

from zxcvbn import zxcvbn as _zxcvbn

# Наборы символов. Похожие символы исключаются по требованию (l, 1, I, O, 0).
LOWER = string.ascii_lowercase
UPPER = string.ascii_uppercase
DIGITS = string.digits
SYMBOLS = "!@#$%^&*()-_=+[]{};:,.?"

SIMILAR_CHARS = set("l1IO0")

SCORE_LABELS = {
    0: "Очень слабый",
    1: "Слабый",
    2: "Средний",
    3: "Хороший",
    4: "Отличный",
}

_WARNING_RU = {
    "This is a top-10 common password.": "Это один из десяти самых распространённых паролей.",
    "This is a top-100 common password.": "Это один из ста самых распространённых паролей.",
    "This is a very common password.": "Это очень распространённый пароль.",
    "This is similar to a commonly used password.": "Пароль похож на часто используемый.",
    "A word by itself is easy to guess.": "Одно слово угадывается легко.",
    "Names and surnames by themselves are easy to guess.": "Имена и фамилии угадываются легко.",
    "Common names and surnames are easy to guess.": "Распространённые имена и фамилии угадываются легко.",
    "Straight rows of keys are easy to guess.": "Ровные ряды клавиш угадываются легко.",
    "Short keyboard patterns are easy to guess.": "Короткие комбинации клавиш угадываются легко.",
    'Repeats like "aaa" are easy to guess.': "Повторы вроде «aaa» угадываются легко.",
    'Repeats like "abcabcabc" are only slightly harder to guess than "abc".':
        "Повторы вроде «abcabcabc» ненамного сложнее, чем «abc».",
    'Sequences like "abc" or "6543" are easy to guess.': "Последовательности вроде «abc» или «6543» угадываются легко.",
    "Recent years are easy to guess.": "Недавние годы угадываются легко.",
    "Dates are often easy to guess.": "Даты часто угадываются легко.",
}

_SUGGESTION_RU = {
    "Use a few words, avoid common phrases.": "Используйте несколько слов, избегайте распространённых фраз.",
    "No need for symbols, digits, or uppercase letters.": "Символы, цифры и заглавные буквы сами по себе не помогают.",
    "Add another word or two. Uncommon words are better.": "Добавьте ещё одно-два слова. Редкие слова лучше.",
    "Use a longer keyboard pattern with more turns.": "Используйте более длинный узор клавиатуры с поворотами.",
    "Avoid repeated words and characters.": "Избегайте повторов слов и символов.",
    "Avoid sequences.": "Избегайте последовательностей.",
    "Avoid recent years.": "Избегайте недавних годов.",
    "Avoid years that are associated with you.": "Избегайте годов, связанных с вами.",
    "Avoid dates and years that are associated with you.": "Избегайте дат и годов, связанных с вами.",
    "Capitalization doesn't help very much.": "Заглавные буквы помогают мало.",
    "All-uppercase is almost as easy to guess as all-lowercase.": "Верхний регистр почти так же прост, как нижний.",
    "Reversed words aren't much harder to guess.": "Перевёрнутые слова ненамного сложнее.",
    "Predictable substitutions like '@' instead of 'a' don't help very much.":
        "Предсказуемые замены вроде «@» вместо «a» помогают мало.",
}

_TIME_UNITS = {
    "second": ("секунда", "секунды", "секунд"),
    "minute": ("минута", "минуты", "минут"),
    "hour": ("час", "часа", "часов"),
    "day": ("день", "дня", "дней"),
    "month": ("месяц", "месяца", "месяцев"),
    "year": ("год", "года", "лет"),
    "century": ("век", "века", "веков"),
    "centuries": ("век", "века", "веков"),
}


def _plural_ru(n: int, forms: tuple[str, str, str]) -> str:
    one, few, many = forms
    n = abs(n)
    if n % 10 == 1 and n % 100 != 11:
        return one
    if 2 <= n % 10 <= 4 and not 12 <= n % 100 <= 14:
        return few
    return many


def translate_crack_time(value: Any) -> str:
    """Переводит crack_times_display zxcvbn на русский."""
    text = str(value or "").strip()
    if not text:
        return "—"
    low = text.lower()
    if low in ("less than a second", "< 1 second"):
        return "меньше секунды"
    if low in ("centuries", "century"):
        return "века"
    match = re.match(r"^([\d.,]+)\s+(second|minute|hour|day|month|year|centur(?:y|ies))s?$", low)
    if not match:
        return text
    number_text, unit = match.groups()
    try:
        number = int(float(number_text.replace(",", "")))
    except ValueError:
        return text
    if unit.startswith("centur"):
        return "века"
    forms = _TIME_UNITS.get(unit, ("", "", ""))
    return f"{number} {_plural_ru(number, forms)}".strip()


def _clean_user_inputs(values: Iterable[Any] | None) -> list[str]:
    result: list[str] = []
    seen: set[str] = set()
    for value in values or []:
        if not isinstance(value, str):
            continue
        value = value.strip()
        if not value:
            continue
        parts = [value]
        if "@" in value:
            parts.extend(value.split("@"))
        parts.extend(re.split(r"[^0-9A-Za-zА-Яа-яЁё]+", value))
        for part in parts:
            part = part.strip()[:64]
            key = part.lower()
            if len(part) < 2 or key in seen:
                continue
            seen.add(key)
            result.append(part)
            if len(result) >= 24:
                return result
    return result


def check_password(password: str, user_inputs: Iterable[Any] | None = None) -> dict:
    """Возвращает результат zxcvbn, пригодный для отправки на фронтенд."""
    password = password if isinstance(password, str) else ""
    if not password:
        return {
            "score": 0,
            "label": "Не задан",
            "crackTime": "—",
            "warning": "",
            "suggestions": ["Введите или сгенерируйте пароль."],
            "guessesLog10": 0,
            "empty": True,
        }

    inputs = _clean_user_inputs(user_inputs)
    result = _zxcvbn(password, user_inputs=inputs)
    feedback = result.get("feedback") or {}
    warning = _WARNING_RU.get(feedback.get("warning", ""), feedback.get("warning", ""))
    suggestions = [_SUGGESTION_RU.get(item, item) for item in (feedback.get("suggestions") or [])]

    score = int(result.get("score", 0))
    return {
        "score": score,
        "label": SCORE_LABELS.get(score, "Неизвестно"),
        "crackTime": translate_crack_time(
            (result.get("crack_times_display") or {}).get("offline_slow_hashing_1e4_per_second")
        ),
        "warning": warning,
        "suggestions": suggestions,
        "guessesLog10": round(float(result.get("guesses_log10", 0)), 2),
        "empty": False,
    }


def _build_sets(
    use_lower: bool,
    use_upper: bool,
    use_digits: bool,
    use_symbols: bool,
    exclude_similar: bool,
) -> list[str]:
    chosen: list[str] = []
    if use_lower:
        chosen.append(LOWER)
    if use_upper:
        chosen.append(UPPER)
    if use_digits:
        chosen.append(DIGITS)
    if use_symbols:
        chosen.append(SYMBOLS)

    if exclude_similar:
        chosen = ["".join(ch for ch in item if ch not in SIMILAR_CHARS) for item in chosen]
    return [item for item in chosen if item]


def generate_password(
    length: int = 20,
    use_lower: bool = True,
    use_upper: bool = True,
    use_digits: bool = True,
    use_symbols: bool = True,
    exclude_similar: bool = True,
    user_inputs: Iterable[Any] | None = None,
) -> dict:
    """Генерирует пароль через secrets и добивается оценки zxcvbn 4.

    Если выбранные ограничения не позволяют достичь score 4 (например, только
    цифры и длина 8), возвращается лучший вариант и фактическая оценка.
    """
    try:
        length = int(length)
    except (TypeError, ValueError):
        length = 20
    length = max(8, min(64, length))

    sets = _build_sets(use_lower, use_upper, use_digits, use_symbols, exclude_similar)
    if not sets:
        raise ValueError("Выберите хотя бы один набор символов")
    if length < len(sets):
        raise ValueError("Длина меньше количества выбранных наборов символов")

    pool = "".join(sets)
    rng = secrets.SystemRandom()
    best_password = ""
    best_info: dict | None = None

    for _ in range(80):
        chars = [secrets.choice(item) for item in sets]
        while len(chars) < length:
            chars.append(secrets.choice(pool))
        rng.shuffle(chars)
        candidate = "".join(chars)
        info = check_password(candidate, user_inputs)
        if best_info is None or info["score"] > best_info["score"]:
            best_password, best_info = candidate, info
        if info["score"] >= 4:
            return {
                "password": candidate,
                "strength": info,
                "scoreOk": True,
            }

    return {
        "password": best_password,
        "strength": best_info or check_password(best_password, user_inputs),
        "scoreOk": False,
    }
