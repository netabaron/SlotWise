"""סמסטר דליל: חלון, ואזהרה "המערכת חלקית" לצד הפירוט הקיים (F02, ‏2026-12-13).

עד כאן החלון של "מועדי השיעורים עוד לא פורסמו" נפתח רק כשבסמסטר **אין אף**
קבוצה עם מועד (``timed == 0``). כשהבנייה הלילית הביאה קבוצה אחת עם מועד
בסמסטר ב׳, החלון הפסיק להיפתח, ובחירה מעורבת הציגה רשת חלקית בלי שום הסבר
(‏CODEX_AUDIT_REASSESSMENT, ‏F02).

התיקון: בסמסטר שלפחות ממחצית הקבוצות שלו יש מועד — חלון אחד לסמסטר בסשן,
ומעל מערכת שלרכיב בה אין מועד שורה שאומרת שהיא חלקית. התיקון **אינו**:

* מסתיר את שורת "ללא מועד קבוע" — סוגי הרכיבים, הנ"ז והתמרור של קבוצה מלאה
  נשארים בדיוק כמו קודם (ממצא P1 של Codex על הגרסה הקודמת של התיקון);
* אומר למה אין מועד — לפרויקט, למשל, אין מועד קבוע מלכתחילה (12060 + 61998).

הקטלוג כאן נגזר מהקטלוג הקפוא, ובו כמה קבוצות של סמסטר ב׳ קיבלו מפגש:

* ‏61739 — כל הקבוצות שלו בסמסטר ב׳ (קורס שלם);
* ‏11129 — ההרצאה בלבד; התרגולים בלי מועד (הרצאה עם מועד, תרגול בלי);
* ‏61911 — זוג אחד מתוך שניים (הרצאה ותרגול) עם מועד: לכל רכיב יש חלופה עם
  מועד, ולכן הוא אינו חסר;
* ‏62018 — בלי מועד, והקבוצות שלו בסמסטר ב׳ מלאות;
* ‏12060 ו-‏61998 — כמו ב-data/catalog של 2026-12-13 (שמות המרצים הוחלפו):
  ‏12060 הרצאה עם מועד בסמסטר ב׳, ו-‏61998 פרויקט בלי מועד קבוע בשני הסמסטרים;
* כל השאר — בלי מועד, כמו בקטלוג הקפוא.

כך ב׳ "דליל" וא׳ נשאר כמו שהוא. הגבול (מתחת, בדיוק ומעל 50%) נבדק במספרים
מבוקרים: התשובה של ‏/api/bootstrap מוחלפת בדפדפן, והקורסים עצמם לא.

הקטלוג מוחלף ל-module הזה בלבד: ``SLOTWISE_CATALOG_DIR`` ו-``importlib.reload``
של ``shipped_catalog`` — כמו ב-test_hosting_headers.py — ומוחזר בסוף.
"""

from __future__ import annotations

import importlib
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
NO_TIMES = STRINGS["app"]["noTimes"]
GRID = STRINGS["app"]["grid"]
CREDITS = STRINGS["app"]["credits"]["withUnit"]
STORAGE_KEY = "braude_schedule_builder_v1"  # אין לשנותו — ראו CLAUDE.md
PROGRAM = "הנדסת תוכנה"
FIXTURE = ROOT / "tests" / "fixtures" / "catalog"
WARNING = NO_TIMES["partialSchedule"]
FULL_FLAG = "הקורס מלא"  # FULL_STATUS ב-app.js

FULL_B = "61739"      # כל הקבוצות בסמסטר ב׳ עם מועד
HALF_B = "11129"      # ההרצאה עם מועד, התרגולים בלי
ALT_B = "61911"       # לכל רכיב חלופה אחת עם מועד ואחת בלי
NONE_B = "61778"      # אף קבוצה בסמסטר ב׳ עם מועד
FULLGROUP_B = "62018" # בלי מועד, וכל הקבוצות בסמסטר ב׳ מלאות
TIMED_12060 = "12060" # ‏data/catalog: הרצאה עם מועד בסמסטר ב׳
PROJECT = "61998"     # ‏"פרויקט מסכם שלב א׳": פרויקט, בלי מועד קבוע

