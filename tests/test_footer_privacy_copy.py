"""מה שורת התחתית אומרת על פרטיות — ושזה נכון (F03, ‏2026-12-13).

השורה המאורחת אמרה "Your data stays in your browser". זה לא מדויק: כדי לבנות
מערכות הדפדפן שולח לשרת את הקורסים שנבחרו ואת ההעדפות (‏/api/courses,
‏/api/solve), והשרת מחשב. מה שנשמר בדפדפן הוא הבחירות (‏localStorage).
השורה המקומית אמרה שהנתונים "אינם נשלחים לשום מקום" — אבל שרת מקומי שולף
מהידיעון קורס שנבחר ואין לו נתונים עדכניים (‏``_ondemand_fetch``).

הנוסח עצמו נקרא מ-strings.json. כאן נבדק שהוא לא חוזר לטענה מוחלטת ולא
טוען דבר על שמירה או יומנים, ושהשורה המאורחת נשארת שורה אחת באנגלית ברוחב
1280 ו-1920 (הרוחב של עמודת התחתית הוא 448px).
"""

from __future__ import annotations

import json
import socket
import sys
import threading
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "src"))
sys.path.insert(0, str(ROOT))

sync_playwright = pytest.importorskip(
    "playwright.sync_api", reason="אין Playwright מותקן"
).sync_playwright

from werkzeug.serving import make_server  # noqa: E402

from src.web.api import create_app  # noqa: E402

STRINGS = json.loads((ROOT / "src" / "strings.json").read_text(encoding="utf-8"))
FOOTER = STRINGS["app"]["footer"]
HOSTED = FOOTER["hosted"]

#: ‏ניסוחים שהשורה אינה רשאית להחזיר: טענה מוחלטת, או טענה על שמירה/יומנים.
ABSOLUTE_EN = ("stays", "only", "never", "no record", "not stored", "not logged", "anonymous")
ABSOLUTE_HE = ("לשום מקום", "אינם נשלחים", "לא נשלחים", "לא נשמר בשרת")


def _hosted_text() -> str:
    return " · ".join([
        HOSTED["brand"],
        HOSTED["builtBy"].replace("{author}", HOSTED["author"]),
        HOSTED["privacy"],
        HOSTED["report"],
    ])


@pytest.fixture(scope="module")
def browser():
    with sync_playwright() as pw:
        try:
            instance = pw.chromium.launch()
        except Exception as exc:  # אין דפדפן מותקן — לא כישלון של הקוד
            pytest.skip(f"אין דפדפן ל-Playwright: {exc}")
        try:
            yield instance
        finally:
            instance.close()


def _footer(browser, config, size):
    sock = socket.socket()
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]
    sock.close()
    srv = make_server("127.0.0.1", port, create_app(config=config), threaded=True)
    thread = threading.Thread(target=srv.serve_forever, daemon=True)
    thread.start()
    try:
        ctx = browser.new_context(viewport={"width": size[0], "height": size[1]})
        try:
            page = ctx.new_page()
            page.goto(f"http://127.0.0.1:{port}/")
            line = page.locator("#app-footer-line")
            line.wait_for(state="visible", timeout=15000)
            page.evaluate("document.fonts.ready.then(() => true)")
            return line.evaluate(
                """el => ({
                  text: el.textContent,
                  dir: el.getAttribute('dir'),
                  lang: el.getAttribute('lang'),
                  lineCount: Math.round(el.getBoundingClientRect().height /
                                        parseFloat(getComputedStyle(el).lineHeight || '0')),
                })"""
            )
        finally:
            ctx.close()
    finally:
        srv.shutdown()
        thread.join(timeout=5)


# ==========================================================================
# 1. הנוסח
# ==========================================================================
def test_the_hosted_privacy_phrase_makes_no_absolute_or_retention_claim():
    phrase = HOSTED["privacy"].lower()
    for word in ABSOLUTE_EN:
        assert word not in phrase, (word, HOSTED["privacy"])


def test_the_hosted_privacy_phrase_names_both_sides():
    """הבחירות נשמרות אצל הסטודנט/ית, והחישוב נעשה בשרת — שני החלקים."""
    phrase = HOSTED["privacy"].lower()
    assert "locally" in phrase or "browser" in phrase, HOSTED["privacy"]
    assert "server" in phrase, HOSTED["privacy"]


def test_the_local_line_no_longer_says_nothing_is_sent():
    for words in ABSOLUTE_HE:
        assert words not in FOOTER["local"], (words, FOOTER["local"])
    assert "127.0.0.1" in FOOTER["local"]
    assert "הידיעון" in FOOTER["local"], "השרת המקומי פונה לידיעון — השורה אומרת את זה"


# ==========================================================================
# 2. מה שמצויר
# ==========================================================================
@pytest.mark.parametrize("size", [(1280, 720), (1920, 1080)], ids=["1280", "1920"])
def test_the_hosted_line_stays_one_english_line(browser, size):
    info = _footer(browser, {"allow_network": False, "mode": "hosted"}, size)
    assert info["text"] == _hosted_text()
    assert info["dir"] == "ltr" and info["lang"] == "en"
    assert info["lineCount"] == 1, info


def test_the_local_line_renders_the_string(browser):
    info = _footer(browser, {"allow_network": False}, (1280, 720))
    assert info["text"] == FOOTER["local"]
