"""Скачивает локальные SVG-иконки сервисов и SortableJS в проект (один раз)."""

import os
import urllib.request

BASE = os.path.dirname(os.path.abspath(__file__))
ICONS_DIR = os.path.join(BASE, "assets", "icons")
VENDOR_DIR = os.path.join(BASE, "vendor")
os.makedirs(ICONS_DIR, exist_ok=True)
os.makedirs(VENDOR_DIR, exist_ok=True)

SERVICES = [
    "telegram", "steam", "epicgames", "vk", "google", "github", "discord",
    "youtube", "x", "instagram", "facebook", "apple", "microsoft", "netflix",
    "spotify", "twitch", "dropbox", "notion", "figma", "slack", "whatsapp",
    "amazon", "paypal", "reddit", "pinterest", "tiktok", "linkedin", "zoom",
    "yandex", "protonmail", "1password", "bitwarden", "signal", "viber",
    "odnoklassniki", "gitlab", "jira", "trello", "docker", "cloudflare",
    "habr", "skype", "opera", "brave", "mozilla", "npm", "rubygems",
]

HEADERS = {"User-Agent": "Mozilla/5.0 (SafeVault icon fetcher)"}

for slug in SERVICES:
    path = os.path.join(ICONS_DIR, f"{slug}.svg")
    if os.path.exists(path) and os.path.getsize(path) > 100:
        continue
    url = f"https://cdn.simpleicons.org/{slug}/000000"
    try:
        req = urllib.request.Request(url, headers=HEADERS)
        with urllib.request.urlopen(req, timeout=20) as response:
            data = response.read()
        if data.startswith(b"<svg") and len(data) > 100:
            with open(path, "wb") as f:
                f.write(data)
            print("ok", slug, len(data))
        else:
            print("skip", slug, "not svg")
    except Exception as exc:
        print("fail", slug, exc)

sortable_path = os.path.join(VENDOR_DIR, "sortable.min.js")
if not (os.path.exists(sortable_path) and os.path.getsize(sortable_path) > 1000):
    try:
        req = urllib.request.Request(
            "https://cdn.jsdelivr.net/npm/sortablejs@1.15.6/Sortable.min.js",
            headers=HEADERS,
        )
        with urllib.request.urlopen(req, timeout=30) as response:
            data = response.read()
        with open(sortable_path, "wb") as f:
            f.write(data)
        print("ok sortable", len(data))
    except Exception as exc:
        print("fail sortable", exc)
else:
    print("sortable already present")
