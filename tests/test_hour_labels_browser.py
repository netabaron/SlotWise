"""תוויות השעה ברשת שבמסך: גלויות במלואן בכל צעד התאמה (F01, ‏2026-12-13).

התקלה
------
לכל שורה של רבע שעה יש תא ‎.tl‎ משלו בעמודה 1 — דביק, ‏z-index 2 ורקע אטום.
תווית שעה היא טקסט של 13px בשורה של 19.5px. כשהשעה נמוכה מ-78px השורה של
רבע השעה נמוכה מהטקסט, והטקסט גולש אל התא הבא — שבא אחריו ב-DOM באותו
z-index, ולכן נצבע מעליו וחותך את תחתית הספרות. עד התיקון רק צעד 3 הרים את
תווית השעה, ולכן צעדים 1, 2 ו-4 נחתכו (‏CODEX_AUDIT_REASSESSMENT, ‏F01).

מה נבדק
--------
* חלון שמגיע לכל אחד מארבעת צעדי ההתאמה — **והצעד נמדד, לא מונח**: אם החלון
  כבר לא מגיע לצעד שלו, הבדיקה נכשלת בשם הצעד ולא עוברת בשקט.
* המקרה שקודקס שחזר (הנדסת תוכנה שנה ב׳, חמישה קורסים, יעד של שלושה ימים).
* ערכה בהירה וכהה, וצפיפות פיקסלים 1 ו-2.
* שורות של 12px בצעד 4 (מה שקודקס ראה) — עם גלילה פנימית: שורת הימים הדביקה
  נשארת מעל התוויות.
* רשת של 1000–1199px (בלי התאמה) — גם שם נחתכה תחתית הספרות בשורה של 20px;
  הדפסה (התאים סטטיים) וטלפון (אין רשת) — ללא שינוי.

"מוסתרת" = נקודה ב-70% וב-90% מגובה הטקסט, בתוך תיבת הגלילה, אינה פוגעת
בתווית עצמה. השרת מצביע על מסד ריק, ולכן רק הקטלוג הקפוא נקרא.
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

STORAGE_KEY = "braude_schedule_builder_v1"  # אין לשנותו — ראו CLAUDE.md
PROGRAM = "הנדסת תוכנה"

#: ‏(חלון, הצעד שהוא מגיע אליו) בקטלוג הקפוא, הנדסת תוכנה שנה ג׳ סמסטר א׳,
#: הקורסים המומלצים. נמדד ב-2026-12-13.
FIT_WINDOWS = [
    ((1920, 1400), "1"),
    ((1920, 1200), "2"),
    ((1440, 900), "3"),
    ((1366, 768), "4"),
]

#: ‏המקרה של קודקס: הנדסת תוכנה שנה ב׳ סמסטר א׳, יעד של שלושה ימים.
CODEX_CODES = ["11129", "61739", "61778", "61911", "62018"]
CODEX_WINDOWS = [(1920, 1080), (1440, 900), (1280, 720)]


@pytest.fixture(scope="module")
def server(tmp_path_factory):
    db = tmp_path_factory.mktemp("empty-db")
    sock = socket.socket()
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]
    sock.close()
    app = create_app(config={"allow_network": False, "db_root": str(db)})
    srv = make_server("127.0.0.1", port, app, threaded=True)
    thread = threading.Thread(target=srv.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{port}/"
    finally:
        srv.shutdown()
        thread.join(timeout=5)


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


def _context(browser, size, scheme="light", dpr=1):
    ctx = browser.new_context(
        viewport={"width": size[0], "height": size[1]},
        color_scheme=scheme,
        device_scale_factor=dpr,
    )
    page = ctx.new_page()
    page.errors = []  # type: ignore[attr-defined]
    page.on("pageerror", lambda e: page.errors.append(str(e)))  # type: ignore[attr-defined]
    return ctx, page


def _settle(page):
    page.wait_for_selector("#schedule-grid .ev", timeout=20000)
    page.wait_for_function(
        "() => !!document.getElementById('schedule-grid').style.getPropertyValue('--slot-h')",
        timeout=15000,
    )
    page.wait_for_timeout(1200)


def _open_recommended(browser, server, size, scheme="light", dpr=1):
    """הנדסת תוכנה, שנה ג׳, סמסטר א׳, הקורסים המומלצים — כמו test_wide_fit_browser."""
    ctx, page = _context(browser, size, scheme, dpr)
    page.goto(server)
    page.wait_for_timeout(2500)
    page.select_option("#select-program", PROGRAM)
    page.select_option("#select-year", "3")
    page.select_option("#select-term", "א")
    page.wait_for_timeout(2500)
    page.click("#step-year-next")
    page.click("#btn-restore-recommended")
    _settle(page)
    _show_grid(page)
    return ctx, page


def _open_codex_case(browser, server, size, scheme="light"):
    """שנה ב׳, סמסטר א׳, חמשת הקורסים ויעד של שלושה ימים — דרך המצב השמור."""
    ctx, page = _context(browser, size, scheme)
    page.goto(server)
    page.wait_for_timeout(2500)
    page.select_option("#select-program", PROGRAM)
    page.select_option("#select-year", "2")
    page.select_option("#select-term", "א")
    page.wait_for_timeout(1500)
    page.evaluate(
        """(a) => { const s = JSON.parse(localStorage.getItem(a.key) || '{}');
                    s.codes = a.codes; s.targetDays = 3;
                    localStorage.setItem(a.key, JSON.stringify(s)); }""",
        {"key": STORAGE_KEY, "codes": CODEX_CODES},
    )
    page.reload()
    page.wait_for_timeout(1500)
    _settle(page)
    _show_grid(page)
    return ctx, page


STATE = """() => {
  const g = document.getElementById('schedule-grid');
  const box = document.getElementById('grid-scroll');
  return {
    fit: document.getElementById('step-schedule').getAttribute('data-fit'),
    slot: parseFloat(g.style.getPropertyValue('--slot-h')),
    labels: g.querySelectorAll('.tl.hour').length,
    innerScroll: box.scrollHeight > box.clientHeight + 1,
  };
}"""

#: ‏לכל תווית שהנקודה ב-``frac`` מגובה הטקסט שלה נמצאת על המסך, בתוך תיבת
#: הגלילה ומתחת לשורת הימים: האם הנקודה פוגעת בתווית עצמה. מחזיר כמה נבדקו ואילו מכוסות, ובמה.
COVERED = """(frac) => {
  const box = document.getElementById('grid-scroll').getBoundingClientRect();
  // ‏מתחת לשורת הימים בלבד: מה שגולל אל מתחתיה מוסתר בכוונה (שורה דביקה).
  const hdBottom = Math.max(0, ...[...document.querySelectorAll('#schedule-grid .hd')]
    .map(h => h.getBoundingClientRect()).filter(r => r.width && r.height).map(r => r.bottom));
  let checked = 0;
  const covered = [...document.querySelectorAll('#schedule-grid .tl.hour')].flatMap(tl => {
    const r = document.createRange(); r.selectNodeContents(tl);
    const b = r.getBoundingClientRect();
    if (!b.height) return [];
    const y = b.top + b.height * frac;
    if (y < Math.max(box.top, hdBottom, 0) || y > Math.min(box.bottom, innerHeight - 1)) return [];
    checked += 1;
    const hit = document.elementFromPoint(b.left + b.width / 2, y);
    if (hit === tl || tl.contains(hit)) return [];
    return [tl.textContent.trim() + ' <- ' + (hit ? hit.tagName.toLowerCase() + '.' + [...hit.classList].join('.') : 'nothing')];
  });
  return {checked, covered};
}"""

#: ‏שורת הימים: כל כותרת יום גלויה מקבלת את הנקודה שבמרכזה.
HEADERS_ON_TOP = """() => [...document.querySelectorAll('#schedule-grid .hd')].every(h => {
  const r = h.getBoundingClientRect();
  if (!r.width || !r.height) return true;  // ‏עמודת יום ריקה ומקופלת (שישי)
  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return hit === h || h.contains(hit);
})"""


def _show_grid(page):
    """הרשת על המסך, ממש מתחת לכותרת האפליקציה. בלי זה רובה מתחת לקפל; ובראש
    המסך ממש שורת הימים מחליקה אל מתחת לכותרת (‏--hd-shift) ומכסה בכוונה את
    השורה הראשונה — התנהגות דביקה רצויה, לא התקלה שנבדקת כאן."""
    page.evaluate(
        """() => {
          const grid = document.getElementById('grid-scroll');
          grid.scrollIntoView({block: 'start'});
          const head = document.querySelector('.app-header');
          const bottom = head ? Math.max(0, head.getBoundingClientRect().bottom) : 0;
          window.scrollBy(0, grid.getBoundingClientRect().top - bottom - 12);
        }"""
    )
    page.wait_for_timeout(400)


def _assert_labels_readable(page, where, at_least=6):
    for frac in (0.7, 0.9):
        out = page.evaluate(COVERED, frac)
        assert out["checked"] >= at_least, f"{where}: רק {out['checked']} תוויות נמדדו"
        assert out["covered"] == [], (
            f"{where}: תוויות שעה מכוסות ב-{int(frac * 100)}%: {out['covered']}"
        )
    assert page.evaluate(HEADERS_ON_TOP), f"{where}: כותרת יום מכוסה"


# ==========================================================================
# 1. כל צעד התאמה, בשתי הערכות
# ==========================================================================
@pytest.mark.parametrize("scheme", ["light", "dark"])
@pytest.mark.parametrize("size,fit", FIT_WINDOWS, ids=lambda v: f"{v[0]}x{v[1]}" if isinstance(v, tuple) else f"fit{v}")
def test_hour_labels_are_whole_at_every_fit_level(browser, server, size, fit, scheme):
    ctx, page = _open_recommended(browser, server, size, scheme)
    try:
        st = page.evaluate(STATE)
        assert st["fit"] == fit, f"החלון {size} כבר לא מגיע לצעד {fit}: {st}"
        assert st["labels"] >= 8, st
        _assert_labels_readable(page, f"{size} {scheme} fit {fit}")
        assert page.errors == []  # type: ignore[attr-defined]
    finally:
        ctx.close()


@pytest.mark.parametrize("size,fit", [FIT_WINDOWS[0], FIT_WINDOWS[3]], ids=["fit1", "fit4"])
def test_hour_labels_are_whole_at_device_scale_two(browser, server, size, fit):
    ctx, page = _open_recommended(browser, server, size, "dark", dpr=2)
    try:
        assert page.evaluate(STATE)["fit"] == fit
        _assert_labels_readable(page, f"{size} dpr2")
    finally:
        ctx.close()


# ==========================================================================
# 2. המקרה של קודקס
# ==========================================================================
@pytest.mark.parametrize("size", CODEX_WINDOWS, ids=lambda s: f"{s[0]}x{s[1]}")
def test_the_reported_case_shows_every_hour_label(browser, server, size):
    ctx, page = _open_codex_case(browser, server, size)
    try:
        assert page.evaluate("window.slotwise.getState().codes.length") == len(CODEX_CODES)
        st = page.evaluate(STATE)
        assert st["fit"] in ("1", "2", "3", "4"), st
        _assert_labels_readable(page, f"codex case {size} fit {st['fit']}")
    finally:
        ctx.close()


# ==========================================================================
# 3. שורות של 12px בצעד 4, עם גלילה פנימית
# ==========================================================================
def test_twelve_pixel_rows_keep_labels_and_the_sticky_day_row(browser, server):
    """הגובה שקודקס ראה בצעד 4. ‏--slot-h נקבע ידנית רק כאן: בצעד 4 ההתאמה
    אינה מחשבת אותו מחדש, ולכן הוא נשאר כפי שנקבע."""
    ctx, page = _open_recommended(browser, server, (1366, 768), "dark")
    try:
        assert page.evaluate(STATE)["fit"] == "4"
        page.evaluate(
            "() => document.getElementById('schedule-grid').style.setProperty('--slot-h', '12px')"
        )
        page.wait_for_timeout(200)
        st = page.evaluate(STATE)
        assert st["slot"] == 12 and st["innerScroll"], st
        for offset in (0, 37, 90):
            page.evaluate(f"() => {{ document.getElementById('grid-scroll').scrollTop = {offset}; }}")
            page.wait_for_timeout(150)
            _assert_labels_readable(page, f"12px rows, scrollTop {offset}")
    finally:
        ctx.close()


# ==========================================================================
# 4. רשת בלי התאמה; ומה שאינו מושפע: הדפסה, טלפון
# ==========================================================================
def test_the_grid_between_1000_and_1199_keeps_whole_labels_too(browser, server):
    """שורות של 20px: התווית צריכה 20.5px (שורה של 19.5px וריפוד של 1px), ולכן
    גם כאן נחתכה תחתית הספרות לפני התיקון — פחות בולט, אותה סיבה."""
    ctx, page = _open_recommended(browser, server, (1100, 900))
    try:
        assert page.evaluate(STATE)["fit"] is None
        _assert_labels_readable(page, "1100x900")
    finally:
        ctx.close()


def test_print_keeps_the_time_column_static(browser, server):
    ctx, page = _open_recommended(browser, server, (1920, 1400))
    try:
        page.emulate_media(media="print")
        page.wait_for_timeout(300)
        pos = page.evaluate(
            """() => ['.tl.hour', '.hd'].map(s =>
                 getComputedStyle(document.querySelector('#schedule-grid ' + s)).position)"""
        )
        assert pos == ["static", "static"], pos
    finally:
        ctx.close()


def test_phones_still_get_the_day_list(browser, server):
    ctx, page = _context(browser, (390, 844))
    try:
        page.goto(server)
        page.wait_for_timeout(2500)
        page.select_option("#select-program", PROGRAM)
        page.select_option("#select-year", "3")
        page.select_option("#select-term", "א")
        page.wait_for_timeout(2500)
        page.click("#step-year-next")
        page.click("#btn-restore-recommended")
        page.wait_for_function(
            "() => { const r = window.slotwise.getRuntime(); return !!r.solve && !r.solveBusy; }",
            timeout=30000,
        )
        page.wait_for_timeout(800)
        assert page.evaluate(
            "() => document.getElementById('grid-scroll').getClientRects().length"
        ) == 0, "בטלפון אין רשת שבועית"
    finally:
        ctx.close()