# ‏מ-data/catalog/catalog.jsonl, בנייה 2026-12-13; שמות המרצים הוחלפו.
REC_12060 = {
    "code": "12060", "name": "אנגלית מתקדמים ב'(מכינה)", "credits": 0.0,
    "groups": [{"group_id": "278803300/2", "kind": "הרצאה", "lecturer": "מרצה א׳",
                "semester": "ב", "note": "", "status_note": "", "linked_to": [],
                "meetings": [{"day": 2, "start": 770, "end": 1010, "room": "220 M",
                              "building": "", "semester": "ב"}]}],
}
PROJECT_B_GROUP = {"group_id": "271060430", "kind": "פרויקט", "lecturer": "מרצה ב׳",
                   "semester": "ב", "note": "אין מועד קבוע", "status_note": "",
                   "linked_to": [], "meetings": []}

DESKTOP = (1440, 1000)
PHONE = (390, 844)


def fill(template: str, **values) -> str:
    out = template
    for key, value in values.items():
        out = out.replace("{" + key + "}", str(value))
    return out


def _meeting(day, start, end):
    return [{"day": day, "start": start, "end": end, "room": "101 M", "building": "",
             "semester": "ב"}]


def _sparse_catalog(target: Path) -> None:
    target.mkdir(parents=True, exist_ok=True)
    (target / "catalog.meta.json").write_text(
        (FIXTURE / "catalog.meta.json").read_text(encoding="utf-8"), encoding="utf-8"
    )
    slots = iter([(1, 510, 690), (1, 720, 900), (4, 510, 600), (4, 630, 720)])
    rows = []
    for line in (FIXTURE / "catalog.jsonl").read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        rec = json.loads(line)
        for group in rec["groups"]:
            if group["semester"] != "ב":
                continue
            if rec["code"] == FULL_B:
                group["meetings"] = _meeting(*next(slots))
            elif rec["code"] == HALF_B and group["kind"] == "הרצאה":
                group["meetings"] = _meeting(3, 600, 780)
            elif rec["code"] == ALT_B and group["group_id"] == "271060230":
                group["meetings"] = _meeting(5, 510, 600)
            elif rec["code"] == ALT_B and group["group_id"] == "271060230/2":
                group["meetings"] = _meeting(5, 630, 720)
            elif rec["code"] == FULLGROUP_B:
                group["status_note"] = FULL_FLAG
        if rec["code"] == PROJECT:
            rec["groups"].append(dict(PROJECT_B_GROUP))
        rows.append(json.dumps(rec, ensure_ascii=False))
    rows.append(json.dumps(REC_12060, ensure_ascii=False))
    (target / "catalog.jsonl").write_text("\n".join(rows) + "\n", encoding="utf-8")


@pytest.fixture(scope="module")
def app(tmp_path_factory):
    catalog = tmp_path_factory.mktemp("sparse-catalog")
    _sparse_catalog(catalog)
    db = tmp_path_factory.mktemp("empty-db")
    import shipped_catalog  # noqa: PLC0415

    with pytest.MonkeyPatch.context() as mp:
        mp.setenv("SLOTWISE_CATALOG_DIR", str(catalog))
        importlib.reload(shipped_catalog)
        try:
            yield create_app(config={"allow_network": False, "db_root": str(db)})
        finally:
            mp.undo()
            importlib.reload(shipped_catalog)


@pytest.fixture(scope="module")
def timing(app):
    return app.test_client().get("/api/bootstrap").get_json()["timed_by_term"]


@pytest.fixture(scope="module")
def server(app):
    sock = socket.socket()
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]
    sock.close()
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
            b = pw.chromium.launch()
        except Exception as exc:  # אין דפדפן מותקן — לא כישלון של הקוד
            pytest.skip(f"אין דפדפן ל-Playwright: {exc}")
        try:
            yield b
        finally:
            b.close()


def _open(browser, server, term, size=DESKTOP, b_timing=None):
    """‏b_timing=(groups, timed): התשובה של ‏/api/bootstrap לסמסטר ב׳ מוחלפת."""
    ctx = browser.new_context(viewport={"width": size[0], "height": size[1]}, color_scheme="dark")
    pg = ctx.new_page()
    pg.errors = []  # type: ignore[attr-defined]
    pg.on("pageerror", lambda e: pg.errors.append(str(e)))  # type: ignore[attr-defined]
    if b_timing is not None:
        def fake(route):
            response = route.fetch()
            body = response.json()
            body["timed_by_term"]["ב"] = {"groups": b_timing[0], "timed": b_timing[1]}
            route.fulfill(response=response, json=body)

        pg.route("**/api/bootstrap", fake)
    pg.goto(server)
    pg.wait_for_timeout(2500)
    pg.select_option("#select-program", PROGRAM)
    pg.select_option("#select-year", "3")
    pg.select_option("#select-term", term)
    pg.wait_for_timeout(1500)
    return ctx, pg


