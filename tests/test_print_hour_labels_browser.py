"""תוויות השעה בהדפסה ובגיליון ה-A4 של "צפייה במערכת המלאה" (2026-12-13).

אותה תקלה כמו ‏F01 על המסך (test_hour_labels_browser.py), במקום אחר: תווית
השעה (13px, שורה של 19.5px) גבוהה ממשבצת של רבע שעה בגובה ההדפסה (‏17px), וגולשת
אל תא הרבע הבא. כל תאי עמודת השעות הם פריטי grid באותו z-index (2, מ-‎.tl‎), והתא
הבא — אטום, ובא אחריה ב-DOM — נצבע מעליה וחותך את תחתית הספרות. ב-PDF של
‎854ee24‎ "12:00" נחתך בחציו. התיקון של ‏F01 היה למסך בלבד (‎@media screen‎),
ולתצוגת ההתאמה של השכבה היה כלל משלה; הנייר והגיליון נשארו בלי.

הבדיקה: נקודות ב-70% וב-90% מגובה הטקסט של כל תווית — ‏elementFromPoint חייב
להחזיר את התווית עצמה, לא תא אחר. ההדפסה נבדקת ב-``emulate_media("print")`` בחלון
ברוחב עמוד A4, והגיליון אחרי "הגדלה". מערכת שלמה (סמסטר א׳) כאן; מערכת חלקית עם
האזהרה — ב-test_partial_times_browser.py, שיש לו את הקטלוג הדליל.
"""

from __future__ import annotations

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
#: ‏רוחב עמוד A4 ב-96dpi (210mm). הגובה גדול, כדי שכל הדף בחלון בבת אחת.
A4_VIEW = (794, 2200)
#: ‏מתחת ל-1200px הכפתור "צפייה במערכת המלאה" תמיד מוצג, והרשת עדיין רשת.
SHEET_VIEW = (1100, 900)
CODEX_CODES = ["11129", "61739", "61778", "61911", "62018"]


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


def _open(browser, server, size, year, codes=None):
    ctx = browser.new_context(viewport={"width": size[0], "height": size[1]})
    page = ctx.new_page()
    page.errors = []  # type: ignore[attr-defined]
    page.on("pageerror", lambda e: page.errors.append(str(e)))  # type: ignore[attr-defined]
    page.goto(server)
    page.wait_for_timeout(2500)
    page.select_option("#select-program", PROGRAM)
    page.select_option("#select-year", year)
    page.select_option("#select-term", "א")
    page.wait_for_timeout(2000)
    if codes is None:
        page.click("#step-year-next")
        page.click("#btn-restore-recommended")
    else:
        page.evaluate(
            """(a) => { const s = JSON.parse(localStorage.getItem(a.key) || '{}');
                        s.codes = a.codes; localStorage.setItem(a.key, JSON.stringify(s)); }""",
            {"key": STORAGE_KEY, "codes": codes},
        )
        page.reload()
        page.wait_for_timeout(1500)
    # ‏ברוחב A4 (מתחת ל-1000px) המסך מראה את רשימת הימים; הרשת קיימת, ונראית בהדפסה.
    page.wait_for_selector("#schedule-grid .ev", state="attached", timeout=20000)
    page.wait_for_timeout(1500)
    return ctx, page


#: ‏נקודות ב-70% וב-90% מגובה הטקסט של כל תווית שעה ברשת שנבחרה.
COVERED = """(a) => {
  const grid = document.querySelector(a.grid);
  let checked = 0;
  const covered = [];
  for (const tl of grid.querySelectorAll('.tl.hour')) {
    tl.scrollIntoView({block: 'center'});
    const r = document.createRange(); r.selectNodeContents(tl);
    const b = r.getBoundingClientRect();
    if (!b.height) continue;
    for (const frac of [0.7, 0.9]) {
      const y = b.top + b.height * frac;
      if (y < 0 || y > innerHeight - 1) continue;
      checked += 1;
      const hit = document.elementFromPoint(b.left + b.width / 2, y);
      if (hit === tl || tl.contains(hit)) continue;
      covered.push(tl.textContent.trim() + '@' + frac + ' <- ' +
                   (hit ? hit.tagName.toLowerCase() + '.' + [...hit.classList].join('.') : 'nothing'));
    }
  }
  return {checked, covered, hours: grid.querySelectorAll('.tl.hour').length};
}"""


def _labels(page, grid):
    return page.evaluate(COVERED, {"grid": grid})


def _print_view(page):
    page.emulate_media(media="print")
    # ‏fitGridToPage רץ כשמצב ההדפסה מתחלף; המדידה נמשכת כמה פריימים.
    page.wait_for_timeout(1200)


@pytest.mark.parametrize("year, codes", [("3", None), ("2", CODEX_CODES)],
                         ids=["year3-recommended", "codex-case"])
def test_printed_hour_labels_are_whole(browser, server, year, codes):
    ctx, page = _open(browser, server, A4_VIEW, year, codes)
    try:
        _print_view(page)
        r = _labels(page, "#schedule-grid")
        assert r["checked"] >= 2 * r["hours"] >= 12, r
        assert r["covered"] == [], r
        # ‏תיקון A למסך עדיין לא חל על הנייר: התאים נשארים סטטיים.
        pos = page.evaluate(
            "getComputedStyle(document.querySelector('#schedule-grid .tl.hour')).position"
        )
        assert pos == "static"
        assert page.errors == []  # type: ignore[attr-defined]
    finally:
        ctx.close()


def test_the_zoomed_a4_sheet_keeps_hour_labels_whole(browser, server):
    ctx, page = _open(browser, server, SHEET_VIEW, "3")
    try:
        page.click("#btn-full")
        page.wait_for_timeout(1200)
        page.click("#sheet-zoom")
        page.wait_for_timeout(1000)
        r = _labels(page, "#sheet-grid")
        assert r["checked"] >= 2 * r["hours"] >= 12, r
        assert r["covered"] == [], r
    finally:
        ctx.close()


def test_the_fitted_sheet_still_keeps_hour_labels_whole(browser, server):
    """‏הכלל הקיים של ‎.sheet-fit‎ — לא השתנה, רק נבדק."""
    ctx, page = _open(browser, server, SHEET_VIEW, "3")
    try:
        page.click("#btn-full")
        page.wait_for_timeout(1200)
        r = _labels(page, "#sheet-fit-grid")
        assert r["checked"] >= 6, r
        assert r["covered"] == [], r
    finally:
        ctx.close()


def test_the_screen_grid_is_unchanged_by_the_print_rule(browser, server):
    """‏תיקון A: על המסך התווית דביקה ב-z-index 3, ושורת הימים מעליה ב-4."""
    ctx, page = _open(browser, server, (1440, 900), "3")
    try:
        z = page.evaluate(
            """() => ['.slot', '.tl:not(.hour)', '.tl.hour', '.hd'].map(s => {
                 const e = document.querySelector('#schedule-grid ' + s);
                 return e ? getComputedStyle(e).position + ':' + getComputedStyle(e).zIndex : null; })"""
        )
        assert z[1:] == ["sticky:2", "sticky:3", "sticky:4"], z
    finally:
        ctx.close()
