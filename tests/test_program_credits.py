"""
נ"ז של קורס נלקחות מתוכנית הלימודים של הסטודנט/ית, לא מתוכנית ברירת המחדל.

‏**התקלה (2026-12-27).** ביוטכנולוגיה, שנה א' סמסטר א', הוספת ‏41305 (ביוכימיה,
סמסטר 3 בתוכנית): המונה הראה "— נ"ז" במקום ‏3.5. השרת חיפש את הנ"ז בתוכנית
ברירת המחדל — הנדסת תוכנה — ולכן כל קורס של מחלקה אחרת, מחוץ לסמסטר שנבחר,
חזר כ"לא ידוע". בדפדפן שכבר ביקר בסמסטר 3 התקלה הוסתרה: ``state.known``
זכר את המספר. לכן הבדיקות כאן פונות לשרת עצמו.

‏**הכלל.** קודם המסלול שנבחר; קורס שאינו בו — כל המסלולים יחד, בלי עדיפות
להנדסת תוכנה; וכשהם חלוקים — "לא ידוע".
"""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT / "src") not in sys.path:
    sys.path.insert(0, str(ROOT / "src"))

from web.api import create_app  # noqa: E402

BIO = "הנדסת ביוטכנולוגיה"
ELECTRONIC = "הנדסת חשמל ואלקטרוניקה"
SOFTWARE = "הנדסת תוכנה"
MATH = "מתמטיקה שימושית עם התמחות ב-AI ובאלגוריתמיקה"

BIOCHEMISTRY = "41305"  # ביוטכנולוגיה סמסטר 3, ‏3.5 נ"ז; אינו בהנדסת תוכנה
SHARED = "11121"  # ‏2.5 נ"ז בחשמל, ‏3.0 במתמטיקה
ALGORITHMS = "61753"  # הנדסת תוכנה, ‏5.0 נ"ז


@pytest.fixture(scope="module")
def client():
    return create_app(config={"allow_network": False}).test_client()


def search(client, code: str, **params) -> dict:
    res = client.get("/api/catalog/search", query_string={"q": code, **params})
    assert res.status_code == 200
    return next(r for r in res.get_json()["results"] if r["code"] == code)


def post(client, url: str, code: str, **extra) -> dict:
    res = client.post(url, json={"codes": [code], "semester": "א", **extra})
    assert res.status_code == 200, res.get_data(as_text=True)
    return res.get_json()


def test_search_takes_credits_from_the_students_program(client):
    row = search(client, BIOCHEMISTRY, program=BIO)
    assert (row["credits"], row["credits_source"]) == (3.5, "curriculum")


def test_browse_takes_credits_from_the_students_program(client):
    res = client.get("/api/catalog/browse", query_string={"q": BIOCHEMISTRY, "program": BIO})
    row = next(r for r in res.get_json()["results"] if r["code"] == BIOCHEMISTRY)
    assert row["credits"] == 3.5


def test_courses_take_credits_from_the_students_program(client):
    data = post(client, "/api/courses", BIOCHEMISTRY, program=BIO)
    course = next(c for c in data["courses"] if c["code"] == BIOCHEMISTRY)
    assert (course["credits"], course["credits_source"]) == (3.5, "curriculum")


def test_the_timetable_takes_credits_from_the_students_program(client):
    schedules = post(client, "/api/solve", BIOCHEMISTRY, program=BIO, target_days=4)["schedules"]
    assert schedules, "בלי מערכת אין מה לבדוק"
    for schedule in schedules:
        assert schedule["credits"] == 3.5
        assert schedule["credits_complete"] is True


def test_the_same_code_is_worth_what_the_students_own_program_says(client):
    assert search(client, SHARED, program=ELECTRONIC)["credits"] == 2.5
    for intake in ("winter", "spring"):
        assert search(client, SHARED, program=MATH, intake=intake)["credits"] == 3.0


def test_software_engineering_is_unchanged(client):
    assert search(client, ALGORITHMS, program=SOFTWARE)["credits"] == 5.0


@pytest.mark.parametrize(
    ("code", "program", "expected"),
    [
        (BIOCHEMISTRY, SOFTWARE, 3.5),
        (ALGORITHMS, BIO, 5.0),
        (BIOCHEMISTRY, "other", 3.5),
    ],
)
def test_a_course_outside_the_program_is_looked_up_in_every_program(
    client, code, program, expected
):
    """לאף מסלול אין עדיפות: תוכנה וביוטכנולוגיה רואות זו את הקורסים של זו."""
    assert search(client, code, program=program)["credits"] == expected
    data = post(client, "/api/courses", code, program=program)
    assert data["courses"][0]["credits"] == expected


@pytest.mark.parametrize("program", [SOFTWARE, "other"])
def test_when_programs_disagree_the_credits_are_unknown_not_guessed(client, program):
    row = search(client, SHARED, program=program)
    assert row["credits"] is None
    assert row["credits_source"] == "unknown"
    assert row["credits_text"] == "—"