def _choose_codes(pg, codes):
    pg.evaluate(
        """(a) => { const s = JSON.parse(localStorage.getItem(a.key) || '{}');
                    s.codes = a.codes;
                    localStorage.setItem(a.key, JSON.stringify(s)); }""",
        {"key": STORAGE_KEY, "codes": list(codes)},
    )
    pg.reload()
    pg.wait_for_timeout(1500)
    pg.keyboard.press("Escape")  # ‏החלון, אם נפתח, אינו מעניין כאן


def _wait_solved(pg):
    pg.wait_for_function(
        "() => { const r = window.slotwise.getRuntime();"
        " return !!r.solve && !r.solveBusy && !r.coursesBusy; }",
        timeout=30000,
    )
    pg.wait_for_timeout(600)


def _results(browser, server, term, codes, size=DESKTOP, b_timing=None):
    ctx, pg = _open(browser, server, term, size, b_timing)
    _choose_codes(pg, codes)
    _wait_solved(pg)
    return ctx, pg, pg.evaluate(RESULTS)


DIALOG = """() => {
  const d = document.getElementById('no-times-dialog');
  return {open: d.open,
          title: document.getElementById('no-times-title').textContent.trim(),
          body: document.getElementById('no-times-body').textContent.trim()};
}"""

RESULTS = """() => {
  const shown = id => { const e = document.getElementById(id); return !!e && !e.hidden && e.getClientRects().length > 0; };
  const text = id => { const e = document.getElementById(id); return e && !e.hidden ? e.textContent.trim() : ''; };
  const visible = sel => [...document.querySelectorAll(sel)].filter(e => e.getClientRects().length > 0).length;
  return {
    partial: text('schedule-partial-times'),
    partialShown: shown('schedule-partial-times'),
    unscheduled: text('schedule-unscheduled'),
    unscheduledShown: shown('schedule-unscheduled'),
    fullFlags: visible('#schedule-unscheduled .unscheduled-full'),
    noTimes: shown('schedule-no-times'),
    noTimesSub: text('schedule-no-times-sub'),
    blocks: visible('#schedule-grid .ev'),
    lessons: visible('#schedule-days .dl-lesson'),
  };
}"""


def _term_label(pg, term) -> str:
    return pg.evaluate(
        "(t) => [...document.querySelectorAll('#select-term option')]"
        ".find(o => o.value === t).textContent.trim()",
        term,
    )


def _name(pg, code) -> str:
    return pg.evaluate(
        "(c) => window.slotwise.getRuntime().courses.find(x => x.code === c).name", code
    )


def _item(name, kinds, credits=None) -> str:
    """פריט אחד בשורת "ללא מועד קבוע", בנוסח של strings.json."""
    if credits is None:
        return fill(GRID["unscheduledItemNoCredits"], name=name, kind=", ".join(kinds))
    return fill(GRID["unscheduledItem"], name=name, kind=", ".join(kinds),
                credits=fill(CREDITS, value=credits))


def _line(*items) -> str:
    return fill(GRID["unscheduled"], list=", ".join(items))


# ==========================================================================
# 0. הנתונים והנוסח
# ==========================================================================
def test_the_derived_catalog_makes_b_sparse_and_leaves_a_alone(timing):
    b, a = timing["ב"], timing["א"]
    assert 0 < b["timed"] < b["groups"] * 0.5, timing
    assert a["timed"] >= a["groups"] * 0.5, timing


def test_the_copy_describes_listed_times_and_not_a_publication_delay():
    """‏Codex P1: אין בנתונים שדה שמבדיל פרויקט מקבוצה שמועדה טרם פורסם."""
    # ‏גם החלון והמצב הריק של "אין מועדים כלל" (2026-12-13, החלטת הבעלים).
    for key in ("partialSchedule", "titlePartial", "bodyTermPartial",
                "title", "bodyTerm", "bodyCourses"):
        for word in ("פורסמ", "יפורסם", "טרם", "עוד לא", "עוד אין"):
            assert word not in NO_TIMES[key], (key, word)
    assert "{" not in WARNING, "אין מונה ואין רשימת שמות — הפירוט בשורה שמתחת"
    assert "partialCourses" not in NO_TIMES


# ==========================================================================
# 1. החלון
# ==========================================================================
@pytest.mark.parametrize("size", [DESKTOP, PHONE], ids=["desktop", "phone"])
def test_a_sparse_term_opens_the_partial_popup(browser, server, size):
    ctx, pg = _open(browser, server, "ב", size)
    try:
        d = pg.evaluate(DIALOG)
        assert d["open"], d
        assert d["title"] == NO_TIMES["titlePartial"]
        assert d["body"] == fill(NO_TIMES["bodyTermPartial"], term=_term_label(pg, "ב"))
        assert pg.errors == []  # type: ignore[attr-defined]
    finally:
        ctx.close()


def test_the_partial_popup_shows_once_per_term_per_session(browser, server):
    ctx, pg = _open(browser, server, "ב")
    try:
        pg.click("#no-times-ok")
        pg.wait_for_timeout(300)
        pg.select_option("#select-term", "א")
        pg.wait_for_timeout(1200)
        assert not pg.evaluate(DIALOG)["open"], "סמסטר א׳ אינו דליל"
        pg.select_option("#select-term", "ב")
        pg.wait_for_timeout(1200)
        assert not pg.evaluate(DIALOG)["open"], "פעם אחת לסמסטר בסשן"
        pg.reload()
        pg.wait_for_timeout(2000)
        assert not pg.evaluate(DIALOG)["open"], "גם אחרי טעינה מחדש באותו סשן"
    finally:
        ctx.close()


def test_a_well_timed_term_opens_no_popup(browser, server):
    ctx, pg = _open(browser, server, "א")
    try:
        assert not pg.evaluate(DIALOG)["open"]
    finally:
        ctx.close()


# ==========================================================================
# 2. הגבול: 0, אחת, מתחת, בדיוק ומעל מחצית (מספרים מבוקרים)
# ==========================================================================
@pytest.mark.parametrize(
    "timed, sparse",
    [(1, True), (499, True), (500, False), (501, False)],
    ids=["1-of-1000", "499-of-1000", "500-of-1000", "501-of-1000"],
)
def test_the_threshold_is_strictly_below_half(browser, server, timed, sparse):
    ctx, pg = _open(browser, server, "ב", b_timing=(1000, timed))
    try:
        d = pg.evaluate(DIALOG)
        assert d["open"] is sparse, (timed, d)
        if sparse:
            assert d["title"] == NO_TIMES["titlePartial"]
        _choose_codes(pg, [FULL_B, NONE_B])
        _wait_solved(pg)
        r = pg.evaluate(RESULTS)
        assert r["partialShown"] is sparse, (timed, r)
        assert r["unscheduledShown"], "שורת \"ללא מועד קבוע\" נשארת משני צידי הגבול"
        assert r["blocks"] > 0, r
        assert pg.errors == []  # type: ignore[attr-defined]
    finally:
        ctx.close()


def test_zero_timed_groups_keeps_the_original_popup_and_empty_state(browser, server):
    ctx, pg = _open(browser, server, "ב", b_timing=(1000, 0))
    try:
        d = pg.evaluate(DIALOG)
        assert d["open"] and d["title"] == NO_TIMES["title"], d
        assert d["body"] == fill(NO_TIMES["bodyTerm"], term=_term_label(pg, "ב"))
        _choose_codes(pg, [FULL_B, NONE_B])
        pg.wait_for_timeout(2500)
        r = pg.evaluate(RESULTS)
        assert r["noTimes"] and not r["partialShown"] and r["blocks"] == 0, r
    finally:
        ctx.close()


# ==========================================================================
# 3. התוצאות: האזהרה לצד הפירוט, לא במקומו
# ==========================================================================
@pytest.mark.parametrize("size", [DESKTOP, PHONE], ids=["desktop", "phone"])
def test_a_mixed_selection_warns_and_keeps_kinds_and_credits(browser, server, size):
    ctx, pg, r = _results(browser, server, "ב", [FULL_B, NONE_B], size)
    try:
        assert r["partialShown"] and r["partial"] == WARNING, r
        assert r["unscheduled"] == _line(_item(_name(pg, NONE_B), ["הרצאה", "תרגול"], 3)), r
        assert not r["noTimes"], r
        if size == DESKTOP:
            assert r["blocks"] > 0, "הרשת מציגה את מה שיש לו מועד"
        else:
            assert r["lessons"] > 0 and r["blocks"] == 0, "בטלפון — רשימת הימים, והיא נראית"
        assert pg.errors == []  # type: ignore[attr-defined]
    finally:
        ctx.close()


def test_a_timed_lecture_with_untimed_tutorials_names_the_tutorial(browser, server):
    ctx, pg, r = _results(browser, server, "ב", [FULL_B, HALF_B])
    try:
        assert r["partial"] == WARNING, r
        # ‏לקורס שחלקו משובץ — סוג הרכיב בלבד, בלי נ"ז (unscheduledCourses).
        assert r["unscheduled"] == _line(_item(_name(pg, HALF_B), ["תרגול"])), r
        assert r["blocks"] > 0
    finally:
        ctx.close()


def test_a_lone_course_with_a_timed_lecture_is_still_partial(browser, server):
    ctx, pg, r = _results(browser, server, "ב", [HALF_B])
    try:
        assert r["partial"] == WARNING, "מערכת עם הרצאה בלבד אינה שלמה"
        assert r["unscheduled"] == _line(_item(_name(pg, HALF_B), ["תרגול"])), r
    finally:
        ctx.close()


def test_codex_example_12060_with_the_project_61998(browser, server):
    """‏12060 + 61998: הפרויקט אינו מתואר כמשהו שמועדו "עוד לא פורסם"."""
    ctx, pg, r = _results(browser, server, "ב", [TIMED_12060, PROJECT])
    try:
        assert r["partial"] == WARNING, r
        assert r["unscheduled"] == _line(_item(_name(pg, PROJECT), ["פרויקט"], 4)), r
        assert r["blocks"] == 1, r
        assert pg.errors == []  # type: ignore[attr-defined]
    finally:
        ctx.close()


def test_a_full_untimed_group_keeps_its_own_full_marker(browser, server):
    ctx, pg, r = _results(browser, server, "ב", [FULL_B, FULLGROUP_B])
    try:
        assert r["partial"] == WARNING, r
        assert _name(pg, FULLGROUP_B) in r["unscheduled"], r
        assert GRID["groupFull"] in r["unscheduled"] and r["fullFlags"] == 1, r
    finally:
        ctx.close()


def test_a_timed_alternative_of_the_same_kind_is_not_missing(browser, server):
    ctx, pg, r = _results(browser, server, "ב", [ALT_B])
    try:
        assert r["blocks"] == 2, "ההרצאה והתרגול שיש להם מועד"
        assert not r["partialShown"] and not r["unscheduledShown"], r
    finally:
        ctx.close()


def test_a_fully_timed_selection_in_a_sparse_term_says_nothing_extra(browser, server):
    ctx, pg, r = _results(browser, server, "ב", [FULL_B])
    try:
        assert not r["partialShown"] and not r["unscheduledShown"], r
        assert not r["noTimes"] and r["blocks"] > 0, r
    finally:
        ctx.close()


def test_an_all_untimed_selection_keeps_the_existing_message(browser, server):
    ctx, pg, r = _results(browser, server, "ב", [NONE_B])
    try:
        assert r["noTimes"], r
        assert r["noTimesSub"] == NO_TIMES["bodyCourses"]
        assert not r["partialShown"], r
    finally:
        ctx.close()


def test_semester_a_keeps_the_no_fixed_time_line_alone(browser, server):
    ctx, pg, r = _results(browser, server, "א", [FULL_B, PROJECT])
    try:
        assert not r["partialShown"], r
        assert r["unscheduled"] == _line(_item(_name(pg, PROJECT), ["פרויקט"], 4)), r
        assert not r["noTimes"], r
    finally:
        ctx.close()


# ==========================================================================
# 4. המערכת המלאה (השכבה) וההדפסה
# ==========================================================================
SHEET = """() => {
  const s = id => { const e = document.getElementById(id);
                    return {text: e && !e.hidden ? e.textContent.trim() : '',
                            shown: !!e && !e.hidden && e.getClientRects().length > 0
                                   && getComputedStyle(e).visibility === 'visible'}; };
  return {fit: s('sheet-fit-partial'), a4: s('sheet-partial')};
}"""


def test_the_expanded_view_carries_the_warning_in_both_modes(browser, server):
    ctx, pg, r = _results(browser, server, "ב", [FULL_B, NONE_B], PHONE)
    try:
        assert r["partialShown"], r
        pg.click("#btn-full")
        pg.wait_for_timeout(1200)
        s = pg.evaluate(SHEET)
        assert s["fit"] == {"text": WARNING, "shown": True}, s
        assert not s["a4"]["shown"], "בהתאמה גיליון ה-A4 קיים למדידה בלבד"
        pg.click("#sheet-zoom")
        pg.wait_for_timeout(1000)
        s = pg.evaluate(SHEET)
        assert s["a4"] == {"text": WARNING, "shown": True}, s
        assert not s["fit"]["shown"], s
        assert pg.errors == []  # type: ignore[attr-defined]
    finally:
        ctx.close()


def test_the_expanded_view_of_a_complete_timetable_has_no_warning(browser, server):
    ctx, pg, r = _results(browser, server, "ב", [FULL_B], PHONE)
    try:
        pg.click("#btn-full")
        pg.wait_for_timeout(1200)
        s = pg.evaluate(SHEET)
        assert not s["fit"]["shown"] and not s["a4"]["shown"], s
        assert s["fit"]["text"] == "" and s["a4"]["text"] == "", s
    finally:
        ctx.close()


PRINTED = """() => {
  const e = document.getElementById('schedule-partial-times');
  const g = document.getElementById('grid-scroll').getBoundingClientRect();
  const h = document.getElementById('print-head').getBoundingClientRect();
  const r = e.getBoundingClientRect();
  return {shown: e.getClientRects().length > 0, text: e.textContent.trim(),
          belowHead: r.top >= h.bottom - 1, aboveGrid: r.bottom <= g.top + 1,
          unscheduled: document.getElementById('schedule-unscheduled').getClientRects().length > 0};
}"""


@pytest.mark.parametrize("codes, partial", [([FULL_B, NONE_B], True), ([FULL_B], False)],
                         ids=["partial", "complete"])
def test_the_printed_page_carries_the_warning_only_when_partial(browser, server, codes, partial):
    ctx, pg, r = _results(browser, server, "ב", codes)
    try:
        pg.emulate_media(media="print")
        pg.wait_for_timeout(600)
        p = pg.evaluate(PRINTED)
        assert p["shown"] is partial, p
        if partial:
            assert p["text"] == WARNING and p["belowHead"] and p["aboveGrid"], p
        assert not p["unscheduled"], "כמו קודם: הנייר מקבל את הרשת, לא את המקרא"
    finally:
        ctx.close()


#: ‏תוויות השעה על הנייר (כמו ב-test_print_hour_labels_browser): 70% ו-90%.
PRINTED_LABELS = """() => {
  let checked = 0; const covered = [];
  for (const tl of document.querySelectorAll('#schedule-grid .tl.hour')) {
    tl.scrollIntoView({block: 'center'});
    const r = document.createRange(); r.selectNodeContents(tl);
    const b = r.getBoundingClientRect();
    if (!b.height) continue;
    for (const frac of [0.7, 0.9]) {
      checked += 1;
      const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height * frac);
      if (!(hit === tl || tl.contains(hit))) covered.push(tl.textContent.trim() + '@' + frac);
    }
  }
  return {checked, covered};
}"""


def test_a_printed_partial_timetable_keeps_the_warning_and_whole_hour_labels(browser, server):
    ctx, pg, r = _results(browser, server, "ב", [FULL_B, NONE_B], (794, 2200))
    try:
        assert r["partialShown"], r
        pg.emulate_media(media="print")
        pg.wait_for_timeout(1200)
        p = pg.evaluate(PRINTED)
        assert p["shown"] and p["text"] == WARNING and p["belowHead"] and p["aboveGrid"], p
        labels = pg.evaluate(PRINTED_LABELS)
        assert labels["checked"] >= 6 and labels["covered"] == [], labels
    finally:
        ctx.close()
